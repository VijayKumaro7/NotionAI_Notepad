import "dotenv/config";
import express from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerGoogleRoutes } from "../googleRoutes";
import { registerChatStoreRoute } from "../chatStoreRoute";
import {
  registerCollaborationServer,
  shutdownCollaboration,
} from "./collaboration";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { assertStartupConfig, configWarnings } from "./startupChecks";
import { registerBodyParsing } from "./bodyParsing";
import { requireSameOrigin } from "./csrf";
import { publicErrors } from "./publicErrors";
import { scheduleRetention } from "../retention";
import { requireHttps, noStore, securityHeaders } from "./securityHeaders";
import { serveStatic, setupVite } from "./vite";
import { installCrashLogging } from "./crashLog";
import { installGracefulShutdown } from "./shutdown";
import { applyServerTimeouts } from "./serverTimeouts";

// Before anything can fail asynchronously: a crash then says why, and still
// exits with code 1 as Node would have (see crashLog.ts).
installCrashLogging();

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function resolvePort(): Promise<number> {
  const preferredPort = parseInt(process.env.PORT || "3000");

  // Only scan for a free port in development.
  if (process.env.NODE_ENV === "production") {
    return preferredPort;
  }

  const port = await findAvailablePort(preferredPort);
  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }
  return port;
}

async function startServer() {
  // Before anything is created or bound: a server that cannot work should not
  // get as far as accepting a connection.
  assertStartupConfig();
  for (const warning of configWarnings()) {
    console.warn("[Config] %s", warning);
  }
  const app = express();
  const server = createServer(app);
  applyServerTimeouts(server);
  // Redirect and headers first, so every response gets them.
  app.use(requireHttps);
  app.use(securityHeaders);
  app.use("/api", noStore);
  // Express advertises itself in a header otherwise, which tells an attacker
  // which CVEs to try first and tells nobody else anything.
  app.disable("x-powered-by");
  registerBodyParsing(app);
  // OAuth callback under /api/oauth/callback
  registerOAuthRoutes(app);
  // Google sign-in redirect endpoints under /api/auth/google/*
  registerGoogleRoutes(app);
  // Saved chats from the Python chat service, under /api/internal/chat-turns
  registerChatStoreRoute(app);
  // Real-time collaboration WebSocket under /api/collaborate
  registerCollaborationServer(server);
  // Origin check at the mount point, covering every procedure.
  app.use(
    "/api/trpc",
    requireSameOrigin,
    createExpressMiddleware({
      router: appRouter,
      createContext,
      onError({ error, path }) {
        // What the browser is no longer told still has to be somewhere.
        if (error.code === "INTERNAL_SERVER_ERROR") {
          console.error(
            "[tRPC] %s:",
            path ?? "<no path>",
            error.cause ?? error
          );
        }
      },
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
    // Error handler last; skipped in development to keep stack traces.
    app.use(publicErrors);
  }

  const port = await resolvePort();

  server.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      console.error(`[Server] Port ${port} is already in use.`);
    } else {
      console.error("[Server] Failed to start", error);
    }
    process.exit(1);
  });

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
    scheduleRetention();
  });
  installGracefulShutdown(server, { drain: shutdownCollaboration });
}

// Exit non-zero so supervisors see the failure.
startServer().catch(error => {
  console.error("[Server] Failed to start", error);
  process.exit(1);
});
