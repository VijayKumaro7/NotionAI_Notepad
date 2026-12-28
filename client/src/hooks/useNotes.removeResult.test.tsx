/** removeNote says whether the note really went to the bin. */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

const deleteFails = vi.hoisted(() => ({ current: false }));

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ isAuthenticated: true }),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      client: {
        notes: {
          pull: { query: async () => [] },
          push: { mutate: async () => ({ ok: true }) },
        },
      },
    }),
  },
}));

vi.mock("@/lib/storage", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/storage")>();
  return {
    ...actual,
    deleteNote: vi.fn(async (...args: Parameters<typeof actual.deleteNote>) => {
      if (deleteFails.current) throw new Error("store refused");
      return actual.deleteNote(...args);
    }),
  };
});

import { useNotes } from "./useNotes";
import {
  getOrCreateEncryptionKey,
  LOCAL_KEY_ID,
  saveFolder,
  saveNote,
  getNote,
  type Note,
} from "@/lib/storage";

// One IDBFactory for the file and unique ids per test — see the note in
// `useNotes.sync.test.tsx`: a fresh factory means a fresh key.
let run = 0;
let FOLDER = "removeres-folder-0";
let NOTE = "removeres-note-0";
let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;

  run += 1;
  FOLDER = `removeres-folder-${run}`;
  NOTE = `removeres-note-${run}`;
  deleteFails.current = false;
  localStorage.clear();
});

const note = (): Note => ({
  id: NOTE,
  title: "Draft",
  content: "the original text",
  folderId: FOLDER,
  tags: [],
  createdAt: 1_000,
  updatedAt: 1_000,
  isEncrypted: false,
  order: 0,
});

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

async function openAndType(
  view: Awaited<ReturnType<typeof mountWithNote>>,
  content: string
) {
  await act(async () => {
    await view.result.current.loadNote(NOTE);
  });
  act(() => {
    view.result.current.updateCurrentNote({ content });
  });
}

describe("removeNote", () => {
  it("resolves true once the note is in the bin", async () => {
    const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
    const view = await mountWithNote(key);

    let removed: boolean | undefined;
    await act(async () => {
      removed = await view.result.current.removeNote(NOTE);
    });

    expect(removed).toBe(true);
    await waitFor(() =>
      expect(view.result.current.deletedNotes.map(n => n.id)).toContain(NOTE)
    );
  });

  it("resolves false when the delete did not happen", async () => {
    const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
    const view = await mountWithNote(key);
    deleteFails.current = true;

    let removed: boolean | undefined;
    await act(async () => {
      removed = await view.result.current.removeNote(NOTE);
    });

    expect(removed).toBe(false);
    expect(view.result.current.problem).toBe("store refused");
  });
});
