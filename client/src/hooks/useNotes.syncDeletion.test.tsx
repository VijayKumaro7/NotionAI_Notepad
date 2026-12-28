/** Deleting must drop the debounce's hold, or sync resurrects the note. */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

const remoteRows = vi.hoisted(() => ({ current: [] as unknown[] }));
const authed = vi.hoisted(() => ({ current: true }));

/** Set to refuse pushes, which is how a deletion's tombstone becomes owed. */
const pushFails = vi.hoisted(() => ({ current: false }));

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
            mutate: async () => {
              if (pushFails.current) throw new Error("offline");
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
  type Note,
} from "@/lib/storage";
import { encryptNotePayload } from "@/lib/syncService";

/** One IDBFactory for the file; see useNotes.sync.test.tsx. */
let run = 0;
let FOLDER = "deletion-folder-0";
let NOTE = "deletion-note-0";

let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;

  run += 1;
  FOLDER = `deletion-folder-${run}`;
  NOTE = `deletion-note-${run}`;

  remoteRows.current = [];
  pushFails.current = false;
  authed.current = true;
  localStorage.clear();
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

async function remoteRow(n: Note, key: CryptoKey) {
  return {
    clientId: n.id,
    payload: await encryptNotePayload(n, key),
    deleted: false,
    serverUpdatedAt: n.updatedAt,
  };
}

type View = {
  result: {
    current: {
      sync: { owed: number; phase: string; lastSyncedAt: number | null };
    };
  };
};

/** The deletion push is not awaited; wait for the failure to be recorded. */
async function owed(view: View) {
  await waitFor(() => expect(view.result.current.sync.owed).toBeGreaterThan(0));
}

/**
 * Seed storage directly to avoid createNote's push, and wait for the mount
 * sync.
 */
async function mountWithNote(key: CryptoKey) {
  await saveFolder({
    id: FOLDER,
    name: "Work",
    parentId: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    order: 0,
  });
  await saveNote(note(), key, { preserveTimestamp: true });

  const view = renderHook(() => useNotes());
  await waitFor(() => expect(view.result.current.encryptionKey).not.toBeNull());
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  await waitFor(() => {
    expect(view.result.current.sync.lastSyncedAt).not.toBeNull();
    expect(view.result.current.sync.phase).not.toBe("syncing");
  });
  return view;
}

/** The note must be in the debounce, or the test proves nothing. */
async function opened(view: {
  result: {
    current: {
      loadNote: (id: string) => Promise<void>;
      updateCurrentNote: (updates: Partial<Note>) => void;
    };
  };
}) {
  await act(async () => {
    await view.result.current.loadNote(NOTE);
  });
  act(() => {
    view.result.current.updateCurrentNote({ content: "typed, then deleted" });
  });
}

describe("a deletion the server never took", () => {
  it("is not undone by the row still sitting there", async () => {
    const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
    const view = await mountWithNote(key);
    await opened(view);

    // Delete it while the server is refusing, so the tombstone is owed.
    pushFails.current = true;
    await act(async () => {
      await view.result.current.removeNote(NOTE);
    });
    await owed(view);

    // From the server's side this looks like a note this device has never
    // seen, which is exactly why the merge would otherwise put it back.
    remoteRows.current = [await remoteRow(note(), key)];

    await act(async () => {
      await view.result.current.syncNow();
    });

    expect(await getNote(NOTE)).toBeNull();
  });

  it("stays deleted across repeated syncs", async () => {
    const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
    const view = await mountWithNote(key);
    await opened(view);

    pushFails.current = true;
    await act(async () => {
      await view.result.current.removeNote(NOTE);
    });
    await owed(view);
    remoteRows.current = [await remoteRow(note(), key)];

    // The failure mode this guards is not a one-off: a deletion that comes
    // back does it on every beat, so a single pass proves less than it looks.
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await view.result.current.syncNow();
      });
    }

    expect(await getNote(NOTE)).toBeNull();
  });
});
