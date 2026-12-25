/**
 * Install a key from another device: reject bad phrases, re-encrypt local
 * data with the swap in one transaction, and claim "nothing changed" only
 * if true.
 */

import {
  decodeRecoveryPhrase,
  describePhraseError,
  type PhraseError,
} from "./recoveryPhrase";
import {
  LOCAL_KEY_ID,
  getOrCreateEncryptionKey,
  reEncryptLocalContent,
} from "./storage";

export type ImportOutcome =
  | { ok: true; converted: number; leftAlone: number }
  /** The phrase itself was wrong. Nothing was read or written. */
  | { ok: false; reason: "phrase"; error: PhraseError; message: string }
  /** The phrase was good; moving the data was not possible. */
  | { ok: false; reason: "failed"; message: string };

export async function importRecoveryPhrase(
  phrase: string
): Promise<ImportOutcome> {
  const decoded = decodeRecoveryPhrase(phrase);

  // First, and before anything is read from the database: a phrase that does
  // not check out is not a key, and must not get as far as being treated as one.
  if (!decoded.ok) {
    return {
      ok: false,
      reason: "phrase",
      error: decoded.error,
      message: describePhraseError(decoded.error),
    };
  }

  try {
    const current = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
    const next = await crypto.subtle.importKey(
      "raw",
      new Uint8Array(decoded.key),
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"]
    );

    // Re-sealing and storing the key are one transaction.
    const summary = await reEncryptLocalContent(current, next, {
      userId: LOCAL_KEY_ID,
      keyBytes: decoded.key,
    });

    return { ok: true, ...summary };
  } catch (error) {
    console.error("[Key] Import failed", error);

    return {
      ok: false,
      reason: "failed",
      // Nothing is written unless the whole transaction lands.
      message:
        "Could not install that key. Nothing was changed — your notes are as they were.",
    };
  }
}
