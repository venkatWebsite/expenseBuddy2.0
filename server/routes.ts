import type { Express, Request, Response, NextFunction } from "express";
import type { Server } from "http";
import { sanitizeUser, storage, type StoredUser } from "./storage";
import {
  consumeExchangeCode,
  createAuthToken,
  createExchangeCode,
  createOAuthState,
  verifyAuthToken,
  verifyOAuthState,
  type OAuthPlatform,
} from "./auth-tokens";
import passport from "passport";
import { fetchImapTransactions, IMAP_TLS_PORT, verifyImapAccount } from "./email-imap";

const ANDROID_CALLBACK_URL = "com.expense_buddy.app://auth/callback";

// Lightweight in-memory sliding-window rate limiter per IP
function createRateLimiter(windowMs: number, maxRequests: number) {
  const hits = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const windowStart = now - windowMs;
    const timestamps = (hits.get(ip) || []).filter((t) => t > windowStart);

    if (timestamps.length >= maxRequests) {
      res.setHeader("Retry-After", String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: "Too many requests. Please try again later." });
    }

    timestamps.push(now);
    hits.set(ip, timestamps);

    // Opportunistic cleanup so memory stays bounded
    if (hits.size > 1000) {
      for (const [key, list] of hits.entries()) {
        if (list.every((t) => t <= windowStart)) hits.delete(key);
      }
    }

    next();
  };
}

function getSafeWebRedirectBase(): string {
  const frontend = process.env.FRONTEND_ORIGIN;
  if (!frontend) return "/";
  try {
    const url = new URL(frontend);
    if (url.protocol === "https:" || url.protocol === "http:") {
      return url.toString().replace(/\/+$/, "");
    }
  } catch {
    // fall back to relative root
  }
  return "/";
}

