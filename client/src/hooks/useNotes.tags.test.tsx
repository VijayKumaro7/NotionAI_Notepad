/** Renaming a tag, and numbering notes that share a name. */

import { describe, it, expect, beforeEach, vi } from "vitest";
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
let FOLDER = "tagtest-folder-0";
let NOTE = "tagtest-note-0";
let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;

  run += 1;
  FOLDER = `tagtest-folder-${run}`;
  NOTE = `tagtest-note-${run}`;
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

const key = () => getOrCreateEncryptionKey(LOCAL_KEY_ID);

async function seed(tagLists: string[][]) {
  const k = await key();
  await saveFolder({
    id: FOLDER,
    name: "Work",
    parentId: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    order: 0,
  });
  for (const [i, tags] of tagLists.entries()) {
    await saveNote(
      { ...note(), id: `${NOTE}-${i}`, title: `Note ${i}`, tags },
      k,
      { preserveTimestamp: true }
    );
  }
  return k;
}

describe("renameTag", () => {
  it("renames the tag on every note that has it and recounts", async () => {
    const k = await seed([["old", "keep"], ["old"], ["other"]]);
    const view = await mountWithNote(k);
    await waitFor(() =>
      expect(view.result.current.tagCounts).toMatchObject({ old: 2, other: 1 })
    );

    let changed: boolean | undefined;
    await act(async () => {
      changed = await view.result.current.renameTag("old", "fresh");
    });

    expect(changed).toBe(true);
    expect((await getNote(`${NOTE}-0`, k))?.tags).toEqual(["fresh", "keep"]);
    expect((await getNote(`${NOTE}-1`, k))?.tags).toEqual(["fresh"]);
    expect((await getNote(`${NOTE}-2`, k))?.tags).toEqual(["other"]);
    await waitFor(() =>
      expect(view.result.current.tagCounts).toEqual({
        fresh: 2,
        keep: 1,
        other: 1,
      })
    );
  });

  it("merges into a tag the note already has, once", async () => {
    const k = await seed([["Work", "old"]]);
    const view = await mountWithNote(k);

    await act(async () => {
      await view.result.current.renameTag("old", "work");
    });

    expect((await getNote(`${NOTE}-0`, k))?.tags).toEqual(["Work"]);
  });

  it("follows the tag when the list is filtered by it", async () => {
    const old = `old-${run}`;
    const fresh = `fresh-${run}`;
    const k = await seed([[old], ["other"]]);
    const view = await mountWithNote(k);
    await act(async () => {
      await view.result.current.filterByTag(old);
    });

    await act(async () => {
      await view.result.current.renameTag(old, fresh);
    });

    expect(view.result.current.activeTagFilter).toBe(fresh);
    expect(view.result.current.notes.map(n => n.id)).toEqual([`${NOTE}-0`]);
  });

  it("renames the tag on a note in the bin too, so a restore keeps it", async () => {
    const tag = `bin-${run}`;
    const k = await seed([[tag], [tag]]);
    const view = await mountWithNote(k);
    await act(async () => {
      await view.result.current.removeNote(`${NOTE}-0`);
    });

    let changed: boolean | undefined;
    await act(async () => {
      changed = await view.result.current.renameTag(tag, `${tag}-new`);
    });
    expect(changed).toBe(true);
    expect(view.result.current.deletedNotes[0]?.tags).toEqual([`${tag}-new`]);

    await act(async () => {
      await view.result.current.restoreDeletedNote(`${NOTE}-0`);
    });
    expect((await getNote(`${NOTE}-0`, k))?.tags).toEqual([`${tag}-new`]);
  });

  it("changes nothing for an unknown tag or an empty name", async () => {
    const k = await seed([["a"]]);
    const view = await mountWithNote(k);

    let none: boolean | undefined;
    let empty: boolean | undefined;
    await act(async () => {
      none = await view.result.current.renameTag("missing", "b");
      empty = await view.result.current.renameTag("a", " # ");
    });

    expect(none).toBe(false);
    expect(empty).toBe(false);
    expect((await getNote(`${NOTE}-0`, k))?.tags).toEqual(["a"]);
  });
});

describe("createNote names", () => {
  it("numbers a note whose name is already taken in the folder", async () => {
    const k = await seed([[]]);
    const view = await mountWithNote(k);

    const titles: string[] = [];
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        const created = await view.result.current.createNote(FOLDER, "Note 0");
        titles.push(created.title);
      });
    }

    expect(titles).toEqual(["Note 0 2", "Note 0 3", "Note 0 4"]);
  });

  it("leaves a name nobody has alone", async () => {
    const k = await seed([[]]);
    const view = await mountWithNote(k);

    let title = "";
    await act(async () => {
      title = (await view.result.current.createNote(FOLDER, "Fresh")).title;
    });

    expect(title).toBe("Fresh");
  });
});

describe("folder names", () => {
  // Folders from earlier tests share the store, so each test names its own.
  it("numbers a folder whose name a sibling already has, ignoring case and padding", async () => {
    const k = await seed([[]]);
    const view = await mountWithNote(k);
    const base = `Team${run}`;

    const names: string[] = [];
    for (const wanted of [base, ` ${base.toLowerCase()} `, base]) {
      await act(async () => {
        names.push((await view.result.current.createFolder(wanted, null)).name);
      });
    }

    expect(names).toEqual([base, `${base.toLowerCase()} 2`, `${base} 3`]);
  });

  it("allows the same name under a different parent", async () => {
    const k = await seed([[]]);
    const view = await mountWithNote(k);
    const base = `Team${run}`;
    await act(async () => {
      await view.result.current.createFolder(base, null);
    });

    let name = "";
    await act(async () => {
      name = (await view.result.current.createFolder(base, FOLDER)).name;
    });

    expect(name).toBe(base);
  });

  it("numbers a rename onto a sibling's name, but not onto its own", async () => {
    const k = await seed([[]]);
    const view = await mountWithNote(k);
    const base = `Team${run}`;
    let other = "";
    await act(async () => {
      await view.result.current.createFolder(base, null);
      other = (await view.result.current.createFolder(`Other${run}`, null)).id;
    });

    await act(async () => {
      await view.result.current.updateFolder(other, { name: base });
    });
    await waitFor(() =>
      expect(view.result.current.folders.find(f => f.id === other)?.name).toBe(
        `${base} 2`
      )
    );

    await act(async () => {
      await view.result.current.updateFolder(other, { name: `${base} 2` });
    });
    expect(view.result.current.folders.find(f => f.id === other)?.name).toBe(
      `${base} 2`
    );
  });
});
