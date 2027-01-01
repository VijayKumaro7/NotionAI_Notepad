/** Alt+Up / Alt+Down nudges a focused note or folder one place. */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const dragDrop = vi.hoisted(() => ({
  reorderNotesInFolder: vi.fn(async () => undefined),
  moveNoteToNewFolder: vi.fn(async () => undefined),
  moveFolder: vi.fn(async () => undefined),
}));
vi.mock("@/hooks/useDragDrop", () => ({ useDragDrop: () => dragDrop }));

import { Sidebar } from "./Sidebar";
import type { Folder, Note } from "@/lib/storage";

const folder = (id: string, name: string, order: number): Folder => ({
  id,
  name,
  parentId: null,
  createdAt: 1,
  updatedAt: 1,
  order,
});
const note = (id: string, title: string, order: number): Note => ({
  id,
  title,
  content: "",
  folderId: "a",
  tags: [],
  createdAt: 1,
  updatedAt: 1,
  isEncrypted: false,
  order,
});

function props() {
  return {
    folders: [folder("a", "Alpha", 0), folder("b", "Beta", 1)],
    notes: [note("n1", "First", 0), note("n2", "Second", 1)],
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

const noteRow = (title: string) =>
  screen.getByText(title, { selector: "[data-note-row]" });

beforeEach(() => {
  localStorage.clear();
  dragDrop.reorderNotesInFolder.mockClear();
  dragDrop.moveFolder.mockClear();
});

describe("reordering a note with the keyboard", () => {
  it("moves it down one place on Alt+ArrowDown", async () => {
    render(<Sidebar {...props()} />);

    fireEvent.keyDown(noteRow("First"), { key: "ArrowDown", altKey: true });

    await vi.waitFor(() =>
      expect(dragDrop.reorderNotesInFolder).toHaveBeenCalledWith("a", 0, 1)
    );
  });

  it("moves it up one place on Alt+ArrowUp", async () => {
    render(<Sidebar {...props()} />);

    fireEvent.keyDown(noteRow("Second"), { key: "ArrowUp", altKey: true });

    await vi.waitFor(() =>
      expect(dragDrop.reorderNotesInFolder).toHaveBeenCalledWith("a", 1, 0)
    );
  });

  it("stays put at either end, and without Alt", () => {
    render(<Sidebar {...props()} />);

    fireEvent.keyDown(noteRow("First"), { key: "ArrowUp", altKey: true });
    fireEvent.keyDown(noteRow("Second"), { key: "ArrowDown", altKey: true });
    fireEvent.keyDown(noteRow("First"), { key: "ArrowDown" });

    expect(dragDrop.reorderNotesInFolder).not.toHaveBeenCalled();
  });
});

describe("reordering a folder with the keyboard", () => {
  it("moves it down one place among its siblings", async () => {
    render(<Sidebar {...props()} />);

    fireEvent.keyDown(screen.getByRole("button", { name: /Alpha/ }), {
      key: "ArrowDown",
      altKey: true,
    });

    await vi.waitFor(() =>
      expect(dragDrop.moveFolder).toHaveBeenCalledWith("a", null, 1)
    );
  });

  it("stays put at the top", () => {
    render(<Sidebar {...props()} />);

    fireEvent.keyDown(screen.getByRole("button", { name: /Alpha/ }), {
      key: "ArrowUp",
      altKey: true,
    });

    expect(dragDrop.moveFolder).not.toHaveBeenCalled();
  });
});

/** Row actions show on hover, as they do for the delete button. */
async function openMoveList(title: string) {
  const row = screen.getByText(title, { selector: "[data-note-row]" });
  fireEvent.mouseEnter(row.closest('[draggable="true"]')!);
  fireEvent.click(
    screen.getByRole("button", { name: `Move ${title} to a folder` })
  );
  return screen.getByRole("combobox", { name: `Move ${title} to folder` });
}

describe("reordering from the move list, for touch", () => {
  it("moves a note down one place", async () => {
    render(<Sidebar {...props()} />);

    fireEvent.change(await openMoveList("First"), {
      target: { value: "__down" },
    });

    await vi.waitFor(() =>
      expect(dragDrop.reorderNotesInFolder).toHaveBeenCalledWith("a", 0, 1)
    );
  });

  it("does not offer up for the first note or down for the last", async () => {
    render(<Sidebar {...props()} />);

    const first = await openMoveList("First");
    const up = (list: HTMLElement) =>
      (list.querySelector('option[value="__up"]') as HTMLOptionElement)
        .disabled;
    const down = (list: HTMLElement) =>
      (list.querySelector('option[value="__down"]') as HTMLOptionElement)
        .disabled;
    expect(up(first)).toBe(true);
    expect(down(first)).toBe(false);

    fireEvent.keyDown(first, { key: "Escape" });
    const last = await openMoveList("Second");
    expect(up(last)).toBe(false);
    expect(down(last)).toBe(true);
  });

  it("moves a folder down one place among its siblings", async () => {
    render(<Sidebar {...props()} />);

    const row = (await screen.findByText("Alpha")).closest("[draggable]")!;
    fireEvent.mouseEnter(row);
    fireEvent.click(screen.getByRole("button", { name: "Move folder Alpha" }));
    fireEvent.change(
      screen.getByRole("combobox", { name: "Move folder Alpha to" }),
      { target: { value: "__down" } }
    );

    await vi.waitFor(() =>
      expect(dragDrop.moveFolder).toHaveBeenCalledWith("a", null, 1)
    );
  });
});