function appendQuery(baseUrl: string, key: string, value: string): string {
  const sep = baseUrl.includes("?") ? "&" : "?";
  return `${baseUrl}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

function redirectAuthError(res: Response, platform: OAuthPlatform, reason: string) {
  if (platform === "android") {
    return res.redirect(`${ANDROID_CALLBACK_URL}?error=${encodeURIComponent(reason)}`);
  }
  const webBase = getSafeWebRedirectBase();
  const target = webBase === "/" ? "/welcome" : `${webBase}/welcome`;
  return res.redirect(appendQuery(target, "auth_error", reason));
}

async function resolveRequestUser(req: Request): Promise<StoredUser | null> {
  if (req.user) {
    return req.user as StoredUser;
  }

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    const payload = verifyAuthToken(token);
    if (!payload) return null;
    const user = await storage.getUser(payload.sub);
    return user || null;
  }

  return null;
}

async function ensureAuthenticated(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await resolveRequestUser(req);
    if (!user) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    req.user = user as Express.User;
    return next();
  } catch (err) {
    console.error("[Auth] Failed to resolve user:", err);
    return res.status(500).json({ error: "Authentication check failed" });
  }
}

export async function registerRoutes(
  _httpServer: Server,
  app: Express,
): Promise<Server> {
  const authLimiter = createRateLimiter(15 * 60 * 1000, 60);
  const strictAuthLimiter = createRateLimiter(15 * 60 * 1000, 20);

  // Health check endpoint for Render / uptime monitoring
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      oauthConfigured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
      storage: process.env.MONGODB_URI ? "mongodb" : "memory",
    });
  });

  // Register Google auth routes using the callback path from env when available.
  const callbackUrl =
    process.env.GOOGLE_CALLBACK_URL ||
    `http://localhost:${process.env.PORT || 5000}/api/auth/google/callback`;
  let callbackPath = "/api/auth/google/callback";
  try {
    const u = new URL(callbackUrl);
    callbackPath = u.pathname;
  } catch {
    callbackPath = "/api/auth/google/callback";
  }

  const authPath = callbackPath.replace(/\/callback\/?$/, "");
  const normalize = (p: string) => {
    if (!p.startsWith("/")) p = "/" + p;
    return p.replace(/\/+$/, "");
  };

  const authCandidates = new Set([normalize(authPath), normalize(`/api${authPath}`)]);
  const callbackCandidates = new Set([normalize(callbackPath), normalize(`/api${callbackPath}`)]);

  for (const p of authCandidates) {
    app.get(p, authLimiter, (req, res, next) => {
      const platform: OAuthPlatform = req.query.platform === "android" ? "android" : "web";
      if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
        return redirectAuthError(res, platform, "oauth_not_configured");
      }
      const state = createOAuthState(platform);
      return passport.authenticate("google", {
        scope: ["profile", "email"],
        state,
        prompt: "select_account",
      })(req, res, next);
    });
  }

  for (const p of callbackCandidates) {
    app.get(p, authLimiter, (req, res, next) => {
      const verifiedState = verifyOAuthState(req.query.state);
      const platform: OAuthPlatform = verifiedState?.p ?? "web";

      if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
        return redirectAuthError(res, platform, "oauth_not_configured");
      }

      if (!verifiedState) {
        return redirectAuthError(res, platform, "invalid_state");
      }

      passport.authenticate("google", (err: unknown, user: StoredUser | false | undefined) => {
        if (err || !user) {
          if (err) console.error("[Google OAuth] Callback error:", err);
          return redirectAuthError(res, platform, "oauth_failed");
        }

        if (platform === "android") {
          // Issue single-use code (2-min TTL) instead of exposing bearer token in intent URI
          const code = createExchangeCode(user.id);
          return res.redirect(`${ANDROID_CALLBACK_URL}?code=${encodeURIComponent(code)}`);
        }

        req.logIn(user as Express.User, (loginErr) => {
          if (loginErr) {
            console.error("[Google OAuth] Session login error:", loginErr);
            return redirectAuthError(res, "web", "session_failed");
          }
          const webBase = getSafeWebRedirectBase();
          return res.redirect(webBase);
        });
      })(req, res, next);
    });
  }

  // Exchange single-use mobile OAuth code for a signed Bearer token
  app.post("/api/auth/mobile/exchange", strictAuthLimiter, async (req, res) => {
    const { code } = req.body ?? {};
    const userId = consumeExchangeCode(code);
    if (!userId) {
      return res.status(401).json({ error: "Invalid or expired sign-in code" });
    }

    try {
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      const safeUser = sanitizeUser(user);
      const token = createAuthToken(user.id);
      return res.json({
        ok: true,
        token,
        user: safeUser,
        profile: {
          name: safeUser.displayName,
          currency: "₹",
        },
      });
    } catch (err) {
      console.error("[Mobile Exchange] Error:", err);
      return res.status(500).json({ error: "Failed to complete sign-in" });
    }
  });

  const handleLogout = (req: Request, res: Response) => {
    req.logout?.((err) => {
      if (err) {
        console.error("Logout error:", err);
        return res.status(500).json({ ok: false, error: "Logout failed" });
      }
      req.session?.destroy?.((destroyErr) => {
        if (destroyErr) {
          console.error("Session destroy error:", destroyErr);
          return res.status(500).json({ ok: false, error: "Session destroy failed" });
        }
        res.clearCookie("connect.sid");
        res.clearCookie("passport-session");
        return res.json({ ok: true });
      });
    });
  };

  app.post("/api/auth/logout", authLimiter, handleLogout);
  app.get("/api/auth/logout", authLimiter, handleLogout);

  app.get("/api/auth/user", authLimiter, async (req, res) => {
    try {
      const user = await resolveRequestUser(req);
      if (user) {
        return res.json({ user: sanitizeUser(user) });
      }
      return res.status(200).json({ user: null });
    } catch (err) {
      console.error("[Auth User] Error:", err);
      return res.status(500).json({ error: "Failed to fetch user" });
    }
  });

  // Endpoint to sync authenticated user to client-side profile storage
  app.post("/api/auth/sync-profile", authLimiter, ensureAuthenticated, (req, res) => {
    const safeUser = sanitizeUser(req.user as StoredUser);
    res.json({
      ok: true,
      profile: {
        name: safeUser.displayName,
        currency: "₹",
      },
    });
  });

  // Endpoint to update user profile (username/name) in database
  app.post("/api/auth/update-profile", strictAuthLimiter, ensureAuthenticated, async (req, res) => {
    const user = req.user as StoredUser;
    const { name } = req.body ?? {};

    if (typeof name !== "string" || name.trim().length === 0) {
      return res.status(400).json({ error: "Invalid name provided" });
    }

    const newName = name.trim();
    if (newName.length > 80) {
      return res.status(400).json({ error: "Name must be 80 characters or fewer" });
    }

    try {
      const updated = await storage.updateUser(user.id, {
        username: newName,
        displayName: newName,
      });

      if (!updated) {
        return res.status(404).json({ error: "User not found" });
      }

      const safeUser = sanitizeUser(updated);
      req.user = safeUser as Express.User;

      res.json({
        ok: true,
        message: "Profile updated successfully",
        profile: {
          name: newName,
          currency: "₹",
        },
        user: safeUser,
      });
    } catch (err) {
      console.error("[Profile Update] ERROR:", err);
      res.status(500).json({ error: "Failed to update profile" });
    }
  });

  // Verification endpoint: get current user from database (for debugging)
  app.get("/api/auth/verify-user", authLimiter, ensureAuthenticated, async (req, res) => {
    const user = req.user as StoredUser;
    try {
      const freshUser = await storage.getUser(user.id);
      if (!freshUser) {
        return res.status(404).json({ error: "User not found in database" });
      }

      const safeSession = sanitizeUser(user);
      const safeDb = sanitizeUser(freshUser);

      res.json({
        ok: true,
        sessionUser: {
          id: safeSession.id,
          username: safeSession.username,
          displayName: safeSession.displayName,
        },
        databaseUser: safeDb,
      });
    } catch (err) {
      console.error("Verify user error:", err);
      res.status(500).json({ error: "Failed to verify user" });
    }
  });

  // Stateless, read-only IMAP-over-TLS endpoints (never stores or logs credentials/emails)
  app.post("/api/email/verify", strictAuthLimiter, async (req, res) => {
    const { email, host, port, password } = req.body ?? {};
    if (
      typeof email !== "string" ||
      !email.trim() ||
      email.trim().length > 254 ||
      typeof host !== "string" ||
      !host.trim() ||
      host.trim().length > 253 ||
      typeof password !== "string" ||
      password.length === 0 ||
      password.length > 256
    ) {
      return res.status(400).json({
        ok: false,
        error: "Valid email address, IMAP host, and App Password are required.",
      });
    }
    if (port !== undefined && Number(port) !== IMAP_TLS_PORT) {
      return res.status(400).json({
        ok: false,
        error: "Only IMAP over TLS (port 993) is supported.",
      });
    }

    try {
      const result = await verifyImapAccount({
        host: host.trim(),
        port: IMAP_TLS_PORT,
        email: email.trim(),
        password,
      });
      return res.json({
        ok: result.ok,
        totalMessages: result.totalMessages,
        ...(result.error ? { error: result.error } : {}),
      });
    } catch (err) {
      return res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Could not verify email account.",
      });
    }
  });

  app.post("/api/email/fetch", strictAuthLimiter, async (req, res) => {
    const { email, host, port, password, fromStartMs, toEndMs } = req.body ?? {};
    if (
      typeof email !== "string" ||
      !email.trim() ||
      email.trim().length > 254 ||
      typeof host !== "string" ||
      !host.trim() ||
      host.trim().length > 253 ||
      typeof password !== "string" ||
      password.length === 0 ||
      password.length > 256
    ) {
      return res.status(400).json({
        ok: false,
        error: "Valid email address, IMAP host, and App Password are required.",
      });
    }
    if (port !== undefined && Number(port) !== IMAP_TLS_PORT) {
      return res.status(400).json({
        ok: false,
        error: "Only IMAP over TLS (port 993) is supported.",
      });
    }

    const start = Number(fromStartMs);
    const end = Number(toEndMs);
    const maxSpanMs = 90 * 86_400_000;
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start <= 0 ||
      end <= 0 ||
      start > end ||
      end - start > maxSpanMs
    ) {
      return res.status(400).json({
        ok: false,
        error: "Invalid date range (maximum 90 days).",
      });
    }

    try {
      const result = await fetchImapTransactions({
        host: host.trim(),
        port: IMAP_TLS_PORT,
        email: email.trim(),
        password,
        fromStartMs: start,
        toEndMs: end,
      });
      return res.json({
        ok: true,
        scannedInRange: result.scannedInRange,
        matchedAlerts: result.matchedAlerts,
        items: result.items,
      });
    } catch (err) {
      return res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed to fetch emails.",
      });
    }
  });

  return _httpServer;
}
