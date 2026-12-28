import type { Request } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { clientAddress } from "../demoLimit";
import { sdk } from "./sdk";

// What body-parser itself goes by: a chunked upload, or a Content-Length that
// says there is something to read.
export const hasBody = (req: Request) =>
  req.headers["transfer-encoding"] !== undefined ||
  Number(req.headers["content-length"] ?? 0) > 0;

const isApi = (req: Request) =>
  req.path === "/api/trpc" || req.path.startsWith("/api/trpc/");

// The sync procedures, which burst on a first sync.
export const SYNC_PROCEDURES = new Set(["notes.push", "notes.pull"]);

// True only if every batched procedure is a sync one.
export function isSyncPath(req: Request): boolean {
  if (!isApi(req)) return false;
  const raw = req.path.slice("/api/trpc/".length);
  if (!raw) return false;
  let names: string[];
  try {
    names = decodeURIComponent(raw).split(",");
  } catch {
    return false;
  }
  return names.every(name => SYNC_PROCEDURES.has(name));
}

type Class = "sync" | "general" | "none";
const classes = new WeakMap<Request, Promise<Class>>();

// Sync gets a higher bucket only with a validly signed full-scope token
// (signature only, no database).
function classify(req: Request): Promise<Class> {
  let result = classes.get(req);
  if (!result) {
    result = (async (): Promise<Class> => {
      if (isSyncPath(req)) {
        const session = await sdk.verifySession(sdk.readSessionCookie(req), {
          quiet: true,
        });
        if (session && session.scope === "full" && session.sid) return "sync";
      }
      return isApi(req) || hasBody(req) ? "general" : "none";
    })();
    classes.set(req, result);
  }
  return result;
}

// Per-address ceiling for anonymous floods. Must run before the body parsers.
// Keyed on address, not account.
export function createApiRateLimits(
  options: { limit?: number; syncLimit?: number } = {}
) {
  const { limit = 600, syncLimit = 3000 } = options;
  const shared = {
    windowMs: 60 * 1000,
    // `req.ip` would be the proxy's address.
    keyGenerator: (req: Request) => ipKeyGenerator(clientAddress(req)),
    standardHeaders: "draft-7" as const,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
  };

  return [
    rateLimit({
      ...shared,
      limit: syncLimit,
      skip: async req => (await classify(req)) !== "sync",
    }),
    rateLimit({
      ...shared,
      limit,
      skip: async req => (await classify(req)) !== "general",
    }),
  ];
}
