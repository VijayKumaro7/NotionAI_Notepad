import type { Server } from "http";

/**
 * Outlast the proxy's idle timeout, so it closes first and never hits a
 * reset (502).
 */
export const KEEP_ALIVE_TIMEOUT_MS = 65_000;

/** Must exceed keepAliveTimeout. */
export const HEADERS_TIMEOUT_MS = KEEP_ALIVE_TIMEOUT_MS + 1_000;

export function applyServerTimeouts(
  server: Pick<Server, "keepAliveTimeout" | "headersTimeout">
): void {
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
}
