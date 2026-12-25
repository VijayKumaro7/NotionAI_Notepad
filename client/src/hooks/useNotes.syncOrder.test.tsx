/**
 * Asserts the order of runSync's calls. A baseline is recorded only if the
 * push landed.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

const remoteRows = vi.hoisted(() => ({ current: [] as unknown[] }));
const authed = vi.hoisted(() => ({ current: true }));
/** What happened, in order, across the mocked network and storage calls. */
const events = vi.hoisted(() => ({ current: [] as string[] }));
/** Client ids whose next push attempt should fail, to simulate offline. */
const failPush = vi.hoisted(() => ({ current: new Set<string>() }));

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ isAuthenticated: authed.current }),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      client: {
        notes: {
          pull: {
            query: async () => {
              events.current.push("pull");
              return remoteRows.current;
            },
          },
          push: {
            mutate: async (input: { clientId: string }) => {
              events.current.push(`push:${input.clientId}`);
              if (failPush.current.has(input.clientId)) {
                throw new Error("simulated offline");
              }
              return { ok: true };
            },
          },
        },
      },
    }),
  },
}));

// Wraps the real saveNote to log call order.
vi.mock("@/lib/storage", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/storage")>();
  return {
    ...actual,
    saveNote: vi.fn(async (...args: Parameters<typeof actual.saveNote>) => {
      events.current.push(`saveNote:${args[0].id}`);
      return actual.saveNote(...args);
    }),
  };
});

import { useNotes } from "./useNotes";
import {
  getOrCreateEncryptionKey,
  LOCAL_KEY_ID,
  saveFolder,
  saveNote,
  type Note,
} from "@/lib/storage";
import { encryptNotePayload } from "@/lib/syncService";
import { readBaselines, writeBaselines } from "@/lib/syncBaselines";

let run = 0;
let FOLDER = "folder-0";

// One IDBFactory for the file, so the encryption key stays the same.
let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;

  run += 1;
  FOLDER = `folder-${run}`;
  remoteRows.current = [];
  authed.current = true;
  failPush.current.clear();
  events.current = [];
  localStorage.clear();
});

const note = (id: string, over: Partial<Note> = {}): Note => ({
  id,
  title: id,
  content: `content of ${id}`,
  folderId: FOLDER,
  tags: [],
  createdAt: 1_000,
  updatedAt: 1_000,
  isEncrypted: false,
  order: 0,
  ...over,
});

async function remoteRow(n: Note, key: CryptoKey) {
  return {
    clientId: n.id,
    payload: await encryptNotePayload(n, key),
    deleted: false,
    serverUpdatedAt: n.updatedAt,
  };
}

/** Wait for the mount sync (lastSyncedAt), then clear the log. */
async function mount() {
  const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
  await saveFolder({
    id: FOLDER,
    name: "Work",
    parentId: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    order: 0,
  });

  const view = renderHook(() => useNotes());
  await waitFor(() => expect(view.result.current.encryptionKey).not.toBeNull());
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  await waitFor(() => {
    expect(view.result.current.sync.lastSyncedAt).not.toBeNull();
    expect(view.result.current.sync.phase).not.toBe("syncing");
  });
  events.current = [];
  return { view, key };
}

describe("the pull happens before anything is pushed", () => {
  it("pulls before pushing a note that was already owed", async () => {
    // The pull must happen before any owed push.
    const { view, key } = await mount();
    const n = note("owed-note", { updatedAt: 500 });
    await saveNote(n, key, { preserveTimestamp: true });
    events.current = [];

    await act(async () => {
      await view.result.current.syncNow();
    });

    const pullIndex = events.current.indexOf("pull");
    const pushIndex = events.current.findIndex(e => e === "push:owed-note");

    expect(pullIndex).toBeGreaterThanOrEqual(0);
    expect(pushIndex).toBeGreaterThan(pullIndex);
  });

  it("persists a pending edit before the pull, not after", async () => {
    // The pending edit is stored before the local read.
    const { view, key } = await mount();
    const n = note("typed-note", { updatedAt: 500 });
    await saveNote(n, key, { preserveTimestamp: true });
    events.current = [];

    await act(async () => {
      await view.result.current.loadNote("typed-note");
    });
    act(() => {
      view.result.current.updateCurrentNote({ content: "just typed" });
    });

    await act(async () => {
      await view.result.current.syncNow();
    });

    const persistIndex = events.current.indexOf("saveNote:typed-note");
    const pullIndex = events.current.indexOf("pull");

    expect(persistIndex).toBeGreaterThanOrEqual(0);
    expect(pullIndex).toBeGreaterThan(persistIndex);
  });
});

