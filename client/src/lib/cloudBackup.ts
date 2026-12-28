/**
 * Backups are encrypted in the browser; lose the key and they are
 * unreadable. ARCHIVE_NOT_INCLUDED lists what they omit.
 */

import { nanoid } from "nanoid";
import {
  encryptContent,
  decryptContent,
  Folder,
  Note,
  NoteVersion,
  saveNote,
  saveFolder,
  putNoteVersions,
  putDeletedNotes,
} from "./storage";
import {
  planRestore,
  displacedCopy,
  displacedDeletedCopy,
  RestorePlan,
} from "./restorePlan";
import type { VerificationOutcome } from "./backupSchedule";

/** Older archives lack history and the bin; those arrive empty. */
export const ARCHIVE_VERSION_LEGACY = "1.0";
export const ARCHIVE_VERSION = "2.0";

export interface BackupArchive {
  version: string;
  exportDate: string;
  notes: Note[];
  folders: Folder[];
  /** Absent in a 1.0 archive. */
  versions?: NoteVersion[];
  /** Absent in a 1.0 archive. */
  deletedNotes?: Note[];
}

/** What a backup cannot hold, and why. Shown next to the restore button. */
export const ARCHIVE_NOT_INCLUDED = [
  "Your encryption key. It is what makes the backup readable, so storing the two together would defeat the point. Carry it with the recovery phrase in the account panel.",
  "Saved chat transcripts. They live on the server, not in this browser, and there is no route to put them back — use the account export for a copy of those.",
  "Notes other people shared with you, which are theirs to back up.",
] as const;

export function encryptBackupArchive(
  archive: BackupArchive,
  key: CryptoKey
): Promise<string> {
  return encryptContent(JSON.stringify(archive), key);
}

/** Everything this browser holds that a restore can put back. */
export function buildArchive(input: {
  notes: Note[];
  folders: Folder[];
  versions?: NoteVersion[];
  deletedNotes?: Note[];
}): BackupArchive {
  return {
    version: ARCHIVE_VERSION,
    exportDate: new Date().toISOString(),
    notes: input.notes,
    folders: input.folders,
    versions: input.versions ?? [],
    deletedNotes: input.deletedNotes ?? [],
  };
}

export async function encryptBackup(
  notes: Note[],
  folders: Folder[],
  key: CryptoKey,
  extra?: { versions?: NoteVersion[]; deletedNotes?: Note[] }
): Promise<string> {
  return encryptBackupArchive(buildArchive({ notes, folders, ...extra }), key);
}

export async function decryptBackup(
  payload: string,
  key: CryptoKey
): Promise<BackupArchive> {
  const archive = JSON.parse(
    await decryptContent(payload, key)
  ) as BackupArchive;

  if (!Array.isArray(archive?.notes) || !Array.isArray(archive?.folders)) {
    throw new Error("Backup is not in a recognised format");
  }

  // A 1.0 archive has no version history and no bin. Normalising here means
  // the restore below has one shape to walk rather than a pile of optionals.
  return {
    ...archive,
    versions: Array.isArray(archive.versions) ? archive.versions : [],
    deletedNotes: Array.isArray(archive.deletedNotes)
      ? archive.deletedNotes
      : [],
  };
}

export interface RestoreResult {
  notes: number;
  folders: number;
  versions: number;
  deletedNotes: number;
  /** Newer local notes kept as separate notes rather than overwritten. */
  displaced: number;
  /** Newer bin entries kept as separate bin entries rather than overwritten. */
  deletedDisplaced: number;
}

const noteCount = (n: number, word = "note") =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

/** The toast text for a finished restore. */
export function restoreSummary(r: RestoreResult): string {
  const kept = r.displaced
    ? `, keeping ${noteCount(r.displaced, "newer note")} alongside`
    : "";
  const keptBin = r.deletedDisplaced
    ? `, keeping ${noteCount(r.deletedDisplaced, "newer deleted note")} in the bin`
    : "";
  return `Restored ${noteCount(r.notes)}${kept}${keptBin}`;
}

