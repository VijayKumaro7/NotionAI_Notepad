import React, { useState, useCallback, useEffect, useMemo } from "react";
import { Folder, Note } from "@/lib/storage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FolderPlus,
  FileText,
  ChevronDown,
  ChevronRight,
  Trash2,
  Edit2,
  Plus,
  GripVertical,
  Archive,
  Tag,
  X,
} from "lucide-react";
import { useDragDrop } from "@/hooks/useDragDrop";
import {
  sortByOrder,
  getFolderDropIntent,
  isValidDrop,
} from "@/lib/dragDropUtils";
import { childFolders, rootFolders as topLevelFolders } from "@/lib/folderTree";
import { readExpandedFolders, writeExpandedFolders } from "@/lib/sidebarState";
import { noteTitle } from "@/lib/noteTitle";

interface SidebarProps {
  folders: Folder[];
  notes: Note[];
  currentNote: Note | null;
  encryptionKey: CryptoKey | null;
  availableTags?: string[];
  activeTagFilter?: string | null;
  /**
   * A search has replaced `notes` with its results, rather than this
   * folder genuinely holding nothing — "No notes" at zero results reads as
   * every folder in the workspace being empty, which a search returning
   * nothing is not.
   */
  searchActive?: boolean;
  onSelectNote: (note: Note) => void;
  onCreateNote: (folderId: string) => void;
  onCreateFolder: (name: string, parentId: string | null) => void;
  onDeleteNote: (noteId: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onUpdateFolder: (folderId: string, name: string) => void;
  onNotesChange: (notes: Note[]) => void;
  onFoldersChange: (folders: Folder[]) => void;
  onFilterByTag?: (tag: string | null) => void;
  onShowRecentlyDeleted?: () => void;
}

// A row whose title (or any control inside it) has keyboard focus shows it on
// the whole row: the title alone is a narrow target, and the row is what the
// eye reads as the selected thing.
const ROW_FOCUS_RING =
  " has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ring";

export function Sidebar({
  folders,
  notes,
  currentNote,
  encryptionKey,
  availableTags = [],
  activeTagFilter,
  searchActive = false,
  onSelectNote,
  onCreateNote,
  onCreateFolder,
  onDeleteNote,
  onDeleteFolder,
  onUpdateFolder,
  onNotesChange,
  onFoldersChange,
  onFilterByTag,
  onShowRecentlyDeleted,
}: SidebarProps) {
  const [showTags, setShowTags] = useState(false);

  // Read once, lazily, so the sidebar's first paint already has the folders
  // this browser left open rather than opening them a frame later.
  const [remembered] = useState(readExpandedFolders);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    () => new Set(remembered ?? [])
  );