describe("a failed push must not look like an agreement", () => {
  it("does not record a baseline for a push the server never took", async () => {
    const { view, key } = await mount();
    const n = note("flaky-note", { updatedAt: 500 });
    await saveNote(n, key, { preserveTimestamp: true });
    failPush.current.add("flaky-note");

    await act(async () => {
      await view.result.current.syncNow();
    });

    expect(view.result.current.sync.owed).toBeGreaterThan(0);
    expect(readBaselines()["flaky-note"]).toBeUndefined();
  });

  it("reads what is actually there before pushing, so a failed push cannot overwrite a genuine edit unseen", async () => {
    // A false baseline after a failed push would silently lose the local edit.
    const { view, key } = await mount();
    const n = note("racing-note", { updatedAt: 500 });
    await saveNote(n, key, { preserveTimestamp: true });
    failPush.current.add("racing-note");

    await act(async () => {
      await view.result.current.syncNow();
    });
    expect(readBaselines()["racing-note"]).toBeUndefined();

    // The server never took the first push; another device now edits.
    failPush.current.delete("racing-note");
    remoteRows.current = [
      await remoteRow(
        note("racing-note", {
          content: "written by someone who never saw this device's edit",
          updatedAt: 999_999_999_999,
        }),
        key
      ),
    ];

    await act(async () => {
      await view.result.current.syncNow();
    });

    await waitFor(() =>
      expect(view.result.current.conflicts).toBeGreaterThan(0)
    );

    const stored = await view.result.current.getAllNotesForExport();
    const winner = stored.find(x => x.id === "racing-note");
    expect(winner?.content).toBe(
      "written by someone who never saw this device's edit"
    );

    const copy = stored.find(
      x => x.id !== "racing-note" && /conflicting copy/.test(x.title)
    );
    expect(copy?.content).toBe(`content of racing-note`);
  });
});

describe("a conflict copy survives before the note it lost to is overwritten", () => {
  it("saves the losing copy before the winning content lands on the original id", async () => {
    const { view, key } = await mount();
    const original = note("contested", { updatedAt: 100 });
    await saveNote(original, key, { preserveTimestamp: true });
    writeBaselines({ contested: 100 });
    remoteRows.current = [
      await remoteRow(note("contested", { updatedAt: 100 }), key),
    ];

    // Settle the "both sides agree" state before anyone diverges.
    await act(async () => {
      await view.result.current.syncNow();
    });

    await act(async () => {
      await view.result.current.loadNote("contested");
    });
    act(() => {
      view.result.current.updateCurrentNote({
        content: "typed here, and lost",
      });
    });
    remoteRows.current = [
      await remoteRow(
        note("contested", {
          content: "arrived from elsewhere",
          updatedAt: 9_000_000_000_000,
        }),
        key
      ),
    ];
    events.current = [];

    await act(async () => {
      await view.result.current.syncNow();
    });

    const saveNoteEvents = events.current
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => e.startsWith("saveNote:"));

    // The conflict copy is saved before the original is overwritten.
    const contestedIndices = saveNoteEvents
      .filter(({ e }) => e === "saveNote:contested")
      .map(({ i }) => i);
    const copyIndex = saveNoteEvents.find(
      ({ e }) => e !== "saveNote:contested"
    )?.i;

    expect(contestedIndices).toHaveLength(2);
    expect(copyIndex).toBeGreaterThanOrEqual(0);
    expect(copyIndex).toBeLessThan(contestedIndices[1]);
  });
});
