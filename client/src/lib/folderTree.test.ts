import { describe, expect, it } from "vitest";
import type { Folder, Note } from "./storage";
import {
  childFolders,
  descendantIds,
  folderChoices,
  promoteChildren,
  reparentNotes,
  rootFolders,
} from "./folderTree";

function folder(id: string, parentId: string | null, order = 0): Folder {
  return {
    id,
    name: id,
    parentId,
    order,
    createdAt: 0,
    updatedAt: 0,
  };
}

function note(id: string, folderId: string): Note {
  return {
    id,
    title: id,
    content: "",
    folderId,
    tags: [],
    order: 0,
    createdAt: 0,
    updatedAt: 0,
    isEncrypted: false,
  };
}

describe("childFolders", () => {
  it("returns direct children in order", () => {
    const folders = [
      folder("b", "root", 2),
      folder("a", "root", 1),
      folder("deep", "a"),
      folder("root", null),
    ];

    expect(childFolders(folders, "root").map(f => f.id)).toEqual(["a", "b"]);
  });

  it("returns the roots for null", () => {
    const folders = [folder("root", null), folder("child", "root")];
    expect(childFolders(folders, null).map(f => f.id)).toEqual(["root"]);
  });
});

describe("rootFolders", () => {
  it("includes folders with no parent", () => {
    const folders = [folder("root", null), folder("child", "root")];
    expect(rootFolders(folders).map(f => f.id)).toEqual(["root"]);
  });

  // Rendering nowhere is how a folder's notes become unreachable without
  // anyone being told.
  it("rescues a folder whose parent is gone", () => {
    const folders = [folder("orphan", "deleted-parent")];
    expect(rootFolders(folders).map(f => f.id)).toEqual(["orphan"]);
  });

  it("does not duplicate a folder that is both", () => {
    const folders = [folder("root", null), folder("orphan", "gone")];
    expect(
      rootFolders(folders)
        .map(f => f.id)
        .sort()
    ).toEqual(["orphan", "root"]);
  });
});

describe("descendantIds", () => {
  it("finds every folder beneath one", () => {
    const folders = [
      folder("root", null),
      folder("a", "root"),
      folder("b", "root"),
      folder("deep", "a"),
    ];

    expect(descendantIds(folders, "root").sort()).toEqual(["a", "b", "deep"]);
  });

  it("is empty for a leaf", () => {
    expect(descendantIds([folder("leaf", null)], "leaf")).toEqual([]);
  });

  // The failure the seen-set exists for: a parentId loop once froze the tab.
  it("terminates on a cycle", () => {
    const folders = [folder("a", "b"), folder("b", "a")];
    expect(descendantIds(folders, "a").sort()).toEqual(["a", "b"]);
  });
});

describe("promoteChildren", () => {
  it("lifts children to where the deleted folder was", () => {
    const folders = [
      folder("grand", null),
      folder("parent", "grand"),
      folder("child", "parent"),
    ];

    const promoted = promoteChildren(folders, "parent");
    expect(promoted.map(f => [f.id, f.parentId])).toEqual([["child", "grand"]]);
  });

  it("sends children of a root folder to the root", () => {
    const folders = [folder("root", null), folder("child", "root")];
    expect(promoteChildren(folders, "root")[0].parentId).toBeNull();
  });

  it("leaves a childless folder alone", () => {
    expect(promoteChildren([folder("leaf", null)], "leaf")).toEqual([]);
  });

  it("returns nothing for a folder that is not there", () => {
    expect(promoteChildren([folder("a", null)], "missing")).toEqual([]);
  });

  it("does not promote a self-parented folder into itself", () => {
    const folders = [folder("loop", "loop"), folder("child", "loop")];
    const promoted = promoteChildren(folders, "loop");

    expect(promoted.map(f => f.id)).toEqual(["child"]);
    expect(promoted[0].parentId).toBeNull();
  });
});

describe("reparentNotes", () => {
  it("refiles notes filed directly on the folder", () => {
    const notes = [note("a", "deleted"), note("b", "deleted")];
    const reparented = reparentNotes(notes, "deleted", "elsewhere");

    expect(reparented.map(n => [n.id, n.folderId])).toEqual([
      ["a", "elsewhere"],
      ["b", "elsewhere"],
    ]);
  });

  it("leaves notes in other folders out of the result entirely", () => {
    const notes = [note("mine", "deleted"), note("not-mine", "other")];
    const reparented = reparentNotes(notes, "deleted", "elsewhere");

    expect(reparented.map(n => n.id)).toEqual(["mine"]);
  });

  it("is empty when the folder held no notes directly", () => {
    const notes = [note("in-a-subfolder", "child-of-deleted")];
    expect(reparentNotes(notes, "deleted", "elsewhere")).toEqual([]);
  });

  it("stamps updatedAt on every note it moves", () => {
    const [moved] = reparentNotes([note("a", "deleted")], "deleted", "root");
    expect(moved.updatedAt).toBeGreaterThan(0);
  });
});

describe("folderChoices", () => {
  const f = folder;

  it("lists folders in tree order with their depth", () => {
    const folders = [
      f("b", null, 1),
      f("a2", "a", 1),
      f("a", null, 0),
      f("a1", "a", 0),
    ];

    expect(folderChoices(folders).map(c => `${c.depth}${c.id}`)).toEqual([
      "0a",
      "1a1",
      "1a2",
      "0b",
    ]);
  });

  it("lists a folder inside a loop once", () => {
    const loop = [f("x", "y", 0), f("y", "x", 0)];

    expect(folderChoices(loop).length).toBeLessThanOrEqual(2);
  });
});
