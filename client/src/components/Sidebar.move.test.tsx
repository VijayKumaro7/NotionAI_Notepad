/** Filing a note into another folder without dragging it. */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

// One object, so the hook's functions keep their identity across renders.
const dragDrop = vi.hoisted(() => ({
  reorderNotesInFolder: vi.fn(),
  moveNoteToNewFolder: vi.fn(async () => undefined),
  moveFolder: vi.fn(async () => undefined),
}));
const moveFolder = dragDrop.moveFolder;
const moveNoteToNewFolder = dragDrop.moveNoteToNewFolder;
vi.mock("@/hooks/useDragDrop", () => ({ useDragDrop: () => dragDrop }));

import { Sidebar } from "./Sidebar";
import type { Folder, Note } from "@/lib/storage";

const folder = (
  id: string,
  name: string,
  order: number,
  parentId: string | null = null
) => ({ id, name, parentId, createdAt: 1, updatedAt: 1, order }) as Folder;

function props() {
  const note: Note = {
    id: "n1",
    title: "Plan",
    content: "",
    folderId: "a",
    tags: [],
    createdAt: 1,
    updatedAt: 1,
    isEncrypted: false,
    order: 0,
  };
  return {
    folders: [folder("a", "Alpha", 0), folder("b", "Beta", 1)],
    notes: [note],
    currentNote: null,
    encryptionKey: null,
    onSelectNote: vi.fn(),
    onCreateNote: vi.fn(),
    onCreateFolder: vi.fn(),
    onDeleteNote: vi.fn(),
    onDeleteFolder: vi.fn(),
    onUpdateFolder: vi.fn(),
    onNotesChange: vi.fn(),
    onFoldersChange: vi.fn(),
  };
}

/** Row actions show on hover, as they do for the delete button. */
async function openMoveList() {
  const row = (await screen.findByText("Plan")).closest('[draggable="true"]')!;
  fireEvent.mouseEnter(row);
  fireEvent.click(
    screen.getByRole("button", { name: "Move Plan to a folder" })
  );
}

beforeEach(() => {
  localStorage.clear();
  moveNoteToNewFolder.mockClear();
  moveFolder.mockClear();
});

describe("move to folder", () => {
  it("files the note into the folder picked, at the end", async () => {
    render(<Sidebar {...props()} />);

    await openMoveList();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Move Plan to folder" }),
      {
        target: { value: "b" },
      }
    );

    await vi.waitFor(() =>
      expect(moveNoteToNewFolder).toHaveBeenCalledWith("n1", "b", 0)
    );
  });

  it("does nothing when the note's own folder is picked", async () => {
    render(<Sidebar {...props()} />);

    await openMoveList();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Move Plan to folder" }),
      {
        target: { value: "a" },
      }
    );

    expect(moveNoteToNewFolder).not.toHaveBeenCalled();
  });

  it("closes the list on Escape", async () => {
    render(<Sidebar {...props()} />);

    await openMoveList();
    fireEvent.keyDown(
      screen.getByRole("combobox", { name: "Move Plan to folder" }),
      {
        key: "Escape",
      }
    );

    expect(
      screen.queryByRole("combobox", { name: "Move Plan to folder" })
    ).toBeNull();
  });
});

describe("move a folder", () => {
  const nested = () => {
    const p = props();
    // Alpha > Inner, and Beta beside it.
    return { ...p, folders: [...p.folders, folder("c", "Inner", 0, "a")] };
  };

  async function openFolderList(name: string) {
    const row = (await screen.findByText(name)).closest(".group")!;
    fireEvent.mouseEnter(row.closest("[draggable]")!);
    fireEvent.click(
      screen.getByRole("button", { name: `Move folder ${name}` })
    );
    return screen.getByRole("combobox", { name: `Move folder ${name} to` });
  }

  it("files the folder inside the one picked, after what is already there", async () => {
    render(<Sidebar {...nested()} />);

    fireEvent.change(await openFolderList("Beta"), { target: { value: "a" } });

    await vi.waitFor(() =>
      expect(moveFolder).toHaveBeenCalledWith("b", "a", 1)
    );
  });

  it("can send a nested folder to the top level", async () => {
    render(<Sidebar {...nested()} />);

    fireEvent.change(await openFolderList("Inner"), { target: { value: "" } });

    await vi.waitFor(() =>
      expect(moveFolder).toHaveBeenCalledWith("c", null, 2)
    );
  });

  it("never offers the folder itself or anything inside it", async () => {
    render(<Sidebar {...nested()} />);

    const list = await openFolderList("Alpha");
    const offered = Array.from(
      list.querySelectorAll('optgroup[label="Move to"] option')
    ).map(o => o.textContent?.trim());

    expect(offered).toEqual(["Top level", "Beta"]);
  });
});

describe("keyboard focus after the list closes", () => {
  it("returns to the note's row on Escape", async () => {
    render(<Sidebar {...props()} />);

    await openMoveList();
    fireEvent.keyDown(
      screen.getByRole("combobox", { name: "Move Plan to folder" }),
      { key: "Escape" }
    );

    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute("data-note-row")).toBe("n1")
    );
  });

  it("returns to the note's row after the note is moved", async () => {
    render(<Sidebar {...props()} />);

    await openMoveList();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Move Plan to folder" }),
      { target: { value: "b" } }
    );

    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute("data-note-row")).toBe("n1")
    );
  });

  it("returns to the folder's toggle on Escape", async () => {
    render(<Sidebar {...props()} />);

    const row = (await screen.findByText("Beta")).closest("[draggable]")!;
    fireEvent.mouseEnter(row);
    fireEvent.click(screen.getByRole("button", { name: "Move folder Beta" }));
    fireEvent.keyDown(
      screen.getByRole("combobox", { name: "Move folder Beta to" }),
      { key: "Escape" }
    );

    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute("data-folder-toggle")).toBe(
        "b"
      )
    );
  });
});
