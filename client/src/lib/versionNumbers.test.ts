/**
 * Version numbers keep counting after old snapshots are pruned.
 *
 * `createNoteVersion` numbered a snapshot `versions.length + 1`, and the history
 * is capped at 50, so once it was full every new snapshot was "v51": the number
 * repeated, the dialog listed several versions with the same label, and cleanup
 * (which sorts by number, ties in key order) went on deleting the newest of the
 * tied ones instead of the oldest.
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  createNoteVersion,
  getNoteVersions,
  initializeDB,
  type Note,
} from "./storage";

const note = (id: string, content: string): Note => ({
  id,
  title: "t",
  content,
  folderId: "f",
  tags: [],
  createdAt: 1,
  updatedAt: 1,
  isEncrypted: false,
  order: 0,
});

async function settle() {
  // cleanupOldVersions runs unawaited after each add
  await new Promise(r => setTimeout(r, 20));
}

describe("version numbers after the history is full", () => {
  beforeEach(async () => {
    await initializeDB();
  });

  it("never repeats a number and keeps the newest snapshots", async () => {
    const id = "vnum-note";
    for (let i = 1; i <= 60; i++) {
      await createNoteVersion(id, note(id, `text ${i}`), "auto-save");
      await settle();
    }
    const versions = await getNoteVersions(id);
    const numbers = versions.map(v => v.versionNumber);

    expect(versions.length).toBe(50);
    expect(new Set(numbers).size).toBe(50);
    expect(Math.max(...numbers)).toBe(60);
    expect(versions[0].content).toBe("text 60");
  });
});
