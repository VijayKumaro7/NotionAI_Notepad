/**
 * A notice, not consent: both cookies are strictly necessary. If a
 * non-essential cookie is added, bump the version and add Accept/Reject.
 */

/** Bump when the described cookies change. */
export const COOKIE_NOTICE_VERSION = "2026-09-essential-only";

const STORAGE_KEY = "cookie-notice-acknowledged";

/** Unreadable storage counts as not yet told. */
export function acknowledgedVersion(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** True when this browser has not been shown the current notice. */
export function shouldShowCookieNotice(): boolean {
  return acknowledgedVersion() !== COOKIE_NOTICE_VERSION;
}

/** False if it could not be recorded; the notice then returns. */
export function acknowledgeCookieNotice(): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, COOKIE_NOTICE_VERSION);
    return true;
  } catch {
    return false;
  }
}
