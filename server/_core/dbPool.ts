/**
 * mysql2 never reaps idle connections by default, so set an idle timeout
 * below common NAT and proxy limits, plus keep-alive.
 */
export const DB_POOL_OPTIONS = {
  maxIdle: 5,
  idleTimeout: 60_000,
  keepAliveInitialDelay: 10_000,
} as const;

export function dbConnection(url: string) {
  return { uri: url, ...DB_POOL_OPTIONS };
}
