/**
 * Bringing a note back from the bin while a search or tag filter is on.
 *
 * `restoreDeletedNote` reloaded every note, so the list quietly became the
 * whole workspace while the search box and the tag badge still described a
 * narrower one. It asks the question the list is answering again instead.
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

import { useNotes } from "./useNotes";
import {
  getOrCreateEncryptionKey,
  LOCAL_KEY_ID,
  saveFolder,
  saveNote,
  type Note,
} from "@/lib/storage";

let run = 0;
let FOLDER = "restoreview-folder-0";
let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;
  run += 1;
  FOLDER = `restoreview-folder-${run}`;
  localStorage.clear();
});

const note = (id: string, title: string, tags: string[]): Note => ({
  id,
  title,
  content: "text",
  folderId: FOLDER,
  tags,
  createdAt: 1_000,
  updatedAt: 1_000,
  isEncrypted: false,
  order: 0,
});

async function arrange() {
  const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
  await saveFolder({
    id: FOLDER,
    name: "Work",
    parentId: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    order: 0,
  });
  const tag = `view-${run}`;
  const word = `needle${run}`;
  const hit = `hit-${run}`;
  const other = `other-${run}`;
  const binned = `binned-${run}`;
  await saveNote(note(hit, `${word} hit`, [tag]), key, {
    preserveTimestamp: true,
  });
  await saveNote(note(other, "something else", []), key, {
    preserveTimestamp: true,
  });
  await saveNote(note(binned, `binned plain ${run}`, []), key, {
    preserveTimestamp: true,
  });
  const view = renderHook(() => useNotes());
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  await act(() => view.result.current.loadAllNotes());
  await act(() => view.result.current.removeNote(binned));
  return { view, tag, word, hit, other, binned };
}

const ids = (view: { result: { current: { notes: Note[] } } }) =>
  view.result.current.notes.map(n => n.id);

describe("restoring from the bin while a view is on", () => {
  it("keeps the search results", async () => {
    const { view, word, hit, other, binned } = await arrange();

    await act(() => view.result.current.performSearch(word));
    expect(ids(view)).toEqual([hit]);

    await act(() => view.result.current.restoreDeletedNote(binned));

    expect(ids(view)).toEqual([hit]);
    expect(ids(view)).not.toContain(other);
    expect(ids(view)).not.toContain(binned);
  });

  it("keeps the tag filter's notes", async () => {
    const { view, tag, hit, other, binned } = await arrange();

    await act(() => view.result.current.filterByTag(tag));
    expect(ids(view)).toEqual([hit]);

    await act(() => view.result.current.restoreDeletedNote(binned));

    expect(view.result.current.activeTagFilter).toBe(tag);
    expect(ids(view)).toEqual([hit]);
    expect(ids(view)).not.toContain(other);
  });

  it("shows the restored note when it belongs in the search", async () => {
    const { view, binned } = await arrange();

    await act(() => view.result.current.performSearch(`binned plain ${run}`));
    expect(ids(view)).toEqual([]);

    await act(() => view.result.current.restoreDeletedNote(binned));

    expect(ids(view)).toEqual([binned]);
  });

  it("shows the whole workspace when no view is on", async () => {
    const { view, hit, other, binned } = await arrange();

    await act(() => view.result.current.restoreDeletedNote(binned));

    for (const id of [hit, other, binned]) expect(ids(view)).toContain(id);
  });
});
