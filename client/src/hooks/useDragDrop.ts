import { useCallback } from "react";
import { toast } from "sonner";
import { Note, Folder, saveNote, saveFolder } from "@/lib/storage";
import {
  reorderItems,
  calculateNewOrder,
  moveNoteToFolder,
  sortByOrder,
} from "@/lib/dragDropUtils";
import { uniqueTitle } from "@/lib/noteTags";

export interface UseDragDropProps {
  notes: Note[];
  folders: Folder[];
  encryptionKey: CryptoKey | null;
  onNotesChange: (notes: Note[]) => void;
  onFoldersChange: (folders: Folder[]) => void;
  /** A search or tag filter is hiding some of this folder's real notes. */
  listNarrowed?: boolean;
}

// A failed write must be reported; nothing on screen changes until it lands.
function reportFailedMove(error: unknown) {
  console.error("Failed to save a drag and drop move:", error);
  toast.error("Could not save that move. Try again.");
}

export function useDragDrop({
  notes,
  folders,
  encryptionKey,
  onNotesChange,
  onFoldersChange,
  listNarrowed = false,
}: UseDragDropProps) {
  /**
   * Reorder notes within the same folder
   */
  const reorderNotesInFolder = useCallback(
    async (folderId: string, sourceIndex: number, targetIndex: number) => {
      // `notes` is the search- or tag-narrowed list here too, so the folder's
      // other, hidden notes would be renumbered right out from under them —
      // say so rather than silently scrambling an order nobody here can see.
      if (listNarrowed) {
        toast.error(
          "Clear the search or tag filter first — reordering while it's narrowed could scramble notes you can't currently see."
        );
        return;
      }

      const folderNotes = notes
        .filter(n => n.folderId === folderId)
        .sort((a, b) => a.order - b.order);

      const reordered = reorderItems(folderNotes, sourceIndex, targetIndex);

      // Number by position in the new list; averaging neighbours misorders.
      // Only changed notes are written.
      const updatedNotes = reordered
        .map((note, index) => ({ note, index }))
        .filter(({ note, index }) => note.order !== index)
        .map(({ note, index }) => ({
          ...note,
          order: index,
          updatedAt: Date.now(),
        }));

      // Save to database
      try {
        for (const note of updatedNotes) {
          if (encryptionKey) {
            await saveNote(note, encryptionKey);
          } else {
            await saveNote(note);
          }
        }
      } catch (error) {
        reportFailedMove(error);
        return;
      }

      // Update state
      const allUpdatedNotes = notes.map(
        n => updatedNotes.find(u => u.id === n.id) || n
      );
      onNotesChange(allUpdatedNotes);
    },
    [notes, encryptionKey, onNotesChange, listNarrowed]
  );

  /**
   * Move note to different folder
   */
  const moveNoteToNewFolder = useCallback(
    async (noteId: string, targetFolderId: string, targetIndex: number) => {
      const note = notes.find(n => n.id === noteId);
      if (!note) return;

      const targetFolderNotes = notes
        .filter(n => n.folderId === targetFolderId)
        .sort((a, b) => a.order - b.order);

      const updatedNote = moveNoteToFolder(
        note,
        targetFolderId,
        targetIndex,
        targetFolderNotes
      );

      // Save to database
      try {
        if (encryptionKey) {
          await saveNote(updatedNote, encryptionKey);
        } else {
          await saveNote(updatedNote);
        }
      } catch (error) {
        reportFailedMove(error);
        return;
      }

      // Update state
      const updatedNotes = notes.map(n => (n.id === noteId ? updatedNote : n));
      onNotesChange(updatedNotes);
    },
    [notes, encryptionKey, onNotesChange]
  );

  /**
   * Move a folder to a parent and position (`null` is root); reorder is the
   * same operation. The caller checks isValidDrop.
   */
  const moveFolder = useCallback(
    async (
      folderId: string,
      newParentId: string | null,
      targetIndex: number
    ) => {
      const folder = folders.find(f => f.id === folderId);
      if (!folder) return;

      // Exclude the moved folder, or indices shift by one.
      const siblings = sortByOrder(
        folders.filter(f => f.parentId === newParentId && f.id !== folderId)
      );

      // A folder moved under a new parent keeps its name apart from the
      // folders already there; a reorder within its own parent changes nothing.
      const name =
        newParentId === folder.parentId
          ? folder.name
          : uniqueTitle(
              folder.name,
              siblings.map(f => f.name)
            );

      const updated = {
        ...folder,
        name,
        parentId: newParentId,
        order: calculateNewOrder(siblings, targetIndex),
        updatedAt: Date.now(),
      };

      try {
        await saveFolder(updated);
      } catch (error) {
        reportFailedMove(error);
        return;
      }
      onFoldersChange(folders.map(f => (f.id === folderId ? updated : f)));
    },
    [folders, onFoldersChange]
  );

  return {
    reorderNotesInFolder,
    moveNoteToNewFolder,
    moveFolder,
  };
}
