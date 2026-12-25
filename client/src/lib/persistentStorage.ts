/**
 * Ask the browser not to evict storage, which may be the only copy of the
 * notes.
 */

import { getStored, setStored } from "./safeStorage";

export type Persistence = "granted" | "denied" | "unsupported";

const ASKED_AT_KEY = "persistent-storage-asked-at";

/** Remember a refusal for a week, since the answer can change. */
const ASK_AGAIN_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

/** Never throws: a browser with no storage manager, or one that refuses, is an answer. */
export async function ensurePersistentStorage(
  now: number = Date.now()
): Promise<Persistence> {
  const storage =
    typeof navigator === "undefined" ? undefined : navigator.storage;
  if (!storage || typeof storage.persist !== "function") return "unsupported";

  try {
    if (await storage.persisted?.()) return "granted";

    const askedAt = Number(getStored(ASKED_AT_KEY));
    if (askedAt && now - askedAt < ASK_AGAIN_AFTER_MS) return "denied";

    setStored(ASKED_AT_KEY, String(now));
    return (await storage.persist()) ? "granted" : "denied";
  } catch {
    return "denied";
  }
}
