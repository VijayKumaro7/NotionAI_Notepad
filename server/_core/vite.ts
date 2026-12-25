import express, { type Express, type Request, type Response } from "express";
import fs from "fs";
import { type Server } from "http";
import { nanoid } from "nanoid";
import path from "path";
import { createServer as createViteServer } from "vite";
import viteConfig from "../../vite.config";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { clientAddress } from "../demoLimit";

export async function setupVite(app: Express, server: Server) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);
  // No path argument: express 5 rejects "*". Rate limited because it reads
  // index.html from disk (development only).
  const devShellRateLimit = rateLimit({
    windowMs: 60 * 1000,
    limit: 600,
    // Not the default `req.ip`, and not a raw address either: see the note
    // on the same pair in server/googleRoutes.ts.
    keyGenerator: (req: Request) => ipKeyGenerator(clientAddress(req)),
    standardHeaders: "draft-7",
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
  });

  app.use(devShellRateLimit, async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "../..",
        "client",
        "index.html"
      );

      // always reload the index.html file from disk incase it changes
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`
      );
      const page = await vite.transformIndexHtml(url, template);
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

/** Vite names a built asset `name-<8 hash chars>.ext`, so its URL changes whenever its bytes do. */
const HASHED_ASSET = /[\\/]assets[\\/][^\\/]+-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/;

/** Hashed assets are immutable; everything else is revalidated. */
export function setStaticCacheHeaders(res: Response, filePath: string) {
  res.setHeader(
    "Cache-Control",
    HASHED_ASSET.test(filePath)
      ? "public, max-age=31536000, immutable"
      : "no-cache"
  );
}

export function serveStatic(app: Express) {
  const distPath =
    process.env.NODE_ENV === "development"
      ? path.resolve(import.meta.dirname, "../..", "dist", "public")
      : path.resolve(import.meta.dirname, "public");
  if (!fs.existsSync(distPath)) {
    console.error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`
    );
  }

  app.use(express.static(distPath, { setHeaders: setStaticCacheHeaders }));

  // Read once, avoiding per-request disk reads. null when not built.
  let indexHtml: string | null = null;
  try {
    indexHtml = fs.readFileSync(path.resolve(distPath, "index.html"), "utf-8");
  } catch {
    indexHtml = null;
  }

  // Serve index.html only to page requests, so missing assets 404.
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();

    // Not req.accepts("html"), which `Accept: *` matches.
    if (!req.headers.accept?.includes("text/html")) return next();
    if (indexHtml === null) return next();

    // Keep an existing Cache-Control (API no-store).
    if (!res.hasHeader("Cache-Control")) {
      res.setHeader("Cache-Control", "no-cache");
    }
    res.type("html").send(indexHtml);
  });
}
