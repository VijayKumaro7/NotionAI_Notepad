/**
 * Sync-to-editor wiring through the real hook; only trpc and useAuth are
 * stubbed.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

const remoteRows = vi.hoisted(() => ({ current: [] as unknown[] }));
const pushed = vi.hoisted(() => ({ current: [] as { clientId: string }[] }));
const authed = vi.hoisted(() => ({ current: true }));

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ isAuthenticated: authed.current }),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      client: {
        notes: {
          pull: { query: async () => remoteRows.current },
          push: {
            mutate: async (input: { clientId: string }) => {
              pushed.current.push(input);
              return { ok: true };
            },
          },
        },
      },
    }),
  },
}));

import { useNotes } from "./useNotes";
import {
  getOrCreateEncryptionKey,
  LOCAL_KEY_ID,
  saveFolder,
  saveNote,
  getNote,
  getAllNotes,
  type Note,
} from "@/lib/storage";
import { encryptNotePayload } from "@/lib/syncService";
import { writeBaselines } from "@/lib/syncBaselines";

/** Unique ids, as storage.ts shares one database across tests. */
let run = 0;
let FOLDER = "folder-0";
let NOTE = "note-0";

/** One IDBFactory for the file, so the encryption key stays the same. */
let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;

  run += 1;
  FOLDER = `folder-${run}`;
  NOTE = `note-${run}`;
});

const note = (over: Partial<Note> = {}): Note => ({
  id: NOTE,
  title: "Quarterly review",
  content: "the original text",
  folderId: FOLDER,
  tags: [],
  createdAt: 1_000,
  updatedAt: 1_000,
  isEncrypted: false,
  order: 0,
  ...over,
});

/** A row as the server would hand it back: opaque, encrypted with our key. */
async function remoteRow(n: Note, key: CryptoKey) {
  return {
    clientId: n.id,
    payload: await encryptNotePayload(n, key),
    deleted: false,
    serverUpdatedAt: n.updatedAt,
  };
}

async function setup() {
  const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
  await saveFolder({
    id: FOLDER,
    name: "Work",
    parentId: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    order: 0,
  });
  return key;
}

/** Waits for the mount sync, with an empty server. */
async function mountNotes() {
  const view = renderHook(() => useNotes());
  await waitFor(() => expect(view.result.current.encryptionKey).not.toBeNull());
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  await act(async () => {
    await view.result.current.syncNow();
  });
  return view;
}

beforeEach(() => {
  remoteRows.current = [];
  pushed.current = [];
  authed.current = true;
  localStorage.clear();
  vi.useRealTimers();
});

describe("a sync that replaces the note on screen", () => {
  it("puts the arriving version into the editor", async () => {
    // The open editor must not keep stale text.
    const key = await setup();
    const local = note({ content: "what the screen shows", updatedAt: 100 });
    await saveNote(local, key, { preserveTimestamp: true });
    writeBaselines({ [local.id]: 100 });

    const view = await mountNotes();
    await act(async () => {
      await view.result.current.loadNote(NOTE);
    });
    expect(view.result.current.currentNote?.content).toBe(
      "what the screen shows"
    );

    // Only now does the other device's version appear on the server.
    remoteRows.current = [
      await remoteRow(
        note({ content: "what the other device wrote", updatedAt: 500 }),
        key
      ),
    ];

    await act(async () => {
      await view.result.current.syncNow();
    });

    await waitFor(() =>
      expect(view.result.current.currentNote?.content).toBe(
        "what the other device wrote"
      )
    );
  });

  it("leaves the editor alone when the sync brought nothing for it", async () => {
    const key = await setup();
    const local = note({ content: "untouched", updatedAt: 100 });
    await saveNote(local, key, { preserveTimestamp: true });
    writeBaselines({ [local.id]: 100 });
    remoteRows.current = [await remoteRow(local, key)];

    const view = await mountNotes();
    await act(async () => {
      await view.result.current.loadNote(NOTE);
    });
    await act(async () => {
      await view.result.current.syncNow();
    });

    expect(view.result.current.currentNote?.content).toBe("untouched");
  });

  it("does not disturb a note nobody is looking at", async () => {
    const key = await setup();
    await saveNote(note({ updatedAt: 100 }), key, { preserveTimestamp: true });
    writeBaselines({ [NOTE]: 100 });

    const view = await mountNotes();
    remoteRows.current = [
      await remoteRow(note({ content: "newer", updatedAt: 500 }), key),
    ];
    await act(async () => {
      await view.result.current.syncNow();
    });

    expect(view.result.current.currentNote).toBeNull();
  });
});

