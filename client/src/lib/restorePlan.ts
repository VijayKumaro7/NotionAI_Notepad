/**
 * Pure restore planning, shared by preview and apply. An id must never be
 * in both active and bin stores; `siblingStoreIds` names those in the other
 * one.
 */

import { Note } from "./storage";
import { localStamp, noteTitle } from "./noteTitle";

export type RestoreDisposition =
  /** Not in this browser at all — the restore brings it back. */
  | "added"
  /** Here, and not newer than the archive. The archive's copy supersedes it. */
  | "replaced"
  /** Here and NEWER than the archive: restoring would lose work done since. */
  | "displaced"
  /** Here and the same, to the byte. Nothing to do. */
  | "identical"
  /** Already in the other store; leave it there. */
  | "elsewhere";

export interface RestoreEntry {
  /** The version held in the archive. */
  note: Note;
  /** What this browser holds for that id, or null when it holds nothing. */
  local: Note | null;
  disposition: RestoreDisposition;
}

export interface RestorePlan {
  entries: RestoreEntry[];
  added: number;
  replaced: number;
  displaced: number;
  identical: number;
  /** Already filed in the sibling store — see `RestoreDisposition`. */
  elsewhere: number;
  /** Notes here that the archive has never heard of. Restore leaves them be. */
  untouched: number;
}

/** Same text, same title, same filing — restoring it would be a no-op write. */
function sameContent(a: Note, b: Note): boolean {
  return (
    a.title === b.title &&
    a.content === b.content &&
    a.folderId === b.folderId &&
    a.tags.join("\u0000") === b.tags.join("\u0000")
  );
}

/**
 * Compare an archive with local data. Notes the archive lacks are never
 * touched. `siblingStoreIds` is checked first.
 */
export function planRestore(
  archiveNotes: readonly Note[],
  localNotes: readonly Note[],
  siblingStoreIds: ReadonlySet<string> = new Set()
): RestorePlan {
  const localById = new Map(localNotes.map(n => [n.id, n]));
  const entries: RestoreEntry[] = [];

  for (const note of archiveNotes) {
    const local = localById.get(note.id) ?? null;

    let disposition: RestoreDisposition;
    if (siblingStoreIds.has(note.id)) {
      disposition = "elsewhere";
    } else if (!local) {
      disposition = "added";
    } else if (sameContent(local, note)) {
      // Identical content is not a conflict, whatever the timestamps.
      disposition = "identical";
    } else if (local.updatedAt > note.updatedAt) {
      disposition = "displaced";
    } else {
      disposition = "replaced";
    }

    entries.push({ note, local, disposition });
  }

  const archiveIds = new Set(archiveNotes.map(n => n.id));

  return {
    entries,
    added: entries.filter(e => e.disposition === "added").length,
    replaced: entries.filter(e => e.disposition === "replaced").length,
    displaced: entries.filter(e => e.disposition === "displaced").length,
    identical: entries.filter(e => e.disposition === "identical").length,
    elsewhere: entries.filter(e => e.disposition === "elsewhere").length,
    untouched: localNotes.filter(n => !archiveIds.has(n.id)).length,
  };
}

/** True when carrying the plan out would change anything at all. */
export function planChangesAnything(plan: RestorePlan): boolean {
  return plan.added + plan.replaced + plan.displaced > 0;
}

/**
 * Keep a superseded local note as its own note (version history is pruned),
 * dated now so nothing supersedes it.
 */
export function displacedCopy(local: Note, at: number, newId: string): Note {
  return {
    ...local,
    id: newId,
    title: displacedCopyTitle(local.title, at),
    createdAt: at,
    updatedAt: at,
    isDeleted: false,
    deletedAt: undefined,
  };
}

/** Says what it is and when, so two restores do not produce one title twice. */
export function displacedCopyTitle(title: string, at: number): string {
  const when = localStamp(at);
  return `${noteTitle(title)} (before restore ${when})`;
}

/**
 * The same for the bin: stays deleted, under a new id with a fresh
 * retention clock.
 */
export function displacedDeletedCopy(
  local: Note,
  at: number,
  newId: string
): Note {
  return { ...displacedCopy(local, at, newId), isDeleted: true, deletedAt: at };
}
