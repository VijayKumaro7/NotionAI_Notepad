/**
 * Erase this browser's notes, keys and history. Offered, not assumed: it
 * may be the only copy.
 */

import { DB_NAME, closeDB } from "./storage";

export type LocalErasureResult =
  /** The database is gone. */
  | "erased"
  /** Another tab still has it open; the browser will delete it once that closes. */
  | "blocked"
  /** The browser refused, or there is no IndexedDB here at all. */
  | "failed";

/** The cached profile from the session that is being deleted. */
const PROFILE_KEY = "manus-runtime-user-info";

export async function eraseLocalData(): Promise<LocalErasureResult> {
  try {
    localStorage.removeItem(PROFILE_KEY);
  } catch {
    // A browser with storage blocked has nothing cached to remove.
  }

  if (typeof indexedDB === "undefined") return "failed";

  closeDB();

  return new Promise<LocalErasureResult>(resolve => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.deleteDatabase(DB_NAME);
    } catch {
      resolve("failed");
      return;
    }

    request.onsuccess = () => resolve("erased");
    request.onerror = () => resolve("failed");

    // Resolve now; the delete completes when the other tab closes.
    request.onblocked = () => resolve("blocked");
  });
}
