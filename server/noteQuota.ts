import * as db from "./db";
import { QUOTA, QuotaExceededError } from "./quota";

/** Only new notes count; updates always pass. */
export async function assertRoomForNote(
  userId: number,
  clientId: string | null
): Promise<void> {
  if (clientId && (await db.getNoteByClientId(userId, clientId))) return;

  if ((await db.countUserNotes(userId)) >= QUOTA.syncedNotes) {
    throw new QuotaExceededError(
      `You have reached the limit of ${QUOTA.syncedNotes.toLocaleString("en")} synced notes. Delete some before adding more.`
    );
  }
}
