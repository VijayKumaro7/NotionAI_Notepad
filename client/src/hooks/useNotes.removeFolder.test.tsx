/** The removeFolder wiring. Uses a fresh database per test. */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ isAuthenticated: false }),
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
  DB_NAME,
  closeDB,
  initializeDB,
  saveFolder,
  saveNote,
  getNote,
  getAllFolders,
  type Note,
  type Folder,
} from "@/lib/storage";

/**
 * storage.ts caches its connection, so each test needs a fresh database,
 * not just a new IDBFactory.
 */
beforeEach(async () => {
  closeDB();
  await new Promise<void>(resolve => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
  await initializeDB();
});

function folderRow(id: string, parentId: string | null): Folder {
  return {
    id,
    name: id,
    parentId,
    createdAt: 1_000,
    updatedAt: 1_000,
    order: 0,
  };
}

function noteRow(id: string, folderId: string): Note {
  return {
    id,
    title: id,
    content: "unencrypted for this test — the folderId is what matters",
    folderId,
    tags: [],
    createdAt: 1_000,
    updatedAt: 1_000,
    isEncrypted: false,
    order: 0,
  };
}

/** No key and preserved timestamps, so moves are detectable. */
const seedNote = (n: Note) =>
  saveNote(n, undefined, { preserveTimestamp: true });

/** NotesApp calls loadAllNotes, so the test must too. */
async function mount() {
  const view = renderHook(() => useNotes());
  await waitFor(() => expect(view.result.current.encryptionKey).not.toBeNull());
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  await act(() => view.result.current.loadAllNotes());
  return view;
}

describe("removeFolder", () => {
  it("reparents a folder's own notes to its parent, alongside promoting its subfolders", async () => {
    await saveFolder(folderRow("grand", null));
    await saveFolder(folderRow("parent", "grand"));
    await saveFolder(folderRow("child", "parent"));
    await seedNote(noteRow("in-parent", "parent"));
    await seedNote(noteRow("in-child", "child"));

    const view = await mount();
    await act(() => view.result.current.removeFolder("parent"));

    const folders = view.result.current.folders;
    expect(folders.find(f => f.id === "parent")).toBeUndefined();
    expect(folders.find(f => f.id === "child")?.parentId).toBe("grand");

    // Read back from storage to prove the write.
    const moved = await getNote("in-parent");
    expect(moved?.folderId).toBe("grand");

    // A note inside the *subfolder* was never on the deleted folder itself;
    // its own folder still exists (moved, not gone), so it is untouched.
    const untouched = await getNote("in-child");
    expect(untouched?.folderId).toBe("child");
  });

  it("reparents a root folder's notes to a sibling root folder that survives", async () => {
    await saveFolder(folderRow("a", null));
    await saveFolder(folderRow("b", null));
    await seedNote(noteRow("in-a", "a"));

    const view = await mount();
    await act(() => view.result.current.removeFolder("a"));

    expect(view.result.current.folders.map(f => f.id)).toEqual(["b"]);

    const moved = await getNote("in-a");
    expect(moved?.folderId).toBe("b");
  });

  it("creates a fresh folder when deleting the only one left, and never leaves that note without one", async () => {
    await saveFolder(folderRow("only", null));
    await seedNote(noteRow("the-note", "only"));

    const view = await mount();
    await act(() => view.result.current.removeFolder("only"));

    const folders = view.result.current.folders;
    expect(folders).toHaveLength(1);
    expect(folders[0].id).not.toBe("only");
    expect(folders[0].parentId).toBeNull();

    // Persisted, not just held in state — a reload must find the same folder
    // the note now points at.
    const onDisk = await getAllFolders();
    expect(onDisk.map(f => f.id)).toEqual([folders[0].id]);

    const moved = await getNote("the-note");
    expect(moved?.folderId).toBe(folders[0].id);
  });

  it("does not touch notes that were never in the deleted folder", async () => {
    await saveFolder(folderRow("gone", null));
    await saveFolder(folderRow("staying", null));
    await seedNote(noteRow("elsewhere", "staying"));

    const view = await mount();
    await act(() => view.result.current.removeFolder("gone"));

    const untouched = await getNote("elsewhere");
    expect(untouched?.folderId).toBe("staying");
    expect(untouched?.updatedAt).toBe(1_000);
  });
});
