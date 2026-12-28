/** Per-account storage ceilings, since rate limits do not bound volume. */

export const QUOTA = {
  /** Most backups kept per account; the oldest is dropped to make room. */
  backups: 30,
  /** Most bytes of backups kept per account, across all of them. */
  backupBytes: 300 * 1024 * 1024,
  /** Most synced note rows per account, deleted ones included. */
  syncedNotes: 5_000,
} as const;

export class QuotaExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuotaExceededError";
  }
}
