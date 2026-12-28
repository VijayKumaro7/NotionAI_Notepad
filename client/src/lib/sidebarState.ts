/**
 * Remembers open folders. `null` (never stored, so open them) differs from
 * `[]` (all closed on purpose).
 */

const STORAGE_KEY = "sidebar-expanded-folders";

/** Folder ids this browser last had open, or null if it has never said. */
export function readExpandedFolders(): string[] | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Private-mode browsers throw rather than return null. Treated as "never
    // said", which opens the folders — the same as a first visit.
    return null;
  }

  if (raw === null) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    // Ignore values that are not string arrays.
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((id): id is string => typeof id === "string");
  } catch {
    return null;
  }
}

export function writeExpandedFolders(ids: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Storage unavailable — the folders simply open fresh next time.
  }
}
