/** Permanent delete removes version history. */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { nanoid } from "nanoid";
import {
  initializeDB,
  getOrCreateEncryptionKey,
  saveNote,
  deleteNote,
  restoreNote,
  permanentlyDeleteNote,
  cleanupExpiredDeletedNotes,
  removeOrphanedVersions,
  createNoteVersion,
  getNoteVersions,
  getDeletedNotes,
  getNote,
  type Note,
} from "./storage";

const DAY = 24 * 60 * 60 * 1000;

let key: CryptoKey;

const makeNote = (title: string): Note => ({
  id: nanoid(),
  title,
  content: `${title} body`,
  folderId: "f",
  tags: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
  isEncrypted: false,
});

async function noteWithHistory(title: string) {
  const note = makeNote(title);
  await saveNote(note, key);
  await createNoteVersion(note.id, note, "edit", key);
  await createNoteVersion(note.id, note, "auto-save", key);
  return note;
}

beforeEach(async () => {
  await initializeDB();
  key = await getOrCreateEncryptionKey("permanent-delete-test");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("permanentlyDeleteNote", () => {
  it("takes the note's version history with it", async () => {
    const gone = await noteWithHistory("erase me");
    await deleteNote(gone.id);
    expect((await getNoteVersions(gone.id)).length).toBe(2);

    await permanentlyDeleteNote(gone.id);

    expect(await getNoteVersions(gone.id)).toEqual([]);
  });

  it("leaves another note's history alone", async () => {
    const gone = await noteWithHistory("erase me");
    const kept = await noteWithHistory("keep me");
    await deleteNote(gone.id);

    await permanentlyDeleteNote(gone.id);

    expect((await getNoteVersions(kept.id)).length).toBe(2);
  });

  it("keeps the history of a note that is only in the bin", async () => {
    const binned = await noteWithHistory("restore me later");

    await deleteNote(binned.id);

    expect((await getNoteVersions(binned.id)).length).toBe(2);
  });

  it("is a no-op, and keeps the note's history, when the note has since been restored", async () => {
    // The note may have been restored before the delete runs.
    const note = await noteWithHistory("restore me");
    await deleteNote(note.id);
    await restoreNote(note.id, key);

    await permanentlyDeleteNote(note.id);

    expect(await getNote(note.id, key)).not.toBeNull();
    expect((await getNoteVersions(note.id)).length).toBe(2);
    expect((await getDeletedNotes(key)).some(n => n.id === note.id)).toBe(
      false
    );
  });
});

describe("cleanupExpiredDeletedNotes", () => {
  it("takes the history of the notes it expires, and only those", async () => {
    const old = await noteWithHistory("expired");
    const recent = await noteWithHistory("recent");

    const realNow = Date.now();
    const spy = vi.spyOn(Date, "now").mockReturnValue(realNow - 40 * DAY);
    await deleteNote(old.id);
    spy.mockReturnValue(realNow);
    await deleteNote(recent.id);

    const removed = await cleanupExpiredDeletedNotes();

    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await getNoteVersions(old.id)).toEqual([]);
    expect((await getNoteVersions(recent.id)).length).toBe(2);
    expect((await getDeletedNotes(key)).some(n => n.id === recent.id)).toBe(
      true
    );
  });
});

describe("removeOrphanedVersions", () => {
  it("removes history whose note is nowhere, once past the grace period", async () => {
    const id = nanoid();
    await createNoteVersion(id, makeNote("orphan"), "edit", key);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2 * DAY);

    expect(await removeOrphanedVersions()).toBe(1);
    expect(await getNoteVersions(id)).toEqual([]);
  });

  it("keeps a fresh orphan, a live note's history and a binned note's history", async () => {
    const fresh = nanoid();
    await createNoteVersion(fresh, makeNote("fresh"), "edit", key);
    const live = await noteWithHistory("live");
    const binned = await noteWithHistory("binned");
    await deleteNote(binned.id);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 0.5 * DAY);

    expect(await removeOrphanedVersions()).toBe(0);
    expect((await getNoteVersions(fresh)).length).toBe(1);
    expect((await getNoteVersions(live.id)).length).toBe(2);
    expect((await getNoteVersions(binned.id)).length).toBe(2);
  });
});
