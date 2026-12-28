/** The sidebar moves a note that is open in the editor. */

import { it, expect, beforeEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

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
let FOLDER = "movetest-folder-0";
let NOTE = "movetest-note-0";
let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;

  run += 1;
  FOLDER = `movetest-folder-${run}`;
  NOTE = `movetest-note-${run}`;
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

const OTHER = () => `${FOLDER}-other`;

it("keeps a move made in the sidebar when the open note is edited afterwards", async () => {
  const k = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
  const view = await mountWithNote(k);
  await saveFolder({
    id: OTHER(),
    name: "Other",
    parentId: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    order: 1,
  });
  await act(async () => {
    await view.result.current.loadNote(NOTE);
  });
  await waitFor(() => expect(view.result.current.currentNote?.id).toBe(NOTE));

  // What the drag handler does: save the note elsewhere, hand the list over.
  const moved = { ...note(), folderId: OTHER(), order: 5, updatedAt: 2_000 };
  await saveNote(moved, k, { preserveTimestamp: true });
  act(() => {
    view.result.current.replaceNotes([moved]);
  });

  act(() => {
    view.result.current.updateCurrentNote({ content: "typed after the move" });
  });
  await act(async () => {
    await view.result.current.saveNow();
  });

  const stored = await getNote(NOTE, k);
  expect(stored?.content).toBe("typed after the move");
  expect(stored?.folderId).toBe(OTHER());
  expect(stored?.order).toBe(5);
});
