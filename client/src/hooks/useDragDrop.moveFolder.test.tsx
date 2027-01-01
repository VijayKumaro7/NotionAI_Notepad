/** Moving a folder keeps sibling names apart, the same as create or rename. */

import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { Folder, Note } from "@/lib/storage";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/storage", () => ({
  saveNote: vi.fn(async () => {}),
  saveFolder: vi.fn(async () => {}),
}));

import { useDragDrop } from "./useDragDrop";

const folder = (
  id: string,
  name: string,
  parentId: string | null,
  order: number
): Folder => ({
  id,
  name,
  parentId,
  createdAt: 1,
  updatedAt: 1,
  order,
});

function setup(folders: Folder[]) {
  const onFoldersChange = vi.fn();
  const { result } = renderHook(() =>
    useDragDrop({
      notes: [] as Note[],
      folders,
      encryptionKey: null,
      onNotesChange: vi.fn(),
      onFoldersChange,
    })
  );
  return { result, onFoldersChange };
}

describe("moveFolder", () => {
  it("numbers a folder moved beside a sibling that already has its name", async () => {
    const folders = [
      folder("work-a", "Work", null, 0),
      folder("work-b", "Work", "parent", 0),
      folder("parent", "Parent", null, 1),
    ];
    const { result, onFoldersChange } = setup(folders);

    await result.current.moveFolder("work-a", "parent", 1);

    const updated = onFoldersChange.mock.calls[0][0] as Folder[];
    expect(updated.find((f: Folder) => f.id === "work-a")?.name).toBe("Work 2");
  });

  it("keeps the name when the destination has no clash", async () => {
    const folders = [
      folder("work-a", "Work", null, 0),
      folder("parent", "Parent", null, 1),
    ];
    const { result, onFoldersChange } = setup(folders);

    await result.current.moveFolder("work-a", "parent", 0);

    const updated = onFoldersChange.mock.calls[0][0] as Folder[];
    expect(updated.find((f: Folder) => f.id === "work-a")?.name).toBe("Work");
  });

  it("does not renumber a folder reordered among the same siblings", async () => {
    const folders = [
      folder("a", "Alpha", null, 0),
      folder("b", "Beta", null, 1),
    ];
    const { result, onFoldersChange } = setup(folders);

    await result.current.moveFolder("a", null, 1);

    const updated = onFoldersChange.mock.calls[0][0] as Folder[];
    expect(updated.find((f: Folder) => f.id === "a")?.name).toBe("Alpha");
  });
});
