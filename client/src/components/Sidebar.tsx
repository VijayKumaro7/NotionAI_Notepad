import React, { useState, useCallback, useEffect, useMemo } from "react";
import { Folder, Note } from "@/lib/storage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FolderInput,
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
import {
  childFolders,
  descendantIds,
  folderChoices,
  rootFolders as topLevelFolders,
} from "@/lib/folderTree";
import { readExpandedFolders, writeExpandedFolders } from "@/lib/sidebarState";
import { noteTitle } from "@/lib/noteTitle";

// Values in a move list that mean a position, not a folder.
const UP = "__up";
const DOWN = "__down";

interface SidebarProps {
  folders: Folder[];
  notes: Note[];
  currentNote: Note | null;
  encryptionKey: CryptoKey | null;
  availableTags?: string[];
  /** Notes per tag, shown beside each one. */
  tagCounts?: Record<string, number>;
  activeTagFilter?: string | null;
  /** A search replaced `notes`, so an empty folder means "no matches". */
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
  /** Rename (or merge) a tag on every note; resolves whether it changed. */
  onRenameTag?: (from: string, to: string) => Promise<boolean> | void;
  onShowRecentlyDeleted?: () => void;
}

// Focus on any control shows it on the whole row.
const ROW_FOCUS_RING =
  " has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ring";

