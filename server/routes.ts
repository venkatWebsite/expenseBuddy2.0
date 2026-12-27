import type { Express, Request, Response, NextFunction } from "express";
import type { Server } from "http";
import { sanitizeUser, storage, type StoredUser } from "./storage";
import passport from "passport";

function ensureAuthenticated(req: Request, res: Response, next: NextFunction) {
  if (req.isAuthenticated && req.isAuthenticated() && req.user) {
    return next();
  }
  return res.status(401).json({ error: "Not authenticated" });
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Register Google auth routes using the callback path from env when available.
  // This ensures the server listens on the exact path configured in Google Cloud Console
  // and also accepts the `/api`-prefixed variants so older client links continue to work.
  const callbackUrl = process.env.GOOGLE_CALLBACK_URL || `http://localhost:${process.env.PORT || 5000}/api/auth/google/callback`;
  let callbackPath = "/api/auth/google/callback";
  try {
    const u = new URL(callbackUrl);
    callbackPath = u.pathname;
  } catch {
    callbackPath = "/api/auth/google/callback";
  }

  // derive auth path by removing trailing '/callback'
  const authPath = callbackPath.replace(/\/callback\/?$/, "");

  const normalize = (p: string) => {
    if (!p.startsWith("/")) p = "/" + p;
    // keep single leading slash, remove trailing slash
    return p.replace(/\/+$/, "");
  };

  const authCandidates = new Set([normalize(authPath), normalize(`/api${authPath}`)]);
  const callbackCandidates = new Set([normalize(callbackPath), normalize(`/api${callbackPath}`)]);

  for (const p of authCandidates) {
    app.get(p, (req, res, next) => {
      if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
        return res.status(503).json({ error: "Google OAuth is not configured on this server" });
      }
      return passport.authenticate("google", { scope: ["profile", "email"] })(req, res, next);
    });
  }

  for (const p of callbackCandidates) {
    app.get(
      p,
      (req, res, next) => {
        if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
          return res.redirect("/welcome");
        }
        return passport.authenticate("google", { failureRedirect: "/welcome" })(req, res, next);
      },
      (_req, res) => {
        const frontend = process.env.FRONTEND_ORIGIN || "/";
        try {
          const url = new URL(frontend);
          res.redirect(url.toString());
        } catch {
          res.redirect(frontend);
        }
      },
    );
  }

  app.get("/api/auth/logout", (req, res) => {
    req.logout?.((err) => {
      if (err) {
        console.error("Logout error:", err);
        return res.status(500).json({ ok: false, error: "Logout failed" });
      }
      // Destroy the session
      req.session?.destroy?.((destroyErr) => {
        if (destroyErr) {
          console.error("Session destroy error:", destroyErr);
          return res.status(500).json({ ok: false, error: "Session destroy failed" });
        }
        // Clear session cookie
        res.clearCookie("connect.sid");
        res.clearCookie("passport-session");
        res.json({ ok: true });
      });
    });
  });

  app.get("/api/auth/user", (req, res) => {
    if (req.user) {
      res.json({ user: sanitizeUser(req.user as StoredUser) });
    } else {
      res.status(200).json({ user: null });
    }
  });

  // Endpoint to sync authenticated user to client-side profile storage
  app.post("/api/auth/sync-profile", ensureAuthenticated, (req, res) => {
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
  app.post("/api/auth/update-profile", ensureAuthenticated, async (req, res) => {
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
  app.get("/api/auth/verify-user", ensureAuthenticated, async (req, res) => {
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

  return httpServer;
}
