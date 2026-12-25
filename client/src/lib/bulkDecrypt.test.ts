/** Bulk reads must decrypt concurrently; asserted by shape, not timing. */

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import {
  DB_NAME,
  Note,
  closeDB,
  decryptContent,
  deleteNote,
  encryptContent,
  getAllNotes,
  getDeletedNotes,
  getNotesByFolder,
  getNotesByTag,
  getOrCreateEncryptionKey,
  initializeDB,
  saveNote,
  searchNotes,
} from "./storage";

const USER = "bulk-decrypt-user";
let key: CryptoKey;

const note = (overrides: Partial<Note> = {}): Note => ({
  id: "note",
  title: "A note",
  content: "the body",
  folderId: "root",
  tags: [],
  createdAt: 1000,
  updatedAt: 2000,
  isEncrypted: true,
  order: 0,
  ...overrides,
});

beforeEach(async () => {
  closeDB();
  await new Promise<void>(resolve => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
  await initializeDB();
  key = await getOrCreateEncryptionKey(USER);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The peak in flight equals the note count only if decrypts are concurrent. */
function watchConcurrency() {
  const real = crypto.subtle.decrypt.bind(crypto.subtle);
  const state = { inFlight: 0, peak: 0, calls: 0 };

  vi.spyOn(crypto.subtle, "decrypt").mockImplementation(
    async (...args: Parameters<typeof real>) => {
      state.calls += 1;
      state.inFlight += 1;
      state.peak = Math.max(state.peak, state.inFlight);
      try {
        // Yield first, so sequential callers cannot look concurrent.
        await Promise.resolve();
        return await real(...args);
      } finally {
        state.inFlight -= 1;
      }
    }
  );

  return state;
}

async function seed(count: number, body = "lorem ipsum dolor sit amet") {
  for (let i = 0; i < count; i += 1) {
    await saveNote(
      note({ id: `bulk-${i}`, title: `Note ${i}`, content: `${body} ${i}` }),
      key,
      { preserveTimestamp: true }
    );
  }
}

describe("decrypting a whole workspace", () => {
  it("issues every note's decrypt at once rather than one after another", async () => {
    await seed(12);
    const seen = watchConcurrency();

    const notes = await getAllNotes(key);

    expect(notes).toHaveLength(12);
    // Two decrypts per note (title, body), in sequence.
    expect(seen.calls).toBe(24);
    // The assertion that matters. One at a time gives a peak of 1 no matter
    // how many notes there are, which is exactly the regression this catches.
    expect(seen.peak).toBe(12);
  });

  it("still returns every note readable", async () => {
    await seed(5);

    const notes = await getAllNotes(key);
    const bodies = notes.map(n => n.content).sort();

    expect(bodies).toEqual([
      "lorem ipsum dolor sit amet 0",
      "lorem ipsum dolor sit amet 1",
      "lorem ipsum dolor sit amet 2",
      "lorem ipsum dolor sit amet 3",
      "lorem ipsum dolor sit amet 4",
    ]);
  });

  it("leaves a note that was never encrypted alone", async () => {
    await saveNote(note({ id: "plain", content: "in the clear" }), undefined, {
      preserveTimestamp: true,
    });
    const seen = watchConcurrency();

    const stored = (await getAllNotes(key)).find(n => n.id === "plain");

    expect(stored?.content).toBe("in the clear");
    expect(seen.calls).toBe(0);
  });
});

describe("the other read paths that decrypt in bulk", () => {
  // Each read path shares decryptNotesInPlace.

  it("getNotesByFolder issues them at once", async () => {
    await seed(8);
    const seen = watchConcurrency();

    const notes = await getNotesByFolder("root", key);

    expect(notes).toHaveLength(8);
    expect(seen.peak).toBe(8);
  });

  it("getNotesByTag issues them at once", async () => {
    for (let i = 0; i < 6; i += 1) {
      await saveNote(
        note({ id: `tagged-${i}`, tags: ["work"], content: `body ${i}` }),
        key,
        { preserveTimestamp: true }
      );
    }
    const seen = watchConcurrency();

    const notes = await getNotesByTag("work", key);

    expect(notes).toHaveLength(6);
    expect(seen.peak).toBe(6);
  });

  it("getDeletedNotes issues them at once", async () => {
    // Use deleteNote; the bin is its own store.
    for (let i = 0; i < 5; i += 1) {
      await saveNote(note({ id: `gone-${i}`, content: `body ${i}` }), key, {
        preserveTimestamp: true,
      });
      await deleteNote(`gone-${i}`);
    }
    const seen = watchConcurrency();

    const notes = await getDeletedNotes(key);

    expect(notes).toHaveLength(5);
    expect(seen.peak).toBe(5);
    expect(notes[0].content).toMatch(/^body /);
  });
});

describe("searching a whole workspace", () => {
  it("issues every note's decrypt at once", async () => {
    await seed(10);
    const seen = watchConcurrency();

    await searchNotes("dolor", key);

    // Two decrypts per note: the body (matched here) and the title (searched
    // too), each note's pair still one after the other, so the peak stays 10.
    expect(seen.calls).toBe(20);
    expect(seen.peak).toBe(10);
  });

  it("finds by body and by title, and returns the plaintext", async () => {
    await seed(3);
    await saveNote(
      note({ id: "odd", title: "Groceries", content: "nothing matching" }),
      key,
      { preserveTimestamp: true }
    );

    const byBody = await searchNotes("dolor", key);
    const byTitle = await searchNotes("grocer", key);

    expect(byBody).toHaveLength(3);
    expect(byBody[0].content).toContain("lorem ipsum");
    expect(byTitle.map(n => n.id)).toEqual(["odd"]);
    // Readable, not the ciphertext it is stored as.
    expect(byTitle[0].content).toBe("nothing matching");
  });

  it("never decrypts a note in the bin, let alone returns it", async () => {
    await seed(2);
    await saveNote(
      note({ id: "binned", content: "dolor but deleted", isDeleted: true }),
      key,
      { preserveTimestamp: true }
    );
    const seen = watchConcurrency();

    const results = await searchNotes("dolor", key);

    expect(results.map(n => n.id).sort()).toEqual(["bulk-0", "bulk-1"]);
    // Search must not decrypt the bin.
    expect(seen.calls).toBe(4);
  });
});

describe("the base64 a decrypt has to walk first", () => {
  it("round-trips a note far larger than the argument limit", async () => {
    // Large payloads must round-trip.
    const big = "x".repeat(200_000);

    expect(await decryptContent(await encryptContent(big, key), key)).toBe(big);
  });

  it("round-trips text that is not one byte per character", async () => {
    // atob output is latin1; UTF-8 decoding comes after.
    const text = "café 日本語 🔐 — em dash";

    expect(await decryptContent(await encryptContent(text, key), key)).toBe(
      text
    );
  });

  it("round-trips every byte value", async () => {
    const all = Array.from({ length: 256 }, (_, i) =>
      String.fromCharCode(i)
    ).join("");

    expect(await decryptContent(await encryptContent(all, key), key)).toBe(all);
  });
});