  // Whether the "nothing remembered, so open them" default has had its turn.
  // It cannot run at mount: `folders` arrives from IndexedDB a moment later,
  // and there is nothing to open yet.
  const [defaultsApplied, setDefaultsApplied] = useState(remembered !== null);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderName, setEditingFolderName] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  // Which folder is having a subfolder added under it, and its name so far.
  const [subFolderParentId, setSubFolderParentId] = useState<string | null>(
    null
  );
  const [subFolderName, setSubFolderName] = useState("");
  // Two reasons a row shows its action buttons, kept apart: the pointer is on
  // it, or keyboard focus is inside it. They shared one id, so the focus
  // leaving (a button that unmounts, the editor taking focus after "New note
  // in this folder") cleared it while the pointer was still on the row, and
  // mouseenter does not fire again for a pointer that has not left: the
  // buttons stayed hidden until the mouse went out and back in.
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);
  const isRevealed = (id: string) =>
    hoveredItemId === id || focusedItemId === id;

  // Row actions (rename, delete) only render for the hovered row, so a keyboard
  // user has to be able to summon them too: focusing anything inside the row
  // counts, and leaving it for somewhere outside the row stops counting.
  const revealOnFocus = (id: string) => ({
    onFocus: () => setFocusedItemId(id),
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setFocusedItemId(null);
      }
    },
  });

  const activateOnKey =
    (activate: () => void) => (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate();
      }
    };
  const [draggedItem, setDraggedItem] = useState<{
    id: string;
    type: "note" | "folder";
  } | null>(null);
  const [dropIndicator, setDropIndicator] = useState<{
    folderId: string;
    // "inside" only ever comes from a folder dragged onto a folder; notes
    // cannot contain anything, so their rows stay two-way.
    position: "before" | "inside" | "after";
    index: number;
  } | null>(null);

  const { reorderNotesInFolder, moveNoteToNewFolder, moveFolder } = useDragDrop(
    {
      notes,
      folders,
      encryptionKey,
      onNotesChange,
      onFoldersChange,
    }
  );

  /**
   * A browser that has never used the sidebar sees its folders open.
   *
   * Everything shut is the wrong default: the sidebar's job is to show what
   * you have written, and a workspace full of notes rendered as a list of
   * closed folders reads as an empty one. Root folders only, and only when
   * nothing was remembered — reopening what someone deliberately closed would
   * be overriding them, which is why `[]` and "never said" are different
   * answers.
   */
  useEffect(() => {
    if (defaultsApplied || folders.length === 0) return;

    setExpandedFolders(
      new Set(folders.filter(f => f.parentId === null).map(f => f.id))
    );
    setDefaultsApplied(true);
  }, [defaultsApplied, folders]);

  /**
   * Open the folder holding the note being looked at.
   *
   * Notes arrive in the editor by routes the sidebar knows nothing about — a
   * new note, a template, a search result, a version restored, a sync
   * replacing what was open — and every one of them used to leave the note
   * selected and highlighted inside a folder that was still shut. Creating a
   * note and not being able to find it is the worst of those.
   *
   * Keyed on the note rather than on the expansion, so collapsing the folder
   * of the open note stays collapsed: this runs when the note changes, not
   * when the person does something.
   */
  useEffect(() => {
    const folderId = currentNote?.folderId;
    if (!folderId) return;

    setExpandedFolders(prev =>
      prev.has(folderId) ? prev : new Set(prev).add(folderId)
    );
  }, [currentNote?.id, currentNote?.folderId]);

  /**
   * Remember it, pruned to folders that still exist.
   *
   * Held back until the defaults have run, or the empty set this starts with
   * would be written as "they closed everything" before the folders had even
   * loaded — turning a first visit into a permanently shut sidebar.
   */
  useEffect(() => {
    if (!defaultsApplied || folders.length === 0) return;

    const live = new Set(folders.map(f => f.id));
    writeExpandedFolders([...expandedFolders].filter(id => live.has(id)));
  }, [defaultsApplied, expandedFolders, folders]);

  const toggleFolder = useCallback((folderId: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  }, []);

  const handleCreateFolder = useCallback(() => {
    if (newFolderName.trim()) {
      onCreateFolder(newFolderName, null);
      setNewFolderName("");
      setShowNewFolderInput(false);
    }
  }, [newFolderName, onCreateFolder]);

  /**
   * Create a folder inside another, and open the parent so it can be seen.
   *
   * Without the expand the new folder lands inside a closed row: the same
   * "created it and cannot find it" the note path had.
   */
  const handleCreateSubFolder = useCallback(
    (parentId: string) => {
      if (!subFolderName.trim()) return;

      onCreateFolder(subFolderName, parentId);
      setExpandedFolders(prev => new Set(prev).add(parentId));
      setSubFolderName("");
      setSubFolderParentId(null);
    },
    [subFolderName, onCreateFolder]
  );

  const handleUpdateFolder = useCallback(
    (folderId: string) => {
      if (editingFolderName.trim()) {
        onUpdateFolder(folderId, editingFolderName);
        setEditingFolderId(null);
        setEditingFolderName("");
      }
    },
    [editingFolderName, onUpdateFolder]
  );

  const getFolderNotes = useCallback(
    (folderId: string) => {
      return notes.filter(note => note.folderId === folderId);
    },
    [notes]
  );

  const sortedFolderNotes = useCallback(
    (folderId: string) => {
      return sortByOrder(getFolderNotes(folderId));
    },
    [getFolderNotes]
  );

  // Orphans included: a folder whose parent was deleted has to be drawn
  // somewhere, or it and its notes are simply gone from view. See folderTree.
  const rootFolders = useMemo(() => topLevelFolders(folders), [folders]);

  // Drag handlers for notes
  const handleNoteDragStart = useCallback(
    (e: React.DragEvent, noteId: string) => {
      setDraggedItem({ id: noteId, type: "note" });
      e.dataTransfer.effectAllowed = "move";
      // Firefox refuses to start the drag at all unless `setData` is called
      // during `dragstart` — Chrome tracks the dragged item from in-page
      // state and never needed this, which is why it went unnoticed here.
      // The value itself is never read back; every drop handler below goes
      // through `draggedItem` state instead.
      e.dataTransfer.setData("text/plain", noteId);
    },
    []
  );

  const handleNoteDragEnd = useCallback(() => {
    setDraggedItem(null);
    setDropIndicator(null);
  }, []);

  const handleNoteDragOver = useCallback(
    (e: React.DragEvent, folderId: string, noteIndex: number) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";

      if (draggedItem?.type === "note") {
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const midpoint = rect.top + rect.height / 2;
        const position = e.clientY < midpoint ? "before" : "after";

        setDropIndicator({
          folderId,
          position,
          index: noteIndex,
        });
      }
    },
    [draggedItem]
  );

  const handleNoteDrop = useCallback(
    async (e: React.DragEvent, targetFolderId: string, targetIndex: number) => {
      e.preventDefault();

      if (!draggedItem || draggedItem.type !== "note") return;

      const draggedNote = notes.find(n => n.id === draggedItem.id);
      if (!draggedNote) return;

      const targetNotes = sortedFolderNotes(targetFolderId);
      const adjustedIndex =
        dropIndicator?.position === "after" ? targetIndex + 1 : targetIndex;

      if (draggedNote.folderId === targetFolderId) {
        // Reorder within same folder
        const currentIndex = targetNotes.findIndex(
          n => n.id === draggedItem.id
        );
        // `adjustedIndex` counts the dragged note, which the reorder takes out
        // before it puts it back: a note dragged down has to land one place
        // earlier in that shorter list, or it ends up past the line shown.
        const insertAt =
          currentIndex < adjustedIndex ? adjustedIndex - 1 : adjustedIndex;
        if (currentIndex !== insertAt) {
          await reorderNotesInFolder(targetFolderId, currentIndex, insertAt);
        }
      } else {
        // Move to different folder
        await moveNoteToNewFolder(
          draggedItem.id,
          targetFolderId,
          adjustedIndex
        );
      }

      setDraggedItem(null);
      setDropIndicator(null);
    },
    [
      draggedItem,
      notes,
      sortedFolderNotes,
      dropIndicator,
      reorderNotesInFolder,
      moveNoteToNewFolder,
    ]
  );

  // Drag handlers for folders
  const handleFolderDragStart = useCallback(
    (e: React.DragEvent, folderId: string) => {
      setDraggedItem({ id: folderId, type: "folder" });
      e.dataTransfer.effectAllowed = "move";
      // Same Firefox requirement as handleNoteDragStart above.
      e.dataTransfer.setData("text/plain", folderId);
    },
    []
  );

  const handleFolderDragEnd = useCallback(() => {
    setDraggedItem(null);
    setDropIndicator(null);
  }, []);

  const handleFolderDragOver = useCallback(
    (e: React.DragEvent, folderId: string, folderIndex: number) => {
      e.preventDefault();

      // A note dropped anywhere on a folder row files it there, appended to
      // the end. Folders get quarter bands because they have an interior to
      // divide into "beside" and "inside"; a note does not, so the whole row
      // means the one thing dropping a note on a folder can mean.
      if (draggedItem?.type === "note") {
        const draggedNote = notes.find(n => n.id === draggedItem.id);

        if (!draggedNote || draggedNote.folderId === folderId) {
          setDropIndicator(null);
          e.dataTransfer.dropEffect = "none";
          return;
        }

        e.dataTransfer.dropEffect = "move";
        setDropIndicator({ folderId, position: "inside", index: folderIndex });
        return;
      }

      if (draggedItem?.type !== "folder") return;

      // Nothing to do to itself.
      if (draggedItem.id === folderId) {
        setDropIndicator(null);
        e.dataTransfer.dropEffect = "none";
        return;
      }

      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const position = getFolderDropIntent(e.clientY, rect);

      // Where the folder would end up: inside this row, or beside it, which
      // is inside whatever this row is inside.
      const target = folders.find(f => f.id === folderId);
      const newParentId =
        position === "inside" ? folderId : (target?.parentId ?? null);

      // Asked before the target is drawn rather than after it is dropped: a
      // highlight on a row that will refuse the drop is a promise the sidebar
      // cannot keep. isValidDrop is what stops a folder being moved into
      // itself or into something already inside it — the move that detaches
      // a subtree from the tree entirely.
      const allowed =
        newParentId === null ||
        isValidDrop(
          { id: draggedItem.id, type: "folder" },
          { type: "folder", folderId: newParentId },
          folders
        );

      if (!allowed) {
        setDropIndicator(null);
        e.dataTransfer.dropEffect = "none";
        return;
      }

      e.dataTransfer.dropEffect = "move";
      setDropIndicator({ folderId, position, index: folderIndex });
    },
    [draggedItem, folders, notes]
  );

  const handleFolderDrop = useCallback(
    async (e: React.DragEvent, targetFolderId: string) => {
      e.preventDefault();

      const indicator = dropIndicator;
      setDraggedItem(null);
      setDropIndicator(null);

      if (!draggedItem) return;

      if (draggedItem.type === "note") {
        if (!indicator || indicator.folderId !== targetFolderId) return;

        const draggedNote = notes.find(n => n.id === draggedItem.id);
        if (!draggedNote || draggedNote.folderId === targetFolderId) return;

        // Appended, not inserted at a position: the header is not a note row,
        // so there is no "before this one" for the drop to mean.
        const targetNotes = sortedFolderNotes(targetFolderId);
        await moveNoteToNewFolder(
          draggedItem.id,
          targetFolderId,
          targetNotes.length
        );

        // Opened so the note that just moved is somewhere it can be seen,
        // the same courtesy a folder dropped "inside" another gets.
        setExpandedFolders(prev => new Set(prev).add(targetFolderId));
        return;
      }

      if (draggedItem.type !== "folder") return;
      if (!indicator || indicator.folderId !== targetFolderId) return;
      if (draggedItem.id === targetFolderId) return;

      const target = folders.find(f => f.id === targetFolderId);
      if (!target) return;

      if (indicator.position === "inside") {
        // Onto the end of what is already in there, and opened so the folder
        // that just moved is where the person can see it went.
        const inside = childFolders(folders, targetFolderId).filter(
          f => f.id !== draggedItem.id
        );

        await moveFolder(draggedItem.id, targetFolderId, inside.length);
        setExpandedFolders(prev => new Set(prev).add(targetFolderId));
        return;
      }

      // Beside the target, which means inside whatever the target is inside.
      // This used to be computed against the root list whatever was dragged,
      // which was harmless only while no folder ever had a parent.
      const siblings = childFolders(folders, target.parentId).filter(
        f => f.id !== draggedItem.id
      );
      const position = siblings.findIndex(f => f.id === targetFolderId);
      if (position === -1) return;

      await moveFolder(
        draggedItem.id,
        target.parentId,
        indicator.position === "after" ? position + 1 : position
      );
    },
    [
      draggedItem,
      folders,
      dropIndicator,
      moveFolder,
      notes,
      sortedFolderNotes,
      moveNoteToNewFolder,
    ]
  );

  /**
   * One folder, its notes, and the folders inside it.
   *
   * No depth parameter: the expanded block a child renders into is already
   * indented, so each level nests by being inside the last. An explicit
   * per-level margin on top of that both double-indents and widens the row,
   * which in a 16rem column pushes the ancestors' chevrons off the left edge.
   * The expansion set is keyed by folder id at any level, so nesting needed
   * nothing from it either.
   */
  const renderFolder = (folder: Folder, folderIndex: number) => {
    const isExpanded = expandedFolders.has(folder.id);
    const subFolders = childFolders(folders, folder.id);
    const isAddingSubFolder = subFolderParentId === folder.id;
    const folderNotes = sortedFolderNotes(folder.id);
    const isEditing = editingFolderId === folder.id;
    const isHovered = isRevealed(folder.id);
    const isDragging = draggedItem?.id === folder.id;
    const isDropTarget = dropIndicator?.folderId === folder.id;

    return (
      <div key={folder.id} className="mb-1">
        {/* Drop indicator - before */}
        {isDropTarget && dropIndicator.position === "before" && (
          <div className="h-0.5 bg-accent/50 rounded-full mb-1" />
        )}

        <div
          className={`flex items-center gap-1 group rounded-md transition-colors duration-200${ROW_FOCUS_RING} ${
            isDragging ? "opacity-50" : ""
          } ${
            // Dropping into this folder — a folder nesting inside it, or a
            // note being filed there. A ring on the row it would land in,
            // because a line between rows cannot say "inside" either way.
            isDropTarget && dropIndicator.position === "inside"
              ? "ring-2 ring-accent/60 bg-accent/10"
              : ""
          }`}
          draggable
          onDragStart={e => handleFolderDragStart(e, folder.id)}
          onDragEnd={handleFolderDragEnd}
          onDragOver={e => handleFolderDragOver(e, folder.id, folderIndex)}
          onDrop={e => handleFolderDrop(e, folder.id)}
          onMouseEnter={() => setHoveredItemId(folder.id)}
          onMouseLeave={() => setHoveredItemId(null)}
          {...revealOnFocus(folder.id)}
        >
          <Button
            size="sm"
            variant="ghost"
            onClick={() => toggleFolder(folder.id)}
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? "Collapse" : "Expand"} ${folder.name}`}
            className="h-6 w-6 p-0 hover:bg-muted/50"
          >
            {isExpanded ? (
              <ChevronDown className="w-4 h-4 text-muted-foreground" />
            ) : (
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
            )}
          </Button>

          {isHovered && (
            <div className="h-4 w-4 text-muted-foreground/50 cursor-grab active:cursor-grabbing">
              <GripVertical className="w-4 h-4" />
            </div>
          )}

          {isEditing ? (
            <Input
              value={editingFolderName}
              onChange={e => setEditingFolderName(e.target.value)}
              onBlur={() => {
                if (editingFolderName.trim()) handleUpdateFolder(folder.id);
                else setEditingFolderId(null);
              }}
              onKeyDown={e => {
                if (e.key === "Enter") handleUpdateFolder(folder.id);
                if (e.key === "Escape") setEditingFolderId(null);
              }}
              aria-label={`Folder name for ${folder.name}`}
              autoFocus
              variant="notion"
              className="h-6 text-sm flex-1"
            />
          ) : (
            <>
              <div
                onClick={() => toggleFolder(folder.id)}
                className="flex items-center gap-2 flex-1 px-2 py-1 rounded-md hover:bg-muted/50 cursor-pointer transition-colors duration-200"
              >
                <FolderPlus className="w-4 h-4 text-accent flex-shrink-0" />
                <span
                  className="text-sm font-medium flex-1 min-w-0 truncate"
                  title={folder.name}
                >
                  {folder.name}
                </span>
              </div>
              {isHovered && (
                <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditingFolderId(folder.id);
                      setEditingFolderName(folder.name);
                    }}
                    aria-label={`Rename folder ${folder.name}`}
                    className="h-6 w-6 p-0 hover:bg-muted/50"
                  >
                    <Edit2 className="w-3 h-3 text-muted-foreground" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onDeleteFolder(folder.id)}
                    aria-label={`Delete folder ${folder.name}`}
                    className="h-6 w-6 p-0 hover:bg-destructive/10"
                  >
                    <Trash2 className="w-3 h-3 text-destructive" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSubFolderParentId(folder.id);
                      setSubFolderName("");
                      // The name box lives inside the expanded block, so on a
                      // collapsed folder this button would otherwise look
                      // like it did nothing at all.
                      setExpandedFolders(prev => new Set(prev).add(folder.id));
                    }}
                    aria-label={`New folder inside ${folder.name}`}
                    title="New folder inside"
                    className="h-6 w-6 p-0 hover:bg-muted/50"
                  >
                    <FolderPlus className="w-3 h-3 text-muted-foreground" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onCreateNote(folder.id)}
                    aria-label={`New note in ${folder.name}`}
                    title="New note"
                    className="h-6 w-6 p-0 hover:bg-muted/50"
                  >
                    <Plus className="w-3 h-3 text-muted-foreground" />
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Drop indicator - after */}
        {isDropTarget && dropIndicator.position === "after" && (
          <div className="h-0.5 bg-accent/50 rounded-full mt-1 mb-1" />
        )}

        {isExpanded && (
          <div className="ml-4 mt-1 space-y-0.5 border-l border-border/50 pl-2">
            {/* Naming a new subfolder, inline under its parent. */}
            {isAddingSubFolder && (
              <div className="flex gap-1 py-1">
                <Input
                  value={subFolderName}
                  onChange={e => setSubFolderName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter") handleCreateSubFolder(folder.id);
                    if (e.key === "Escape") setSubFolderParentId(null);
                  }}
                  onBlur={() => handleCreateSubFolder(folder.id)}
                  placeholder="Folder name…"
                  autoFocus
                  variant="notion"
                  className="h-6 text-sm flex-1"
                />
              </div>
            )}

            {/* Folders inside this one, before its notes: the tree first,
                then the leaves, which is the order every file browser uses
                and the order that keeps a long note list from burying a
                subfolder. */}
            {subFolders.map((child, childIndex) =>
              renderFolder(child, childIndex)
            )}

            {folderNotes.length > 0
              ? folderNotes.map((note, noteIndex) => {
                  const isDraggingNote = draggedItem?.id === note.id;
                  const isDropTargetNote =
                    dropIndicator?.folderId === folder.id;

                  return (
                    <div key={note.id}>
                      {isDropTargetNote &&
                        dropIndicator.index === noteIndex &&
                        dropIndicator.position === "before" && (
                          <div className="h-0.5 bg-accent/50 rounded-full mb-0.5" />
                        )}

                      <div
                        onClick={() => onSelectNote(note)}
                        onMouseEnter={() => setHoveredItemId(note.id)}
                        onMouseLeave={() => setHoveredItemId(null)}
                        {...revealOnFocus(note.id)}
                        draggable
                        onDragStart={e => handleNoteDragStart(e, note.id)}
                        onDragEnd={handleNoteDragEnd}
                        onDragOver={e =>
                          handleNoteDragOver(e, folder.id, noteIndex)
                        }
                        onDrop={e => handleNoteDrop(e, folder.id, noteIndex)}
                        className={`flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors duration-200 group${ROW_FOCUS_RING} ${
                          currentNote?.id === note.id
                            ? "bg-primary/10 text-primary"
                            : "hover:bg-muted/50 text-foreground"
                        } ${isDraggingNote ? "opacity-50" : ""}`}
                      >
                        {isRevealed(note.id) && (
                          <div className="h-3 w-3 text-muted-foreground/50 cursor-grab active:cursor-grabbing">
                            <GripVertical className="w-3 h-3" />
                          </div>
                        )}
                        <FileText
                          className={`w-4 h-4 flex-shrink-0 ${isRevealed(note.id) ? "hidden" : ""}`}
                        />
                        <span
                          role="button"
                          tabIndex={0}
                          onKeyDown={activateOnKey(() => onSelectNote(note))}
                          className="text-sm truncate flex-1 min-w-0 font-medium focus-visible:outline-none"
                          title={noteTitle(note.title)}
                        >
                          {noteTitle(note.title)}
                        </span>
                        {isRevealed(note.id) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={e => {
                              e.stopPropagation();
                              onDeleteNote(note.id);
                            }}
                            aria-label={`Delete ${noteTitle(note.title)}`}
                            className="h-5 w-5 p-0 hover:bg-destructive/10"
                          >
                            <Trash2 className="w-3 h-3 text-destructive" />
                          </Button>
                        )}
                      </div>

                      {isDropTargetNote &&
                        dropIndicator.index === noteIndex &&
                        dropIndicator.position === "after" && (
                          <div className="h-0.5 bg-accent/50 rounded-full mt-0.5" />
                        )}
                    </div>
                  );
                })
              : subFolders.length === 0 && (
                  <div className="text-xs text-muted-foreground px-2 py-2 italic">
                    {searchActive ? "No matches" : "No notes"}
                  </div>
                )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="w-64 h-full bg-sidebar border-r border-sidebar-border overflow-y-auto overscroll-contain flex flex-col">
      {/* Header */}
      <div className="p-4 border-b border-sidebar-border sticky top-0 bg-sidebar/95 backdrop-blur-sm">
        <div className="flex items-center gap-2 mb-3">
          <span className="text-lg font-bold text-foreground">Workspace</span>
        </div>
        <button
          onClick={() => setShowNewFolderInput(true)}
          className="w-full btn-notion text-sm btn-notion-sm"
        >
          <FolderPlus className="w-4 h-4 mr-2" />
          New Folder
        </button>
      </div>

      {/* New Folder Input */}
      {showNewFolderInput && (
        <div className="p-3 border-b border-sidebar-border space-y-2 bg-card/50">
          <Input
            placeholder="Folder name…"
            value={newFolderName}
            onChange={e => setNewFolderName(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter") handleCreateFolder();
              if (e.key === "Escape") setShowNewFolderInput(false);
            }}
            autoFocus
            variant="notion"
            className="text-sm"
          />
          <div className="flex gap-2">
            <button
              onClick={handleCreateFolder}
              className="flex-1 btn-notion text-xs btn-notion-sm"
            >
              Create
            </button>
            <button
              onClick={() => {
                setShowNewFolderInput(false);
                setNewFolderName("");
              }}
              className="btn-notion-secondary text-xs btn-notion-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Folders List or Tag-Filtered Notes */}
      <div className="flex-1 p-3 space-y-1 overflow-y-auto overscroll-contain">
        {activeTagFilter ? (
          <div>
            <div className="flex items-center justify-between mb-2 px-1">
              <span className="text-xs text-muted-foreground font-medium">
                #{activeTagFilter}
              </span>
              <button
                onClick={() => onFilterByTag?.(null)}
                className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors"
              >
                <X className="w-3 h-3" />
                Clear
              </button>
            </div>
            {notes.length > 0 ? (
              notes.map(note => (
                <div
                  key={note.id}
                  onClick={() => onSelectNote(note)}
                  onMouseEnter={() => setHoveredItemId(note.id)}
                  onMouseLeave={() => setHoveredItemId(null)}
                  {...revealOnFocus(note.id)}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors duration-200 group${ROW_FOCUS_RING} ${
                    currentNote?.id === note.id
                      ? "bg-primary/10 text-primary"
                      : "hover:bg-muted/50 text-foreground"
                  }`}
                >
                  <FileText className="w-4 h-4 flex-shrink-0" />
                  <div
                    role="button"
                    tabIndex={0}
                    onKeyDown={activateOnKey(() => onSelectNote(note))}
                    className="flex-1 min-w-0 focus-visible:outline-none"
                  >
                    <p
                      className="text-sm truncate font-medium"
                      title={noteTitle(note.title)}
                    >
                      {noteTitle(note.title)}
                    </p>
                    {note.tags.length > 0 && (
                      <p className="text-xs text-muted-foreground truncate">
                        {note.tags.map(t => `#${t}`).join(" ")}
                      </p>
                    )}
                  </div>
                  {isRevealed(note.id) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={e => {
                        e.stopPropagation();
                        onDeleteNote(note.id);
                      }}
                      aria-label={`Delete ${noteTitle(note.title)}`}
                      className="h-5 w-5 p-0 hover:bg-destructive/10"
                    >
                      <Trash2 className="w-3 h-3 text-destructive" />
                    </Button>
                  )}
                </div>
              ))
            ) : (
              <div className="text-xs text-muted-foreground px-2 py-4 text-center italic">
                No notes with this tag
              </div>
            )}
          </div>
        ) : rootFolders.length > 0 ? (
          rootFolders.map((folder, index) => renderFolder(folder, index))
        ) : (
          <div className="text-sm text-muted-foreground text-center py-8 px-4">
            <p className="font-medium mb-2">No folders yet</p>
            <p className="text-xs">Create one to get started!</p>
          </div>
        )}
      </div>

      {/* Tags Section */}
      {availableTags.length > 0 && (
        <div className="border-t border-sidebar-border p-3">
          <button
            onClick={() => setShowTags(prev => !prev)}
            className="w-full flex items-center gap-2 px-1 py-1 rounded-md text-sm text-muted-foreground hover:text-foreground transition-colors duration-200 mb-1"
          >
            <Tag className="w-4 h-4" />
            <span className="flex-1 text-left font-medium">Tags</span>
            {activeTagFilter && (
              <span className="text-xs bg-accent/20 text-accent px-1.5 py-0.5 rounded-full">
                {activeTagFilter}
              </span>
            )}
            {showTags ? (
              <ChevronDown className="w-3 h-3" />
            ) : (
              <ChevronRight className="w-3 h-3" />
            )}
          </button>

          {showTags && (
            <div className="flex flex-wrap gap-1.5 mt-1">
              {activeTagFilter && (
                <button
                  onClick={() => onFilterByTag?.(null)}
                  className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-accent/20 text-accent border border-accent/30 hover:bg-accent/30 transition-colors"
                >
                  <X className="w-2.5 h-2.5" />
                  Clear
                </button>
              )}
              {availableTags.map(tag => (
                <button
                  key={tag}
                  onClick={() =>
                    onFilterByTag?.(activeTagFilter === tag ? null : tag)
                  }
                  className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                    activeTagFilter === tag
                      ? "bg-accent text-accent-foreground border-accent"
                      : "bg-muted/50 text-muted-foreground border-border hover:bg-muted hover:text-foreground"
                  }`}
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Recently Deleted Folder */}
      <div className="border-t border-sidebar-border p-3">
        <button
          onClick={onShowRecentlyDeleted}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors duration-200"
        >
          <Archive className="w-4 h-4" />
          <span>Recently Deleted</span>
        </button>
      </div>
    </div>
  );
}
