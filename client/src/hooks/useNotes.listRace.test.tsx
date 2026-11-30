/**
 * The list on screen answers the last question asked of it.
 *
 * A search decrypts every note, so its answer lands some time after it was
 * asked. `performSearch` wrote whatever came back into the list without asking
 * whether the person had moved on: search for something, clear the box (which
 * reloads the whole workspace) or pick a tag, and the slower search landed
 * afterwards and put its results over the list, under a header that no longer
 * described them. The three writers of that list — search, reload, tag filter
 * — now share one counter, and an answer for a question that has been replaced
 * is dropped.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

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

const search = vi.hoisted(() => ({
  pending: null as null | ((value: unknown[]) => void),
}));

vi.mock("@/lib/storage", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/storage")>();
  return {
    ...actual,
    searchNotes: () =>
      new Promise<unknown[]>(resolve => {
        search.pending = resolve;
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

let run = 0;
let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;
  run += 1;
  search.pending = null;
  localStorage.clear();
});

async function seed() {
  const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
  const folder = `race-folder-${run}`;
  await saveFolder({
    id: folder,
    name: "Work",
    parentId: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    order: 0,
  });
  const make = (id: string): Note => ({
    id,
    title: id,
    content: "text",
    folderId: folder,
    tags: [],
    createdAt: 1_000,
    updatedAt: 1_000,
    isEncrypted: false,
    order: 0,
  });
  await saveNote(make(`one-${run}`), key, { preserveTimestamp: true });
  await saveNote(make(`two-${run}`), key, { preserveTimestamp: true });
  return [`one-${run}`, `two-${run}`];
}

describe("a search that answers after the list moved on", () => {
  it("does not overwrite a reload of the whole workspace", async () => {
    const ids = await seed();
    const view = renderHook(() => useNotes());
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    await act(async () => {
      await view.result.current.loadAllNotes();
    });
    expect(view.result.current.notes.length).toBeGreaterThanOrEqual(2);

    let searching!: Promise<void>;
    act(() => {
      searching = view.result.current.performSearch("one");
    });
    await waitFor(() => expect(search.pending).not.toBeNull());

    // The box is cleared: the whole workspace is loaded while the search waits.
    await act(async () => {
      await view.result.current.loadAllNotes();
    });
    expect(view.result.current.notes.map(n => n.id)).toEqual(
      expect.arrayContaining(ids)
    );

    // The slow search now answers with a single note.
    await act(async () => {
      search.pending!([{ id: ids[0] }]);
      await searching;
    });

    expect(view.result.current.notes.map(n => n.id)).toEqual(
      expect.arrayContaining(ids)
    );
  });

  it("still applies the answer when nothing replaced the question", async () => {
    const ids = await seed();
    const view = renderHook(() => useNotes());
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    await act(async () => {
      await view.result.current.loadAllNotes();
    });
    expect(view.result.current.notes.length).toBeGreaterThanOrEqual(2);

    let searching!: Promise<void>;
    act(() => {
      searching = view.result.current.performSearch("one");
    });
    await waitFor(() => expect(search.pending).not.toBeNull());

    await act(async () => {
      search.pending!([{ id: ids[0] }]);
      await searching;
    });

    expect(view.result.current.notes.map(n => n.id)).toEqual([ids[0]]);
  });
});
