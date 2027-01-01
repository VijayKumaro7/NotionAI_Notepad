import { Note, Folder } from "./storage";

export type DragItem = {
  id: string;
  type: "note" | "folder";
  folderId?: string;
};

export type DropZone = {
  type: "folder" | "note-list";
  folderId?: string;
  targetId?: string;
  position?: "before" | "after";
};

/**
 * Calculate new order value for reordered items
 */
export function calculateNewOrder(
  items: (Note | Folder)[],
  targetIndex: number
): number {
  if (items.length === 0) return 0;

  if (targetIndex === 0) {
    // Halving 0 gives 0 and ties the items.
    return items[0].order > 0 ? items[0].order / 2 : items[0].order - 1;
  }

  if (targetIndex >= items.length) {
    // Insert at end - add 1 to last item's order
    return items[items.length - 1].order + 1;
  }

  // Insert between two items - average their orders
  const prevOrder = items[targetIndex - 1].order;
  const nextOrder = items[targetIndex].order;
  return (prevOrder + nextOrder) / 2;
}

/**
 * Reorder items in a list
 */
export function reorderItems<T extends Note | Folder>(
  items: T[],
  sourceIndex: number,
  targetIndex: number
): T[] {
  const result = Array.from(items);
  const [removed] = result.splice(sourceIndex, 1);
  result.splice(targetIndex, 0, removed);
  return result;
}

/**
 * Move note to different folder. `notesInFolder` is read from whatever note
 * list the caller currently has on screen, which a search or a tag filter
 * can narrow to far fewer than the target folder really holds. Appending —
 * `targetIndex` at or past the end of that possibly-incomplete list — must
 * not then average against notes that are not really there: a fresh note
 * already gets `order: Date.now()`, and appending here the same way is
 * always after every note actually in the folder, filtered view or not.
 * A drop between two specific, visible notes still trusts the list it was
 * given.
 */
export function moveNoteToFolder(
  note: Note,
  targetFolderId: string,
  targetIndex: number,
  notesInFolder: Note[]
): Note {
  return {
    ...note,
    folderId: targetFolderId,
    order:
      targetIndex >= notesInFolder.length
        ? Date.now()
        : calculateNewOrder(notesInFolder, targetIndex),
    updatedAt: Date.now(),
  };
}

/**
 * Get sorted items by order
 */
export function sortByOrder<T extends Note | Folder>(items: T[]): T[] {
  return [...items].sort((a, b) => a.order - b.order);
}

/**
 * Validate drop operation
 */
export function isValidDrop(
  dragItem: DragItem,
  dropZone: DropZone,
  folders: Folder[]
): boolean {
  // Can't drop folder into itself
  if (dragItem.type === "folder" && dragItem.id === dropZone.folderId) {
    return false;
  }

  // Can't drop folder into its own children (prevent infinite nesting)
  if (dragItem.type === "folder" && dropZone.type === "folder") {
    const dragFolder = folders.find(f => f.id === dragItem.id);
    const dropFolder = folders.find(f => f.id === dropZone.folderId);

    if (dragFolder && dropFolder) {
      // Walk up from the target; a missing parent ends the chain and `seen`
      // guards cycles.
      const seen = new Set<string>();
      let current: Folder | undefined = dropFolder;

      while (current?.parentId && !seen.has(current.id)) {
        if (current.parentId === dragFolder.id) {
          return false;
        }
        seen.add(current.id);
        current = folders.find(f => f.id === current!.parentId);
      }
    }
  }

  return true;
}

/** Folders can be dropped beside (top or bottom quarter) or into (middle). */
export function getFolderDropIntent(
  clientY: number,
  elementRect: DOMRect
): "before" | "inside" | "after" {
  const edge = elementRect.height / 4;

  if (clientY < elementRect.top + edge) return "before";
  if (clientY > elementRect.bottom - edge) return "after";
  return "inside";
}

/**
 * Get drop indicator position
 */
export function getDropIndicatorPosition(
  clientY: number,
  elementRect: DOMRect
): "before" | "after" {
  const midpoint = elementRect.top + elementRect.height / 2;
  return clientY < midpoint ? "before" : "after";
}
