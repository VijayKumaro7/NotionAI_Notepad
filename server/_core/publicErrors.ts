import { STATUS_CODES } from "node:http";
import type { ErrorRequestHandler } from "express";
import { createLogThrottle } from "./logThrottle";

const WINDOW_MS = 60_000;

// 4xx lines are throttled; 5xx are not.
const warnings = createLogThrottle({
  limit: 10,
  windowMs: WINDOW_MS,
  onSuppressed: (key, count) =>
    console.warn(
      "[Express] %d more %s lines not logged in the last %ds",
      count,
      key,
      WINDOW_MS / 1000
    ),
});

// Answer errors with only the status text, in every environment.
export const publicErrors: ErrorRequestHandler = (err, req, res, next) => {
  // Once a response has started there is no status left to choose; Express's
  // handler knows how to close the connection.
  if (res.headersSent) {
    next(err);
    return;
  }

  const status = [err?.status, err?.statusCode].find(
    (code): code is number =>
      typeof code === "number" && code >= 400 && code <= 599
  );
  const code = status ?? 500;

  if (code >= 500) {
    console.error("[Express] %s %s:", req.method, req.path, err);
  } else {
    // Log only the kind of a 4xx, never the message, which can quote the body.
    const rawKind = typeof err?.type === "string" ? err.type : err?.name;
    const kind = typeof rawKind === "string" ? rawKind : "Error";
    if (warnings.allow(`${code} ${kind}`)) {
      console.warn(
        "[Express] %s %s -> %d (%s)",
        req.method,
        req.path,
        code,
        kind
      );
    }
  }

  res
    .status(code)
    .type("text/plain")
    .send(STATUS_CODES[code] ?? "Error");
};
