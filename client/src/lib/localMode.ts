/**
 * Local-only mode for static deploys with no server. Unlike the demo there
 * is no deadline. Falls back to memory if storage is refused.
 */

const STORAGE_KEY = "local-only-mode";

let active = false;

export function enableLocalMode(): void {
  active = true;
  try {
    localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // Storage unavailable — this tab is fine, a reload starts over.
  }
}

/** Signing in retires it: there is a server after all. */
export function disableLocalMode(): void {
  active = false;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clean up.
  }
}

export function isLocalModeActive(): boolean {
  if (active) return true;
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}