describe("an edit still inside the autosave window", () => {
  it("is written down before the pull, so the merge can see it", async () => {
    // An edit in the debounce must reach the merge.
    const key = await setup();
    const local = note({ content: "saved text", updatedAt: 100 });
    await saveNote(local, key, { preserveTimestamp: true });
    writeBaselines({ [local.id]: 100 });

    const view = await mountNotes();
    await act(async () => {
      await view.result.current.loadNote(NOTE);
    });

    // Type, and sync before the two-second debounce fires.
    act(() => {
      view.result.current.updateCurrentNote({ content: "just typed" });
    });

    await act(async () => {
      await view.result.current.syncNow();
    });

    const stored = await getNote(NOTE, key);
    expect(stored?.content).toBe("just typed");
  });

  it("keeps both sides when the server moved too", async () => {
    // Both sides past the baseline is a real conflict, and the whole point of
    // persisting the pending edit first is that it gets to be one.
    const key = await setup();
    const local = note({ content: "saved text", updatedAt: 100 });
    await saveNote(local, key, { preserveTimestamp: true });
    writeBaselines({ [local.id]: 100 });

    const view = await mountNotes();
    await act(async () => {
      await view.result.current.loadNote(NOTE);
    });
    act(() => {
      view.result.current.updateCurrentNote({ content: "typed here" });
    });

    remoteRows.current = [
      await remoteRow(
        note({ content: "written elsewhere", updatedAt: 9_000_000_000_000 }),
        key
      ),
    ];

    await act(async () => {
      await view.result.current.syncNow();
    });

    await waitFor(() =>
      expect(view.result.current.conflicts).toBeGreaterThan(0)
    );

    // The losing side becomes its own note; read it from the store.
    const all = await getAllNotes(key);
    const copies = all.filter(n => /conflicting copy/.test(n.title));
    expect(copies).toHaveLength(1);
    expect(copies[0].content).toBe("typed here");
  });
});

describe("a note the sync installed", () => {
  it("is not written straight back out by the autosave", async () => {
    // A synced note must not be re-saved and pushed.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const key = await setup();
      const local = note({ content: "old", updatedAt: 100 });
      await saveNote(local, key, { preserveTimestamp: true });
      writeBaselines({ [local.id]: 100 });

      const view = await mountNotes();
      await act(async () => {
        await view.result.current.loadNote(NOTE);
      });
      remoteRows.current = [
        await remoteRow(note({ content: "arrived", updatedAt: 500 }), key),
      ];
      await act(async () => {
        await view.result.current.syncNow();
      });
      await waitFor(() =>
        expect(view.result.current.currentNote?.content).toBe("arrived")
      );

      const before = await getNote(NOTE, key);
      pushed.current = [];

      // Well past the two-second debounce.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });

      const after = await getNote(NOTE, key);
      expect(after?.updatedAt).toBe(before?.updatedAt);
      expect(pushed.current.map(p => p.clientId)).not.toContain(NOTE);
    } finally {
      vi.useRealTimers();
    }
  });

  it("still autosaves normally the moment somebody types", async () => {
    // The guard is by object identity, so a keystroke must lift it — otherwise
    // it would suppress the very saves it is meant to leave alone.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const key = await setup();
      await saveNote(note({ content: "old", updatedAt: 100 }), key, {
        preserveTimestamp: true,
      });
      writeBaselines({ [NOTE]: 100 });

      const view = await mountNotes();
      await act(async () => {
        await view.result.current.loadNote(NOTE);
      });
      remoteRows.current = [
        await remoteRow(note({ content: "arrived", updatedAt: 500 }), key),
      ];
      await act(async () => {
        await view.result.current.syncNow();
      });
      await waitFor(() =>
        expect(view.result.current.currentNote?.content).toBe("arrived")
      );

      act(() => {
        view.result.current.updateCurrentNote({ content: "typed after" });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_000);
      });

      await waitFor(async () => {
        const stored = await getNote(NOTE, key);
        expect(stored?.content).toBe("typed after");
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a sync that brings in a note from another device", () => {
  it("lists the tag it carries", async () => {
    const key = await setup();
    const view = await mountNotes();
    const tag = `from-elsewhere-${run}`;
    expect(view.result.current.availableTags).not.toContain(tag);

    remoteRows.current = [
      await remoteRow(note({ tags: [tag], updatedAt: 500 }), key),
    ];
    await act(async () => {
      await view.result.current.syncNow();
    });

    await waitFor(() =>
      expect(view.result.current.availableTags).toContain(tag)
    );
  });
});
