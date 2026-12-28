/**
 * Pure decisions about when a backup is due and when to verify a stored one
 * still decrypts.
 */

/** How often an automatic backup is taken. */
export const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** Wait after sign-in, so a half-synced workspace is not backed up. */
export const BACKUP_SETTLE_MS = 5 * 60 * 1000;

/** How often a stored archive is proved still readable. */
export const VERIFY_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export interface BackupClock {
  /** When the last backup was taken, or null if none ever has been. */
  lastBackupAt: number | null;
  /** When a stored archive was last proved readable, or null. */
  lastVerifiedAt: number | null;
  /** When this workspace finished loading. */
  readyAt: number;
  now: number;
}

export type BackupDecision =
  | { due: false; reason: "settling" | "recent" | "no-notes" }
  | { due: true; reason: "never-backed-up" | "interval-elapsed" };

/** No backup for an empty workspace. */
export function backupDue(
  clock: BackupClock,
  noteCount: number
): BackupDecision {
  if (noteCount === 0) return { due: false, reason: "no-notes" };
  if (clock.now - clock.readyAt < BACKUP_SETTLE_MS) {
    return { due: false, reason: "settling" };
  }
  // A stamp from the future is a clock that was wrong when it was written
  // (or has been put right since): it says nothing about when a backup was
  // really taken, and would otherwise hold the next one off until the clock
  // caught up with it.
  if (clock.lastBackupAt === null || clock.lastBackupAt > clock.now) {
    return { due: true, reason: "never-backed-up" };
  }
  if (clock.now - clock.lastBackupAt >= BACKUP_INTERVAL_MS) {
    return { due: true, reason: "interval-elapsed" };
  }
  return { due: false, reason: "recent" };
}

/** Nothing to verify without backups. */
export function verificationDue(
  clock: Pick<BackupClock, "lastVerifiedAt" | "now" | "readyAt">,
  backupCount: number
): boolean {
  if (backupCount === 0) return false;
  if (clock.now - clock.readyAt < BACKUP_SETTLE_MS) return false;
  if (clock.lastVerifiedAt === null || clock.lastVerifiedAt > clock.now) {
    return true;
  }
  return clock.now - clock.lastVerifiedAt >= VERIFY_INTERVAL_MS;
}

export type VerificationOutcome =
  /** Decrypted, and the shape was what a restore expects. */
  | { ok: true; notes: number; at: number }
  /** It is there and it cannot be read. This is the one worth saying out loud. */
  | { ok: false; at: number; reason: string };

/** Deliberately coarse. */
export function describeAge(at: number | null, now: number): string {
  if (at === null) return "never";

  const elapsed = Math.max(0, now - at);
  const days = Math.floor(elapsed / (24 * 60 * 60 * 1000));
  if (days >= 1) return days === 1 ? "yesterday" : `${days} days ago`;

  const hours = Math.floor(elapsed / (60 * 60 * 1000));
  if (hours >= 1) return hours === 1 ? "an hour ago" : `${hours} hours ago`;

  const minutes = Math.floor(elapsed / (60 * 1000));
  if (minutes >= 1)
    return minutes === 1 ? "a minute ago" : `${minutes} minutes ago`;

  return "just now";
}

/** An unreadable backup outranks a stale one. */
export function describeBackupHealth(input: {
  lastBackupAt: number | null;
  lastVerified: VerificationOutcome | null;
  now: number;
}): { tone: "ok" | "stale" | "broken" | "none"; message: string } {
  // A failed verification describes whichever backup it actually checked —
  // the newest one at the time it ran — not necessarily the one that is
  // newest now. `verificationDue` only re-checks on a weekly beat, so a
  // failure found days ago keeps being reported as "the last backup" through
  // every successful automatic backup taken since, telling someone their
  // insurance is broken when the archive it actually means has long since
  // been superseded by ones nobody has looked at yet. Once a newer backup
  // exists, the honest state is "not yet re-verified", the same as having
  // never checked at all — not a verdict carried over from an older archive.
  const verifiedTheCurrentBackup =
    input.lastVerified !== null &&
    (input.lastBackupAt === null ||
      input.lastVerified.at >= input.lastBackupAt);

  if (
    verifiedTheCurrentBackup &&
    input.lastVerified &&
    !input.lastVerified.ok
  ) {
    return {
      tone: "broken",
      message:
        "The last backup could not be decrypted with this browser's key. Take a fresh one, and check the key is the one these backups were made with.",
    };
  }

  if (input.lastBackupAt === null) {
    return { tone: "none", message: "No backup has been taken yet." };
  }

  const age = input.now - input.lastBackupAt;
  const stale = age >= 2 * BACKUP_INTERVAL_MS;

  return {
    tone: stale ? "stale" : "ok",
    message: `Last backup ${describeAge(input.lastBackupAt, input.now)}.`,
  };
}
