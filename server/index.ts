import 'dotenv/config';
import express, { type Request, Response, NextFunction } from "express";
import session from "express-session";
import createMemoryStore from "memorystore";
import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { sanitizeUser, storage, type StoredUser } from "./storage";

const app = express();
const httpServer = createServer(app);
const isProduction = process.env.NODE_ENV === "production";

if (isProduction) {
  app.set("trust proxy", 1);
  if (!process.env.SESSION_SECRET) {
    console.warn("Warning: SESSION_SECRET is not set in production. Set a strong random secret.");
  }
}

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

const MemoryStore = createMemoryStore(session);

// session + passport setup for authentication (Google OAuth)
app.use(
  session({
    secret: process.env.SESSION_SECRET || "dev-secret",
    resave: false,
    saveUninitialized: false,
    store: new MemoryStore({
      checkPeriod: 86400000, // prune expired entries every 24h
    }),
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction,
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    },
  }),
);

app.use(passport.initialize());
app.use(passport.session());

passport.serializeUser(function (user, done) {
  done(null, (user as StoredUser).id);
});

passport.deserializeUser(async function (id: string, done) {
  try {
    const user = await storage.getUser(id);
    done(null, user || null);
  } catch (err) {
    done(err);
  }
});

// Configure Google strategy only if credentials are present
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL:
          process.env.GOOGLE_CALLBACK_URL || `http://localhost:${process.env.PORT || 5000}/api/auth/google/callback`,
      },
      async function (_accessToken, _refreshToken, profile, done) {
        try {
          const email = profile.emails?.[0]?.value;
          const displayName = profile.displayName || email || `User ${profile.id}`;
          const providerId = `google:${profile.id}`;

          // 1) Look up by stable OAuth providerId
          let user = await storage.getUserByProviderId(providerId);

          // 2) If not found, only link an existing account by verified email (never by displayName)
          if (!user && email) {
            const existingByEmail = await storage.getUserByEmail(email);
            if (existingByEmail) {
              user = (await storage.updateUser(existingByEmail.id, { providerId })) ?? existingByEmail;
            }
          }

          // 3) Create a new user in a single write if still not found
          if (!user) {
            user = await storage.createUser({
              username: displayName,
              displayName,
              email,
              password: "",
              providerId,
            });
          } else if (!user.email && email) {
            user = (await storage.updateUser(user.id, { email })) ?? user;
          }

          // Preserve any custom username the user edited in Profile instead of overwriting on login
          done(null, sanitizeUser(user) as Express.User);
        } catch (err) {
          done(err);
        }
      },
    ),
  );
} else {
  console.warn("Google OAuth not configured: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET");
}

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      // Avoid logging sensitive payloads from auth routes
      if (capturedJsonResponse && !path.startsWith("/api/auth")) {
        const serialized = JSON.stringify(capturedJsonResponse);
        logLine += ` :: ${serialized.length > 200 ? serialized.slice(0, 200) + "..." : serialized}`;
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  await registerRoutes(httpServer, app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = status >= 500 ? "Internal Server Error" : err.message || "Request Error";

    console.error("[express error]", err);
    if (!res.headersSent) {
      res.status(status).json({ message });
    }
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || "5000", 10);
  const listenOptions: any = {
    port,
    host: "0.0.0.0",
  };

  // `reusePort` is not supported on some platforms (notably Windows).
  // Only enable it when the platform is not win32.
  if (process.platform !== "win32") {
    listenOptions.reusePort = true;
  }

  httpServer.listen(listenOptions, () => {
    log(`serving on port ${port}`);
  });
})();
