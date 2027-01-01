/** Any move must end in the dropped order. */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import type { Note } from "@/lib/storage";

const saved = vi.hoisted(() => ({ notes: [] as Note[] }));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/storage", () => ({
  saveNote: vi.fn(async (note: Note) => {
    saved.notes.push(note);
  }),
  saveFolder: vi.fn(async () => {}),
}));

import { useDragDrop } from "./useDragDrop";
import { toast } from "sonner";

const note = (id: string, order: number, folderId = "f1"): Note => ({
  id,
  title: id,
  content: "",
  folderId,
  tags: [],
  createdAt: 1,
  updatedAt: 1,
  isEncrypted: false,
  order,
});

beforeEach(() => {
  saved.notes = [];
});

async function reorder(orders: number[], from: number, to: number) {
  const notes = orders.map((o, i) => note(`n${i}`, o));
  const onNotesChange = vi.fn();
  const { result } = renderHook(() =>
    useDragDrop({
      notes,
      folders: [],
      encryptionKey: null,
      onNotesChange,
      onFoldersChange: vi.fn(),
    })
  );
  await result.current.reorderNotesInFolder("f1", from, to);
  const after: Note[] = onNotesChange.mock.calls[0][0];
  return after.sort((a, b) => a.order - b.order).map(n => n.id);
}

const expected = (n: number, from: number, to: number) => {
  const ids = Array.from({ length: n }, (_, i) => `n${i}`);
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved);
  return ids;
};

describe("reordering notes within a folder", () => {
  it("puts the note where it was dropped, for every move of four notes", async () => {
    for (let from = 0; from < 4; from++) {
      for (let to = 0; to < 4; to++) {
        if (from === to) continue;
        expect(await reorder([0, 1, 2, 3], from, to), `${from}->${to}`).toEqual(
          expected(4, from, to)
        );
      }
    }
  });

  it("does so from orders that are not 0..n-1, including ties", async () => {
    expect(await reorder([5, 5, 5], 0, 2)).toEqual(["n1", "n2", "n0"]);
    expect(await reorder([0.5, 1.5, 9, 40], 3, 1)).toEqual([
      "n0",
      "n3",
      "n1",
      "n2",
    ]);
  });

  it("writes only the notes whose place changed", async () => {
    await reorder([0, 1, 2, 3], 3, 2);
    expect(saved.notes.map(n => n.id).sort()).toEqual(["n2", "n3"]);
  });

  it("refuses while a search or tag filter could be hiding siblings", async () => {
    const notes = [note("n0", 0), note("n1", 1)];
    const onNotesChange = vi.fn();
    const { result } = renderHook(() =>
      useDragDrop({
        notes,
        folders: [],
        encryptionKey: null,
        onNotesChange,
        onFoldersChange: vi.fn(),
        listNarrowed: true,
      })
    );

    await result.current.reorderNotesInFolder("f1", 0, 1);

    expect(saved.notes).toEqual([]);
    expect(onNotesChange).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/search/i));
  });
});