/**
 * Restore an archive. A newer local note or bin entry is kept as a copy
 * first; an id must not end up in both stores; restored notes are dated now
 * so sync does not revert them.
 */
export async function restoreArchive(
  archive: BackupArchive,
  key: CryptoKey,
  localNotes: readonly Note[] = [],
  localDeletedNotes: readonly Note[] = []
): Promise<RestoreResult> {
  const localDeletedIds = new Set(localDeletedNotes.map(n => n.id));
  const localActiveIds = new Set(localNotes.map(n => n.id));

  const plan = planRestore(archive.notes, localNotes, localDeletedIds);
  const deletedPlan = planRestore(
    archive.deletedNotes ?? [],
    localDeletedNotes,
    localActiveIds
  );
  const at = Date.now();

  for (const folder of archive.folders) {
    await saveFolder(folder);
  }

  let displaced = 0;
  let written = 0;

  for (const entry of plan.entries) {
    if (
      entry.disposition === "identical" ||
      entry.disposition === "elsewhere"
    ) {
      continue;
    }

    if (entry.disposition === "displaced" && entry.local) {
      await saveNote(displacedCopy(entry.local, at, nanoid()), key, {
        preserveTimestamp: true,
      });
      displaced++;
    }

    // Dated now, deliberately: see the note above about surviving the sync.
    await saveNote({ ...entry.note, updatedAt: at }, key, {
      preserveTimestamp: true,
    });
    written++;
  }

  await putNoteVersions(archive.versions ?? [], key);

  let deletedDisplaced = 0;
  const deletedToWrite: Note[] = [];
  for (const entry of deletedPlan.entries) {
    if (
      entry.disposition === "identical" ||
      entry.disposition === "elsewhere"
    ) {
      continue;
    }

    if (entry.disposition === "displaced" && entry.local) {
      deletedToWrite.push(displacedDeletedCopy(entry.local, at, nanoid()));
      deletedDisplaced++;
    }

    deletedToWrite.push({ ...entry.note, updatedAt: at });
  }
  await putDeletedNotes(deletedToWrite, key);

  return {
    notes: written,
    folders: archive.folders.length,
    versions: (archive.versions ?? []).length,
    deletedNotes: deletedToWrite.length - deletedDisplaced,
    displaced,
    deletedDisplaced,
  };
}

/** What restoring this archive would do to the active notes and the bin, without doing any of it. */
export interface RestorePreview {
  notes: RestorePlan;
  deletedNotes: RestorePlan;
}

export function previewRestore(
  archive: BackupArchive,
  localNotes: readonly Note[],
  localDeletedNotes: readonly Note[] = []
): RestorePreview {
  // The same cross-store check restoreArchive runs, so the preview and the
  // apply step cannot disagree about which ids are left alone.
  const localDeletedIds = new Set(localDeletedNotes.map(n => n.id));
  const localActiveIds = new Set(localNotes.map(n => n.id));

  return {
    notes: planRestore(archive.notes, localNotes, localDeletedIds),
    deletedNotes: planRestore(
      archive.deletedNotes ?? [],
      localDeletedNotes,
      localActiveIds
    ),
  };
}

/** Human-readable size for the backup list. */
export function formatBackupSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = (bytes / 1024).toFixed(1);
  if (bytes < 1024 * 1024 && kb !== "1024.0") return `${kb} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Check a stored archive decrypts and has the right shape. */
export async function verifyBackup(
  payload: string,
  key: CryptoKey,
  at: number = Date.now()
): Promise<VerificationOutcome> {
  try {
    const archive = await decryptBackup(payload, key);
    return { ok: true, notes: archive.notes.length, at };
  } catch (error) {
    return {
      ok: false,
      at,
      reason: error instanceof Error ? error.message : "Unreadable",
    };
  }
}
