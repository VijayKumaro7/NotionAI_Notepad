import type { Note } from "./storage";

/**
 * What the editor should show after a sync changes the store. Keeping stale
 * text would let autosave overwrite the other device's edit.
 */

export type OpenNoteOutcome =
  /** Leave the editor alone. Anything else would disturb someone's cursor. */
  | { action: "keep" }
  /** The store holds something newer; show it. */
  | { action: "replace"; note: Note }
  /** The merge removed this note — it was deleted on another device. */
  | { action: "close" };

export function resolveOpenNote(input: {
  /** The note the editor has, or null when nothing is open. */
  open: Note | null;
  /** The same id, re-read from the store after the merge, or null if gone. */
  stored: Note | null;
}): OpenNoteOutcome {
  const { open, stored } = input;

  if (!open) return { action: "keep" };
  if (!stored) return { action: "close" };

  // A different note: leave the editor alone.
  if (stored.id !== open.id) return { action: "keep" };

  // Normal case: the other device wrote later.
  if (stored.updatedAt > open.updatedAt)
    return { action: "replace", note: stored };

  // Same timestamp, different text: trust the store.
  if (
    stored.updatedAt === open.updatedAt &&
    (stored.content !== open.content || stored.title !== open.title)
  ) {
    return { action: "replace", note: stored };
  }

  // The person typed since; keep their edit.
  return { action: "keep" };
}
