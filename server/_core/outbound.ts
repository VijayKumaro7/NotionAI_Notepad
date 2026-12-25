/**
 * Timeout for calls to other services. Not used for AI, which runs long and
 * has its own cancellation.
 */
export const OUTBOUND_TIMEOUT_MS = 10_000;

export function outboundSignal(): AbortSignal {
  return AbortSignal.timeout(OUTBOUND_TIMEOUT_MS);
}
