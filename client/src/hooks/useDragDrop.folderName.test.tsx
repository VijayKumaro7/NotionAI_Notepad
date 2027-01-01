/** A folder moved under a parent keeps its name apart from the folders there. */

import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { Folder } from "@/lib/storage";

const saved = vi.hoisted(() => ({ folders: [] as Folder[] }));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/storage", () => ({
  saveNote: vi.fn(async () => {}),
  saveFolder: vi.fn(async (folder: Folder) => {
    saved.folders.push(folder);
  }),
}));

import { useDragDrop } from "./useDragDrop";

const folder = (
  id: string,
  name: string,
  parentId: string | null,
  order = 0
): Folder => ({
  id,
  name,
  parentId,
  createdAt: 1,
  updatedAt: 1,
  order,
});

async function move(
  folders: Folder[],
  id: string,
  parentId: string | null,
  index = 0
) {
  saved.folders = [];
  const onFoldersChange = vi.fn();
  const { result } = renderHook(() =>
    useDragDrop({
      notes: [],
      folders,
      encryptionKey: null,
      onNotesChange: vi.fn(),
      onFoldersChange,
    })
  );
  await result.current.moveFolder(id, parentId, index);
  const after: Folder[] = onFoldersChange.mock.calls[0][0];
  return after.find(f => f.id === id)!;
}

describe("moving a folder", () => {
  const tree = [
    folder("top", "Top", null),
    folder("a", "Work", "top"),
    folder("b", "Work", null, 1),
  ];

  it("numbers it when the new parent already has a folder of that name", async () => {
    const moved = await move(tree, "b", "top");

    expect(moved.name).toBe("Work 2");
    expect(saved.folders[0].name).toBe("Work 2");
  });

  it("leaves the name when nothing there shares it", async () => {
    const moved = await move(
      [...tree, folder("c", "Other", "top", 2)],
      "c",
      null
    );

    expect(moved.name).toBe("Other");
  });

  it("does not rename a folder that is only reordered under its own parent", async () => {
    const twins = [
      folder("top", "Top", null),
      folder("a", "Work", "top", 0),
      folder("b", "Work", "top", 1),
    ];

    const moved = await move(twins, "b", "top", 0);

    expect(moved.name).toBe("Work");
  });
});
