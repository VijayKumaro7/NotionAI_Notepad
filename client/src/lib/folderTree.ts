import type { Folder, Note } from "./storage";
import { sortByOrder } from "./dragDropUtils";

/**
 * The folder tree. Treat `parentId` as untrusted: it may be missing or
 * cyclic.
 */

/** Direct children of a folder, in display order. `null` gives the roots. */
export function childFolders(folders: Folder[], parentId: string | null) {
  return sortByOrder(folders.filter(f => f.parentId === parentId));
}

/** Roots, plus orphans so their notes stay reachable. */
export function rootFolders(folders: Folder[]) {
  const ids = new Set(folders.map(f => f.id));

  return sortByOrder(
    folders.filter(f => f.parentId === null || !ids.has(f.parentId))
  );
}

/** All descendants, cycle-safe. */
export function descendantIds(folders: Folder[], folderId: string): string[] {
  const found = new Set<string>();
  const queue = [folderId];

  while (queue.length > 0) {
    const current = queue.shift()!;

    for (const child of folders.filter(f => f.parentId === current)) {
      if (found.has(child.id)) continue;
      found.add(child.id);
      queue.push(child.id);
    }
  }

  return [...found];
}

/**
 * On delete, children move up a level rather than disappearing (there is no
 * undo).
 */
export function promoteChildren(folders: Folder[], folderId: string): Folder[] {
  const deleted = folders.find(f => f.id === folderId);
  if (!deleted) return [];

  // A folder that was its own ancestor would otherwise be promoted into
  // itself. Sending it to the root breaks the loop rather than preserving it.
  const parentId = deleted.parentId === folderId ? null : deleted.parentId;

  return folders
    .filter(f => f.parentId === folderId && f.id !== folderId)
    .map(f => ({ ...f, parentId, updatedAt: Date.now() }));
}

/**
 * Refile notes directly in a deleted folder. The destination must survive
 * the delete and is chosen by the caller.
 */
export function reparentNotes(
  notes: Note[],
  folderId: string,
  destinationFolderId: string
): Note[] {
  return notes
    .filter(n => n.folderId === folderId)
    .map(n => ({ ...n, folderId: destinationFolderId, updatedAt: Date.now() }));
}
