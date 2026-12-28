/** Tag counts, and renaming the tag the list is filtered by. */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Sidebar } from "./Sidebar";
import type { Folder, Note } from "@/lib/storage";

const folder: Folder = {
  id: "f1",
  name: "Work",
  parentId: null,
  createdAt: 1,
  updatedAt: 1,
  order: 0,
};

function props(extra: Partial<React.ComponentProps<typeof Sidebar>> = {}) {
  const note: Note = {
    id: "n1",
    title: "A note",
    content: "",
    folderId: folder.id,
    tags: ["work"],
    createdAt: 1,
    updatedAt: 1,
    isEncrypted: false,
    order: 0,
  };
  return {
    folders: [folder],
    notes: [note],
    currentNote: null,
    encryptionKey: null,
    availableTags: ["ideas", "work"],
    tagCounts: { ideas: 1, work: 3 },
    onSelectNote: vi.fn(),
    onCreateNote: vi.fn(),
    onCreateFolder: vi.fn(),
    onDeleteNote: vi.fn(),
    onDeleteFolder: vi.fn(),
    onUpdateFolder: vi.fn(),
    onNotesChange: vi.fn(),
    onFoldersChange: vi.fn(),
    onFilterByTag: vi.fn(),
    ...extra,
  };
}

beforeEach(() => localStorage.clear());

describe("tag counts", () => {
  it("shows how many notes carry each tag", () => {
    render(<Sidebar {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Tags/ }));

    expect(screen.getByRole("button", { name: "#work 3" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "#ideas 1" })).toBeTruthy();
  });
});

describe("renaming the filtered tag", () => {
  it("applies the typed name on Enter", () => {
    const onRenameTag = vi.fn(async () => true);
    render(<Sidebar {...props({ activeTagFilter: "work", onRenameTag })} />);

    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    const box = screen.getByRole("textbox", { name: "New name for tag work" });
    fireEvent.change(box, { target: { value: "office" } });
    fireEvent.keyDown(box, { key: "Enter" });

    expect(onRenameTag).toHaveBeenCalledWith("work", "office");
  });

  it("leaves everything alone on Escape", () => {
    const onRenameTag = vi.fn();
    render(<Sidebar {...props({ activeTagFilter: "work", onRenameTag })} />);

    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    const box = screen.getByRole("textbox", { name: "New name for tag work" });
    fireEvent.change(box, { target: { value: "office" } });
    fireEvent.keyDown(box, { key: "Escape" });

    expect(onRenameTag).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("offers no rename when nothing can handle it", () => {
    render(<Sidebar {...props({ activeTagFilter: "work" })} />);

    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
  });

  it("applies the typed name on blur, same as a folder rename", () => {
    const onRenameTag = vi.fn(async () => true);
    render(<Sidebar {...props({ activeTagFilter: "work", onRenameTag })} />);

    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    const box = screen.getByRole("textbox", { name: "New name for tag work" });
    fireEvent.change(box, { target: { value: "office" } });
    fireEvent.blur(box);

    expect(onRenameTag).toHaveBeenCalledWith("work", "office");
  });

  it("cancels on a blur with nothing typed", () => {
    const onRenameTag = vi.fn();
    render(<Sidebar {...props({ activeTagFilter: "work", onRenameTag })} />);

    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    const box = screen.getByRole("textbox", { name: "New name for tag work" });
    fireEvent.change(box, { target: { value: "  " } });
    fireEvent.blur(box);

    expect(onRenameTag).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
