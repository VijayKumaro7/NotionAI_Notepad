/**
 * End-to-end encrypted sync: the server stores opaque blobs. Newer wins; if
 * both sides changed since the last agreement, the loser is kept.
 */

import { MAX_SYNC_PAYLOAD_CHARS } from "@shared/sync";
import { Note, encryptContent, decryptContent } from "./storage";
import { localStamp, noteTitle } from "./noteTitle";

export interface RemoteNoteRow {
  clientId: string;
  payload: string;
  deleted: boolean;
  /**
   * A tombstone's time is the deleting device's clock (server's for old
   * rows).
   */
  serverUpdatedAt: number;
}

export interface DecryptedRemoteNote {
  clientId: string;
  note: Note | null; // null when deleted or undecryptable
  deleted: boolean;
  serverUpdatedAt: number;
}

export interface MergePlan {
  saveLocal: Note[]; // remote is newer (or new) — persist locally
  deleteLocal: string[]; // deleted remotely — soft-delete locally
  push: Note[]; // local is newer (or unknown remotely) — upload
  /** Both sides edited independently. The winner is applied as usual; `losing`
   *  is the content that would otherwise have been silently overwritten. */
  conflicts: NoteConflict[];
}

export interface NoteConflict {
  /** The note's client id — the winner keeps it, so other devices agree. */
  id: string;
  /** The version that won on timestamp, already present in saveLocal or push. */
  winning: Note;
  /** The version that lost, and would have been thrown away. */
  losing: Note;
  /** Which side this device is about to lose, for what the user is told. */
  losingSide: "local" | "remote";
}

/**
 * The note id is bound as authenticated data (`v2:`), so the server cannot
 * swap ciphertexts. Older payloads are checked against the row id.
 */
const SYNC_FORMAT = "v2:";
const noteAad = (id: string) => `note:${id}`;

export async function encryptNotePayload(
  note: Note,
  key: CryptoKey
): Promise<string> {
  return (
    SYNC_FORMAT +
    (await encryptContent(JSON.stringify(note), key, noteAad(note.id)))
  );
}

/** Fail oversized notes with a readable message before the request. */
export function assertPayloadFits(payload: string): void {
  if (payload.length > MAX_SYNC_PAYLOAD_CHARS) {
    throw new Error(
      "This note is too large to sync (the limit is roughly 140,000 characters). It is still saved on this device; splitting it into two notes will let it sync."
    );
  }
}

/** `expectedId` is the id of the row the payload came from. */
export async function decryptNotePayload(
  payload: string,
  key: CryptoKey,
  expectedId: string
): Promise<Note> {
  const bound = payload.startsWith(SYNC_FORMAT);
  const sealed = bound ? payload.slice(SYNC_FORMAT.length) : payload;

  const note = JSON.parse(
    await decryptContent(sealed, key, bound ? noteAad(expectedId) : undefined)
  ) as Note;

  if (note.id !== expectedId) {
    throw new Error("Payload belongs to a different note");
  }
  return note;
}

/** Undecryptable rows keep note=null so the merge leaves them alone. */
export async function decryptRemoteNotes(
  rows: RemoteNoteRow[],
  key: CryptoKey
): Promise<DecryptedRemoteNote[]> {
  return Promise.all(
    rows.map(async row => {
      if (row.deleted) {
        return {
          clientId: row.clientId,
          note: null,
          deleted: true,
          serverUpdatedAt: row.serverUpdatedAt,
        };
      }
      try {
        const note = await decryptNotePayload(row.payload, key, row.clientId);
        return {
          clientId: row.clientId,
          note,
          deleted: false,
          serverUpdatedAt: row.serverUpdatedAt,
        };
      } catch {
        return {
          clientId: row.clientId,
          note: null,
          deleted: false,
          serverUpdatedAt: row.serverUpdatedAt,
        };
      }
    })
  );
}

/**
 * Pure merge. `baselines` separates one-sided edits from conflicts; a
 * missing baseline with differing sides counts as a conflict.
 */
export function mergeNotes(
  local: Note[],
  remote: DecryptedRemoteNote[],
  baselines: Record<string, number> = {}
): MergePlan {
  const plan: MergePlan = {
    saveLocal: [],
    deleteLocal: [],
    push: [],
    conflicts: [],
  };
  const remoteById = new Map(remote.map(r => [r.clientId, r]));
  const localById = new Map(local.map(n => [n.id, n]));

  // Untouched since the last agreement, so this side has nothing to lose.
  const unchanged = (id: string, updatedAt: number) =>
    baselines[id] !== undefined && baselines[id] === updatedAt;

  for (const r of remote) {
    const l = localById.get(r.clientId);
    if (r.deleted) {
      // Both sides are client clocks, so this compares like with like: the
      // deletion propagates unless this device edited the note more recently.
      if (l && l.updatedAt < r.serverUpdatedAt) {
        plan.deleteLocal.push(l.id);
      } else if (l) {
        plan.push.push(l); // local edit outlives the deletion — revive on server
      }
      continue;
    }
    if (!r.note) continue; // undecryptable — leave both sides alone
    if (!l) {
      plan.saveLocal.push(r.note);
      continue;
    }
    if (r.note.updatedAt === l.updatedAt) continue; // already agreed

    const winner = r.note.updatedAt > l.updatedAt ? r.note : l;
    const loser = winner === r.note ? l : r.note;

    // One side still standing where the agreement left it has written nothing
    // since, so the other side's version supersedes it with nothing lost.
    const clean =
      unchanged(r.clientId, l.updatedAt) ||
      unchanged(r.clientId, r.note.updatedAt);

    if (!clean) {
      plan.conflicts.push({
        id: r.clientId,
        winning: winner,
        losing: loser,
        losingSide: winner === r.note ? "local" : "remote",
      });
    }

    if (winner === r.note) {
      plan.saveLocal.push(r.note);
    } else {
      plan.push.push(l);
    }
  }

  for (const l of local) {
    if (!remoteById.has(l.id)) {
      plan.push.push(l);
    }
  }

  return plan;
}

/**
 * The losing side as a new note in the same folder, since version history
 * is pruned.
 */
export function conflictCopy(
  conflict: NoteConflict,
  at: number,
  newId: string
): Note {
  return {
    ...conflict.losing,
    id: newId,
    title: conflictCopyTitle(conflict.losing.title, at),
    createdAt: at,
    // Dated older so it never beats the winner.
    updatedAt: at,
    isDeleted: false,
    deletedAt: undefined,
  };
}

/** Says what it is and when, so two conflicts on one note do not collide. */
export function conflictCopyTitle(title: string, at: number): string {
  const when = localStamp(at);
  return `${noteTitle(title)} (conflicting copy ${when})`;
}

/**
 * Notes already in agreement must be recorded too, or the next edit looks
 * like a conflict.
 */
export function alreadyAgreed(
  local: Note[],
  remote: DecryptedRemoteNote[]
): Array<{ id: string; updatedAt: number }> {
  const localById = new Map(local.map(n => [n.id, n]));
  const agreed: Array<{ id: string; updatedAt: number }> = [];

  for (const r of remote) {
    if (r.deleted || !r.note) continue;
    const l = localById.get(r.clientId);
    if (l && l.updatedAt === r.note.updatedAt) {
      agreed.push({ id: r.clientId, updatedAt: l.updatedAt });
    }
  }
  return agreed;
}
