/** Storage access can throw when blocked, which would blank the page. */

export function getStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function setStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The preference lasts until the tab closes instead of across visits.
  }
}

/** sessionStorage can be refused separately. */
export function getStoredSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function setStoredSession(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // The hand-off is lost; the workspace opens without the chosen template.
  }
}

export function removeStoredSession(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Nothing to remove if nothing could be stored.
  }
}