export function Sidebar({
  folders,
  notes,
  currentNote,
  encryptionKey,
  availableTags = [],
  tagCounts = {},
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
  onRenameTag,
  onShowRecentlyDeleted,
}: SidebarProps) {
  const [showTags, setShowTags] = useState(false);
  // The note whose "move to folder" list is open.
  const [movingNoteId, setMovingNoteId] = useState<string | null>(null);
  const [movingFolderId, setMovingFolderId] = useState<string | null>(null);
  const [renamingTag, setRenamingTag] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState("");

  // A rename belongs to the tag it was opened on.
  useEffect(() => {
    if (renamingTag !== activeTagFilter) setRenamingTag(null);
  }, [activeTagFilter, renamingTag]);

  const finishRename = async () => {
    const from = renamingTag;
    setRenamingTag(null);
    if (from && tagDraft.trim()) await onRenameTag?.(from, tagDraft);
  };

  // Read once, lazily, so the sidebar's first paint already has the folders
  // this browser left open rather than opening them a frame later.
  const [remembered] = useState(readExpandedFolders);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    () => new Set(remembered ?? [])
  );

  // Whether the default-open has run. `folders` loads after mount.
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
  // Hover and focus are tracked separately: sharing one id hid the buttons
  // under a still pointer.
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);
  const isRevealed = (id: string) =>
    hoveredItemId === id || focusedItemId === id;

  // A touch screen cannot hover, so its rows show their actions all the time.
  // A 2-in-1 device can gain or lose a pointer without a reload (docking,
  // undocking), so this tracks the query rather than reading it once.
  const [canHover, setCanHover] = useState(
    () =>
      typeof window.matchMedia !== "function" ||
      window.matchMedia("(hover: hover)").matches
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(hover: hover)");
    const sync = () => setCanHover(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  const showActions = (id: string) => !canHover || isRevealed(id);
  // Finger-sized targets where there is no pointer to aim with.
  const icon5 = canHover ? "h-5 w-5" : "h-8 w-8";
  const icon6 = canHover ? "h-6 w-6" : "h-8 w-8";
  const selectH = canHover ? "h-6" : "h-8";

  // Row actions must appear on keyboard focus too.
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
      listNarrowed: searchActive || !!activeTagFilter,
    }
  );

  /**
   * First visit: open root folders. A remembered `[]` means closed on
   * purpose.
   */
  useEffect(() => {
    if (defaultsApplied || folders.length === 0) return;

    setExpandedFolders(
      new Set(folders.filter(f => f.parentId === null).map(f => f.id))
    );
    setDefaultsApplied(true);
  }, [defaultsApplied, folders]);

  /**
   * Open the current note's folder. Keyed on the note, so collapsing it
   * stays collapsed.
   */
  useEffect(() => {
    const folderId = currentNote?.folderId;
    if (!folderId) return;

    setExpandedFolders(prev =>
      prev.has(folderId) ? prev : new Set(prev).add(folderId)
    );
  }, [currentNote?.id, currentNote?.folderId]);

  /** Wait for defaults, or the initial empty set is saved as "all closed". */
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

  /** Expand the parent so the new folder is visible. */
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

  // Closing the list removes the focused select; put keyboard focus back on
  // the row it came from instead of the top of the page.
  const refocus = (selector: string) =>
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(selector)?.focus()
    );

  // Alt+Up / Alt+Down on a row nudges it one place, the keyboard's way to
  // reorder; returns whether the key was one of those.
  const nudgeDirection = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!e.altKey || e.target !== e.currentTarget) return 0;
    if (e.key === "ArrowUp") return -1;
    if (e.key === "ArrowDown") return 1;
    return 0;
  };

  const isFirstNote = (note: Note) =>
    sortedFolderNotes(note.folderId)[0]?.id === note.id;
  const isLastNote = (note: Note) =>
    sortedFolderNotes(note.folderId).at(-1)?.id === note.id;
  const isFirstFolder = (folder: Folder) =>
    childFolders(folders, folder.parentId)[0]?.id === folder.id;
  const isLastFolder = (folder: Folder) =>
    childFolders(folders, folder.parentId).at(-1)?.id === folder.id;

  // One place up (-1) or down (1) among the note's neighbours, or among the
  // folder's siblings. Returns whether there was somewhere to go.
  const stepNote = async (note: Note, step: number) => {
    const siblings = sortedFolderNotes(note.folderId);
    const from = siblings.findIndex(n => n.id === note.id);
    const to = from + step;
    if (from === -1 || to < 0 || to >= siblings.length) return;
    await reorderNotesInFolder(note.folderId, from, to);
  };

  const stepFolder = async (folder: Folder, step: number) => {
    const siblings = childFolders(folders, folder.parentId);
    const from = siblings.findIndex(f => f.id === folder.id);
    const to = from + step;
    if (from === -1 || to < 0 || to >= siblings.length) return;
    await moveFolder(folder.id, folder.parentId, to);
  };

  const nudgeNote = async (e: React.KeyboardEvent<HTMLElement>, note: Note) => {
    const step = nudgeDirection(e);
    if (step === 0) return;
    e.preventDefault();
    await stepNote(note, step);
    refocus(`[data-note-row="${note.id}"]`);
  };

  const nudgeFolder = async (
    e: React.KeyboardEvent<HTMLElement>,
    folder: Folder
  ) => {
    const step = nudgeDirection(e);
    if (step === 0) return;
    e.preventDefault();
    await stepFolder(folder, step);
    refocus(`[data-folder-toggle="${folder.id}"]`);
  };

  // The way to file a note without dragging, for touch and keyboard.
  const renderMoveControl = (note: Note) => {
    const label = noteTitle(note.title);
    if (movingNoteId === note.id) {
      return (
        <select
          autoFocus
          value={note.folderId}
          aria-label={`Move ${label} to folder`}
          className={`${selectH} max-w-[8rem] rounded border border-border bg-background text-xs`}
          onClick={e => e.stopPropagation()}
          onBlur={() => setMovingNoteId(null)}
          onKeyDown={e => {
            if (e.key === "Escape") {
              setMovingNoteId(null);
              refocus(`[data-note-row="${note.id}"]`);
            }
          }}
          onChange={async e => {
            const target = e.target.value;
            setMovingNoteId(null);
            if (target === UP || target === DOWN) {
              await stepNote(note, target === UP ? -1 : 1);
              refocus(`[data-note-row="${note.id}"]`);
              return;
            }
            if (target === note.folderId) {
              refocus(`[data-note-row="${note.id}"]`);
              return;
            }
            await moveNoteToNewFolder(
              note.id,
              target,
              sortedFolderNotes(target).length
            );
            setExpandedFolders(prev => new Set(prev).add(target));
            refocus(`[data-note-row="${note.id}"]`);
          }}
        >
          <optgroup label="Order in this folder">
            <option value={UP} disabled={isFirstNote(note)}>
              Up one place
            </option>
            <option value={DOWN} disabled={isLastNote(note)}>
              Down one place
            </option>
          </optgroup>
          <optgroup label="Move to folder">
            {folderChoices(folders).map(choice => (
              <option key={choice.id} value={choice.id}>
                {"\u00a0\u00a0".repeat(choice.depth)}
                {choice.name}
              </option>
            ))}
          </optgroup>
        </select>
      );
    }
    return (
      <Button
        size="sm"
        variant="ghost"
        onClick={e => {
          e.stopPropagation();
          setMovingNoteId(note.id);
        }}
        aria-label={`Move ${label} to a folder`}
        className={`${icon5} p-0`}
      >
        <FolderInput className="w-3 h-3" />
      </Button>
    );
  };

  // The same for a folder: any place but itself and what is inside it.
  const renderFolderMoveControl = (folder: Folder) => {
    if (movingFolderId === folder.id) {
      const inside = new Set([folder.id, ...descendantIds(folders, folder.id)]);
      return (
        <select
          autoFocus
          value={folder.parentId ?? ""}
          aria-label={`Move folder ${folder.name} to`}
          className={`${selectH} max-w-[7rem] rounded border border-border bg-background text-xs`}
          onClick={e => e.stopPropagation()}
          onBlur={() => setMovingFolderId(null)}
          onKeyDown={e => {
            if (e.key === "Escape") {
              setMovingFolderId(null);
              refocus(`[data-folder-toggle="${folder.id}"]`);
            }
          }}
          onChange={async e => {
            if (e.target.value === UP || e.target.value === DOWN) {
              setMovingFolderId(null);
              await stepFolder(folder, e.target.value === UP ? -1 : 1);
              refocus(`[data-folder-toggle="${folder.id}"]`);
              return;
            }
            const target = e.target.value === "" ? null : e.target.value;
            setMovingFolderId(null);
            if (target === folder.parentId) {
              refocus(`[data-folder-toggle="${folder.id}"]`);
              return;
            }
            const siblings = childFolders(folders, target).filter(
              f => f.id !== folder.id
            );
            await moveFolder(folder.id, target, siblings.length);
            if (target) setExpandedFolders(prev => new Set(prev).add(target));
            refocus(`[data-folder-toggle="${folder.id}"]`);
          }}
        >
          <optgroup label="Order among its siblings">
            <option value={UP} disabled={isFirstFolder(folder)}>
              Up one place
            </option>
            <option value={DOWN} disabled={isLastFolder(folder)}>
              Down one place
            </option>
          </optgroup>
          <optgroup label="Move to">
            <option value="">Top level</option>
            {folderChoices(folders)
              .filter(choice => !inside.has(choice.id))
              .map(choice => (
                <option key={choice.id} value={choice.id}>
                  {"\u00a0\u00a0".repeat(choice.depth)}
                  {choice.name}
                </option>
              ))}
          </optgroup>
        </select>
      );
    }
    return (
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setMovingFolderId(folder.id)}
        aria-label={`Move folder ${folder.name}`}
        title="Move folder"
        className={`${icon6} p-0 hover:bg-muted/50`}
      >
        <FolderInput className="w-3 h-3 text-muted-foreground" />
      </Button>
    );
  };

  // Drag handlers for notes
  const handleNoteDragStart = useCallback(
    (e: React.DragEvent, noteId: string) => {
      setDraggedItem({ id: noteId, type: "note" });
      e.dataTransfer.effectAllowed = "move";
      // Firefox needs `setData` to start a drag; the value is never read.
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
        // `adjustedIndex` counts the dragged note, which the reorder removes
        // first.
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

      // A note dropped on a folder row is appended to it.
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

      // Checked before highlighting; isValidDrop stops a folder moving into
      // itself or its subtree.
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

      // Beside the target means inside the target's parent.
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
   * A folder, its notes and subfolders. Indentation comes from nesting; no
   * depth parameter.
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
            canHover ? "" : "flex-wrap"
          } ${isDragging ? "opacity-50" : ""} ${
            // A ring means "inside"; a line between rows cannot say that.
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
            data-folder-toggle={folder.id}
            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            onKeyDown={e => void nudgeFolder(e, folder)}
            aria-label={`${isExpanded ? "Collapse" : "Expand"} ${folder.name}`}
            className={`${icon6} p-0 hover:bg-muted/50`}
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
                className={`flex items-center gap-2 flex-1 px-2 py-1 rounded-md hover:bg-muted/50 cursor-pointer transition-colors duration-200 ${
                  canHover ? "min-w-0" : "min-w-[6rem]"
                }`}
              >
                <FolderPlus className="w-4 h-4 text-accent flex-shrink-0" />
                <span
                  className="text-sm font-medium flex-1 min-w-0 truncate"
                  title={folder.name}
                >
                  {folder.name}
                </span>
              </div>
              {(showActions(folder.id) || movingFolderId === folder.id) && (
                <div
                  className={`flex gap-0.5 shrink-0 transition-opacity duration-200 ${
                    movingFolderId === folder.id || !canHover
                      ? "opacity-100"
                      : "opacity-0 group-hover:opacity-100"
                  }`}
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditingFolderId(folder.id);
                      setEditingFolderName(folder.name);
                    }}
                    aria-label={`Rename folder ${folder.name}`}
                    className={`${icon6} p-0 hover:bg-muted/50`}
                  >
                    <Edit2 className="w-3 h-3 text-muted-foreground" />
                  </Button>
                  {renderFolderMoveControl(folder)}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onDeleteFolder(folder.id)}
                    aria-label={`Delete folder ${folder.name}`}
                    className={`${icon6} p-0 hover:bg-destructive/10`}
                  >
                    <Trash2 className="w-3 h-3 text-destructive" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSubFolderParentId(folder.id);
                      setSubFolderName("");
                      // The name box is in the expanded block, so expand first.
                      setExpandedFolders(prev => new Set(prev).add(folder.id));
                    }}
                    aria-label={`New folder inside ${folder.name}`}
                    title="New folder inside"
                    className={`${icon6} p-0 hover:bg-muted/50`}
                  >
                    <FolderPlus className="w-3 h-3 text-muted-foreground" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onCreateNote(folder.id)}
                    aria-label={`New note in ${folder.name}`}
                    title="New note"
                    className={`${icon6} p-0 hover:bg-muted/50`}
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

            {/* Subfolders before notes. */}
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
                          data-note-row={note.id}
                          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                          onKeyDown={e => {
                            activateOnKey(() => onSelectNote(note))(e);
                            void nudgeNote(e, note);
                          }}
                          className="text-sm truncate flex-1 min-w-0 font-medium focus-visible:outline-none"
                          title={noteTitle(note.title)}
                        >
                          {noteTitle(note.title)}
                        </span>
                        {(showActions(note.id) || movingNoteId === note.id) &&
                          renderMoveControl(note)}
                        {showActions(note.id) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={e => {
                              e.stopPropagation();
                              onDeleteNote(note.id);
                            }}
                            aria-label={`Delete ${noteTitle(note.title)}`}
                            className={`${icon5} p-0 hover:bg-destructive/10`}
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
            <div className="flex items-center justify-between gap-2 mb-2 px-1">
              {renamingTag === activeTagFilter && renamingTag !== null ? (
                <Input
                  autoFocus
                  value={tagDraft}
                  variant="notion"
                  aria-label={`New name for tag ${activeTagFilter}`}
                  className="h-7 text-xs"
                  onChange={e => setTagDraft(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void finishRename();
                    } else if (e.key === "Escape") {
                      setRenamingTag(null);
                    }
                  }}
                  // Clicking away mid-rename must not discard it, same as a
                  // folder rename: save what was typed, cancel only if blank.
                  onBlur={() => void finishRename()}
                />
              ) : (
                <span className="text-xs text-muted-foreground font-medium truncate">
                  #{activeTagFilter}
                </span>
              )}
              <span className="flex items-center gap-2 shrink-0">
                {onRenameTag && renamingTag === null && (
                  <button
                    onClick={() => {
                      setTagDraft(activeTagFilter);
                      setRenamingTag(activeTagFilter);
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors"
                  >
                    <Edit2 className="w-3 h-3" aria-hidden="true" />
                    Rename
                  </button>
                )}
                <button
                  onClick={() => onFilterByTag?.(null)}
                  className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors"
                >
                  <X className="w-3 h-3" />
                  Clear
                </button>
              </span>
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
                    data-note-row={note.id}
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
                  {(showActions(note.id) || movingNoteId === note.id) &&
                    renderMoveControl(note)}
                  {showActions(note.id) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={e => {
                        e.stopPropagation();
                        onDeleteNote(note.id);
                      }}
                      aria-label={`Delete ${noteTitle(note.title)}`}
                      className={`${icon5} p-0 hover:bg-destructive/10`}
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
                  {tagCounts[tag] !== undefined && (
                    <>
                      {" "}
                      <span className="ml-0.5 opacity-70">
                        {tagCounts[tag]}
                      </span>
                    </>
                  )}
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
