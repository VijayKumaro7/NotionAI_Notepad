/**
 * Timed demo. An absolute deadline in localStorage survives reloads; a
 * server deadline (DEMO_LIMIT_SALT) overrides it. Notes are never deleted
 * on expiry.
 */

export const DEMO_SESSION_MS = 30 * 60 * 1000;

const STORAGE_KEY = "demo-session-expires-at";

/** Reading storage can throw in private-mode browsers; a demo is not worth a crash. */
function readExpiry(): number | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const expiresAt = Number.parseInt(raw, 10);
    return Number.isFinite(expiresAt) ? expiresAt : null;
  } catch {
    return null;
  }
}

/** Starting again does not extend a running demo. */
export function startDemoSession(now: number = Date.now()): number {
  const existing = readExpiry();
  if (existing !== null && existing > now) return existing;

  const expiresAt = now + DEMO_SESSION_MS;
  try {
    localStorage.setItem(STORAGE_KEY, String(expiresAt));
  } catch {
    // Storage unavailable — the session simply will not survive a reload.
  }
  return expiresAt;
}

/** Adopt the server's deadline, even if already expired. */
export function adoptServerDeadline(expiresAt: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(expiresAt));
  } catch {
    // Storage unavailable — the server will say so again on the next load.
  }
}

export function endDemoSession(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clean up.
  }
}

/** Milliseconds left, clamped at zero. Zero also covers "never started". */
export function demoTimeRemaining(now: number = Date.now()): number {
  const expiresAt = readExpiry();
  if (expiresAt === null) return 0;
  return Math.max(0, expiresAt - now);
}

/** True while a demo is running and still has time on it. */
export function isDemoSessionActive(now: number = Date.now()): boolean {
  return demoTimeRemaining(now) > 0;
}

/** True only when a demo was started and has since run out. */
export function isDemoSessionExpired(now: number = Date.now()): boolean {
  const expiresAt = readExpiry();
  return expiresAt !== null && expiresAt <= now;
}

/** mm:ss for the countdown badge. */
export function formatTimeRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
