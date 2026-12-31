import { useEffect, useState, useCallback, useReducer, useRef } from "react";
import { nanoid } from "nanoid";
import { trpc } from "@/lib/trpc";
import { resolveOpenNote } from "@/lib/openNote";
import { cleanTag, countTags, renameTagIn, uniqueTitle } from "@/lib/noteTags";
import { ensurePersistentStorage } from "@/lib/persistentStorage";
import { restoreArchive, type BackupArchive } from "@/lib/cloudBackup";
import { useAuth } from "@/_core/hooks/useAuth";
import {
  alreadyAgreed,
  conflictCopy,
  assertPayloadFits,
  encryptNotePayload,
  decryptRemoteNotes,
  mergeNotes,
} from "@/lib/syncService";
import {
  agree,
  forget,
  prune,
  readBaselines,
  writeBaselines,
} from "@/lib/syncBaselines";
import { promoteChildren, reparentNotes } from "@/lib/folderTree";
import {
  type SyncSummary,
  describeSync,
  initialSyncState,
  owedEntries,
  syncReducer,
} from "@/lib/syncState";
import {
  Note,
  Folder,
  initializeDB,
  getOrCreateEncryptionKey,
  LOCAL_KEY_ID,
  saveNote,
  getNote,
  deleteNote,
  searchNotes,
  getAllNotes,
  getNotesByTag,
  saveFolder,
  getAllFolders,
  getFolder,
  deleteFolder,
  getDeletedNotes,
  putDeletedNotes,
  restoreNote,
  permanentlyDeleteNote,
  cleanupExpiredDeletedNotes,
  removeOrphanedVersions,
  createNoteVersion,
} from "@/lib/storage";

/** How often to retry while something is still owed to the server. */
const RETRY_INTERVAL_MS = 30_000;

/** Only the message, kept to show the person. */
function syncErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Sync failed";
}

export function useNotes() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [currentNote, setCurrentNote] = useState<Note | null>(null);
  const [encryptionKey, setEncryptionKey] = useState<CryptoKey | null>(null);
  const [deletedNotes, setDeletedNotes] = useState<Note[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // Numbers each list query (search, tag, all) so a late answer is dropped.
  const listQuestion = useRef(0);
  // The query the list answers, so a refresh re-asks the same one.
  const listView = useRef<{ query: string } | { tag: string } | null>(null);
  const reloadListView = useCallback(async (key?: CryptoKey) => {
    const question = ++listQuestion.current;
    const view = listView.current;
    const refreshed = !view
      ? await getAllNotes(key)
      : "query" in view
        ? await searchNotes(view.query, key)
        : (await getNotesByTag(view.tag, key)).filter(n => !n.isDeleted);
    if (question === listQuestion.current) setNotes(refreshed);
  }, []);
  // `error` replaces the whole page, so only a failed startup sets it.
  // Later failures set `problem`, which is shown once.
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const dismissProblem = useCallback(() => setProblem(null), []);
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [tagCounts, setTagCounts] = useState<Record<string, number>>({});
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const autoSaveTimer = useRef<NodeJS.Timeout | null>(null);
  const lastSnapshotRef = useRef<{ noteId: string; content: string } | null>(
    null
  );

  // The edit the debounce holds, so it can be flushed on the way out.
  const pendingSave = useRef<{ note: Note; key: CryptoKey } | null>(null);
  const askedForPersistence = useRef(false);

  // Encrypted sync: the server only stores opaque blobs. A failed push is
  // remembered in syncState so it can be retried and shown.
  const { isAuthenticated } = useAuth();
  const utils = trpc.useUtils();
  const syncRef = useRef({ isAuthenticated, client: utils.client });
  syncRef.current = { isAuthenticated, client: utils.client };

  const [syncState, dispatchSync] = useReducer(syncReducer, initialSyncState);
  // A ref, so a landed push does not rebuild callbacks and restart the retry timer.
  const syncStateRef = useRef(syncState);
  syncStateRef.current = syncState;

  const [online, setOnline] = useState(
    () => typeof navigator === "undefined" || navigator.onLine !== false
  );

  /** Conflict copies kept since this tab opened. */
  const [conflicts, setConflicts] = useState(0);

  /**
   * Server rows this browser has no key for. Counted so the workspace
   * does not look empty while saying "Synced".
   */
  const [unreadable, setUnreadable] = useState(0);

  /** Returns whether the server took it: no baseline may be recorded otherwise. */
  const pushNoteToServer = useCallback(
    async (note: Note, key: CryptoKey): Promise<boolean> => {
      const { isAuthenticated: authed, client } = syncRef.current;
      if (!authed) return false;
      dispatchSync({ type: "started" });
      try {
        const payload = await encryptNotePayload(note, key);
        assertPayloadFits(payload);
        await client.notes.push.mutate({ clientId: note.id, payload });
        dispatchSync({ type: "pushed", id: note.id, at: Date.now() });
        // Most pushes happen here. Without a baseline the next sync would read
        // this note as a conflict and split off a copy.
        writeBaselines(agree(readBaselines(), note.id, note.updatedAt));
        return true;
      } catch (err) {
        console.warn("[Sync] Failed to push note:", err);
        dispatchSync({
          type: "push-failed",
          id: note.id,
          kind: "note",
          message: syncErrorMessage(err),
        });
        return false;
      } finally {
        dispatchSync({ type: "settled" });
      }
    },
    []
  );

  /** Push a tombstone, and say whether the server actually took it. */
  const pushDeletionToServer = useCallback(
    async (noteId: string): Promise<boolean> => {
      const { isAuthenticated: authed, client } = syncRef.current;
      if (!authed) return false;
      dispatchSync({ type: "started" });
      try {
        await client.notes.push.mutate({
          clientId: noteId,
          deleted: true,
          updatedAt: Date.now(),
        });
        dispatchSync({ type: "pushed", id: noteId, at: Date.now() });
        writeBaselines(forget(readBaselines(), noteId));
        return true;
      } catch (err) {
        console.warn("[Sync] Failed to push deletion:", err);
        dispatchSync({
          type: "push-failed",
          id: noteId,
          kind: "deletion",
          message: syncErrorMessage(err),
        });
        return false;
      } finally {
        dispatchSync({ type: "settled" });
      }
    },
    []
  );

  // Load all unique tags from non-deleted notes
  const loadAvailableTags = useCallback(async () => {
    try {
      const allNotes = (await getAllNotes()).filter(n => !n.isDeleted);
      const counts = countTags(allNotes.map(n => n.tags));
      setTagCounts(counts);
      setAvailableTags(Object.keys(counts).sort((a, b) => a.localeCompare(b)));
    } catch (err) {
      // Non-critical, silently ignore
    }
  }, []);

  // Load deleted notes
  const loadDeletedNotes = useCallback(async () => {
    try {
      const deleted = await getDeletedNotes(encryptionKey || undefined);
      setDeletedNotes(deleted);
      // Clean up expired deleted notes
      await cleanupExpiredDeletedNotes();
      await removeOrphanedVersions();
    } catch (err) {
      setProblem(
        err instanceof Error ? err.message : "Failed to load deleted notes"
      );
    }
  }, [encryptionKey]);

  // Initialize database and encryption
  useEffect(() => {
    const initialize = async () => {
      try {
        await initializeDB();

        // Get or create encryption key (using a simple user ID for now)
        const userId = LOCAL_KEY_ID;
        const key = await getOrCreateEncryptionKey(userId);
        setEncryptionKey(key);

        // Load initial data
        const loadedFolders = await getAllFolders();
        setFolders(loadedFolders);

        // Create default folder if none exist
        if (loadedFolders.length === 0) {
          const defaultFolder: Folder = {
            id: nanoid(),
            name: "My Notes",
            parentId: null,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            order: 0,
          };
          await saveFolder(defaultFolder);
          setFolders([defaultFolder]);
        }

        // Not loadDeletedNotes: its closure still holds a null key here.
        try {
          const deleted = await getDeletedNotes(key);
          setDeletedNotes(deleted);
          await cleanupExpiredDeletedNotes();
          await removeOrphanedVersions();
        } catch {
          // Non-critical: the workspace is usable without the trash view.
        }
        await loadAvailableTags();
        setIsLoading(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to initialize");
        setIsLoading(false);
      }
    };

    initialize();
    // Must run once. Depending on the loaders loops forever: initialize sets a
    // new CryptoKey, which rebuilds them and re-runs the effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Shared by the debounce and the flush, so both snapshot and push.
  const writeNote = useCallback(
    async (note: Note, key: CryptoKey) => {
      try {
        await saveNote(note, key);
        setNotes(prevNotes =>
          prevNotes.map(n => (n.id === note.id ? note : n))
        );

        // Snapshot a version when the content actually changed since the last snapshot
        const last = lastSnapshotRef.current;
        if (!last || last.noteId !== note.id || last.content !== note.content) {
          await createNoteVersion(note.id, note, "auto-save", key);
          lastSnapshotRef.current = { noteId: note.id, content: note.content };
        }

        pushNoteToServer(note, key);
        await loadAvailableTags();

        // After a real write: Firefox prompts, and should not on page load.
        if (!askedForPersistence.current) {
          askedForPersistence.current = true;
          void ensurePersistentStorage();
        }
        return true;
      } catch (err) {
        setProblem(err instanceof Error ? err.message : "Failed to auto-save");
        return false;
      }
    },
    [pushNoteToServer, loadAvailableTags]
  );

  // Writes what the debounce holds. Resolves true if nothing was pending.
  const flushPendingSave = useCallback(async () => {
    const pending = pendingSave.current;
    if (!pending) return true;

    pendingSave.current = null;
    if (autoSaveTimer.current) {
      clearTimeout(autoSaveTimer.current);
      autoSaveTimer.current = null;
    }
    return writeNote(pending.note, pending.key);
  }, [writeNote]);

  /**
   * Call when deleting a note, or a later flush or timer writes it back
   * (and pushes it to the server).
   */
  const forgetPendingSave = useCallback((noteId: string) => {
    if (pendingSave.current?.note.id !== noteId) return;

    pendingSave.current = null;
    if (autoSaveTimer.current) {
      clearTimeout(autoSaveTimer.current);
      autoSaveTimer.current = null;
    }
  }, []);

  /**
   * Writes the pending edit locally before a sync, so the merge can see it.
   * Must not push: pushing before the pull overwrites the server's version
   * and hides the conflict.
   */
  const persistPendingLocally = useCallback(async () => {
    const pending = pendingSave.current;
    if (!pending) return;

    pendingSave.current = null;
    if (autoSaveTimer.current) {
      clearTimeout(autoSaveTimer.current);
      autoSaveTimer.current = null;
    }

    // Keep the edit's timestamp. Stamping now would make a merely opened note
    // beat a newer edit from another device.
    await saveNote(pending.note, pending.key, { preserveTimestamp: true });
  }, []);

  // A ref, so the effects below can have empty deps and only flush on the way out.
  const flushPendingSaveRef = useRef(flushPendingSave);
  flushPendingSaveRef.current = flushPendingSave;

  /** The note object a sync installed, matched by identity so typing clears it. */
  const syncInstalledRef = useRef<Note | null>(null);

  // Auto-save current note
  useEffect(() => {
    if (!currentNote || !encryptionKey) return;

    // On a note switch, write the previous note or its pending edit is lost.
    const previous = pendingSave.current;
    if (previous && previous.note.id !== currentNote.id) {
      void writeNote(previous.note, previous.key);
      pendingSave.current = null;
    }

    // A synced note is already stored. Saving it again would re-date and push
    // it, and two open devices would keep bouncing it.
    if (syncInstalledRef.current === currentNote) {
      syncInstalledRef.current = null;
      return;
    }

    pendingSave.current = { note: currentNote, key: encryptionKey };

    if (autoSaveTimer.current) {
      clearTimeout(autoSaveTimer.current);
    }

    autoSaveTimer.current = setTimeout(() => {
      autoSaveTimer.current = null;
      const pending = pendingSave.current;
      if (!pending) return;
      pendingSave.current = null;
      void writeNote(pending.note, pending.key);
    }, 2000);

    return () => {
      if (autoSaveTimer.current) {
        clearTimeout(autoSaveTimer.current);
      }
    };
  }, [currentNote, encryptionKey, writeNote]);

  // Flush on unmount (navigation, sign-out).
  useEffect(() => {
    return () => {
      void flushPendingSaveRef.current();
    };
  }, []);

  // Closing or backgrounding the page runs no React cleanup, so flush here too.
  useEffect(() => {
    const flush = () => {
      void flushPendingSaveRef.current();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  // Sync: pull, merge last-write-wins, then push.
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const encryptionKeyRef = useRef(encryptionKey);
  // Refs, so runSync is not rebuilt on every keystroke.
  const currentNoteRef = useRef(currentNote);
  currentNoteRef.current = currentNote;
  encryptionKeyRef.current = encryptionKey;

  // One run at a time: overlapping merges would undo each other.
  const syncing = useRef(false);

  /** Send what a previous attempt could not. */
  const flushOwed = useCallback(
    async (key: CryptoKey) => {
      for (const { id, kind } of owedEntries(syncStateRef.current)) {
        if (kind === "deletion") {
          await pushDeletionToServer(id);
          continue;
        }

        const note = await getNote(id, key);
        if (!note) {
          // Deleted since the failed push; its tombstone is owed separately.
          dispatchSync({ type: "pushed", id, at: Date.now() });
          continue;
        }
        await pushNoteToServer(note, key);
      }
    },
    [pushDeletionToServer, pushNoteToServer]
  );

  const runSync = useCallback(async () => {
    const { isAuthenticated: authed, client } = syncRef.current;
    const key = encryptionKeyRef.current;
    if (!authed || !key || syncing.current) return;

    syncing.current = true;
    dispatchSync({ type: "started" });
    try {
      await persistPendingLocally();

      // Pull BEFORE flushing owed pushes. Flushing first overwrites newer remote
      // edits and no conflict is detected. owedDeletions (below) stops deleted
      // notes from coming back.
      const owedDeletions = new Set(
        owedEntries(syncStateRef.current)
          .filter(entry => entry.kind === "deletion")
          .map(entry => entry.id)
      );

      const rows = await client.notes.pull.query();
      const remote = await decryptRemoteNotes(rows, key);
      const local = await getAllNotes(key);
      // Last agreed state, to tell a one-sided edit from a conflict.
      let baselines = readBaselines();
      const plan = mergeNotes(local, remote, baselines);

      const localFolderIds = new Set(foldersRef.current.map(f => f.id));
      const fallbackFolderId = foldersRef.current[0]?.id;

      // Save conflict copies first, so they survive a run that dies halfway.
      for (const conflict of plan.conflicts) {
        if (owedDeletions.has(conflict.id)) continue;
        const copy = conflictCopy(conflict, Date.now(), nanoid());
        const folderId =
          localFolderIds.has(copy.folderId) || !fallbackFolderId
            ? copy.folderId
            : fallbackFolderId;
        await saveNote({ ...copy, folderId }, key, { preserveTimestamp: true });
        // Agree only if the push landed.
        const pushed = await pushNoteToServer({ ...copy, folderId }, key);
        if (pushed) baselines = agree(baselines, copy.id, copy.updatedAt);
      }

      for (const note of plan.saveLocal) {
        // A deletion still owed wins over the remote copy.
        if (owedDeletions.has(note.id)) continue;

        const folderId =
          localFolderIds.has(note.folderId) || !fallbackFolderId
            ? note.folderId
            : fallbackFolderId;
        await saveNote({ ...note, folderId }, key, {
          preserveTimestamp: true,
        });
        baselines = agree(baselines, note.id, note.updatedAt);
      }
      for (const id of plan.deleteLocal) {
        await deleteNote(id);
        baselines = forget(baselines, id);
      }

      // Owed pushes now send the merged version.
      await flushOwed(key);

      for (const note of plan.push) {
        // Agree only if the push landed: a false baseline makes the next pull
        // discard the unsent local edit.
        const pushed = await pushNoteToServer(note, key);
        if (pushed) baselines = agree(baselines, note.id, note.updatedAt);
      }
      // Record unchanged notes too, or they never get a baseline.
      for (const { id, updatedAt } of alreadyAgreed(local, remote)) {
        baselines = agree(baselines, id, updatedAt);
      }
      writeBaselines(
        prune(baselines, [
          ...local.map(n => n.id),
          ...remote.map(r => r.clientId),
          ...plan.conflicts.map(c => c.id),
        ])
      );

      if (plan.conflicts.length > 0) {
        setConflicts(previous => previous + plan.conflicts.length);
      }
      // Replaces the count: it describes current rows, not an event.
      setUnreadable(remote.filter(r => !r.deleted && !r.note).length);

      if (
        (plan.saveLocal.length > 0 ||
          plan.deleteLocal.length > 0 ||
          plan.conflicts.length > 0) &&
        foldersRef.current.length > 0
      ) {
        // Re-ask the current query, so a search or tag view is kept.
        await reloadListView(key);
        await loadAvailableTags();
      }

      if (plan.deleteLocal.length > 0) {
        setDeletedNotes(await getDeletedNotes(key));
      }

      // Update the open note too, or autosave writes the old version back.
      const open = currentNoteRef.current;
      if (open) {
        const outcome = resolveOpenNote({
          open,
          stored: await getNote(open.id, key),
        });

        if (outcome.action === "replace") {
          syncInstalledRef.current = outcome.note;
          setCurrentNote(outcome.note);
        }
        // Deleted elsewhere: close it, or a keystroke recreates it.
        if (outcome.action === "close") setCurrentNote(null);
      }

      // Ignored by the reducer while anything is still owed.
      dispatchSync({ type: "synced", at: Date.now() });
    } catch (err) {
      console.warn("[Sync] Sync failed:", err);
      dispatchSync({ type: "sync-failed", message: syncErrorMessage(err) });
    } finally {
      dispatchSync({ type: "settled" });
      syncing.current = false;
    }
  }, [
    flushOwed,
    pushNoteToServer,
    persistPendingLocally,
    loadAvailableTags,
    reloadListView,
  ]);

  /**
   /**
    * Sync on mount, on tab focus, on reconnect, and on a timer only while
    * something is owed.
    */
  useEffect(() => {
    if (!encryptionKey || !isAuthenticated || isLoading) return;

    void runSync();

    const onVisible = () => {
      if (document.visibilityState === "visible") void runSync();
    };
    const onOnline = () => {
      setOnline(true);
      void runSync();
    };
    const onOffline = () => setOnline(false);

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    const beat = window.setInterval(() => {
      if (Object.keys(syncStateRef.current.owed).length > 0) void runSync();
    }, RETRY_INTERVAL_MS);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.clearInterval(beat);
    };
  }, [encryptionKey, isAuthenticated, isLoading, runSync]);

  // Create new note
  const createNote = useCallback(
    async (folderId: string, wanted: string = "Untitled Note") => {
      // Another note in the folder with this name gets "Name 2", "Name 3"…
      const open = currentNoteRef.current;
      const taken = (
        await getAllNotes(encryptionKey || undefined).catch(() => [])
      )
        .filter(n => n.folderId === folderId && !n.isDeleted)
        .map(n => n.title);
      if (open && open.folderId === folderId) taken.push(open.title);
      const title = uniqueTitle(wanted, taken);

      const newNote: Note = {
        id: nanoid(),
        title,
        content: "",
        folderId,
        tags: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        isEncrypted: false,
        order: Date.now(),
      };

      try {
        if (encryptionKey) {
          await saveNote(newNote, encryptionKey);
          pushNoteToServer(newNote, encryptionKey);
        }
        if (listView.current) {
          // A new note matches no search or tag, so show the whole workspace.
          const question = ++listQuestion.current;
          listView.current = null;
          setActiveTagFilter(null);
          const all = await getAllNotes(encryptionKey || undefined);
          if (question === listQuestion.current) setNotes(all);
        } else {
          setNotes(prev => [...prev, newNote]);
        }
        setCurrentNote(newNote);
        return newNote;
      } catch (err) {
        setProblem(
          err instanceof Error ? err.message : "Failed to create note"
        );
        throw err;
      }
    },
    [encryptionKey, pushNoteToServer]
  );

  // Update current note
  // Late results (transcription, AI reply) must pass a function, or the patch
  // overwrites edits made while they were pending.
  const updateCurrentNote = useCallback(
    (updates: Partial<Note> | ((current: Note) => Partial<Note>)) => {
      setCurrentNote(prev => {
        if (!prev) return null;
        const patch = typeof updates === "function" ? updates(prev) : updates;
        return { ...prev, ...patch, updatedAt: Date.now() };
      });
    },
    []
  );

  /**
   * The sidebar saved moved or reordered notes itself. The open note is a
   * separate copy, so give it the new place or its next save puts it back.
   */
  const replaceNotes = useCallback((next: Note[]) => {
    setNotes(next);
    const open = currentNoteRef.current;
    const placed = open && next.find(n => n.id === open.id);
    if (
      open &&
      placed &&
      (placed.folderId !== open.folderId || placed.order !== open.order)
    ) {
      setCurrentNote({
        ...open,
        folderId: placed.folderId,
        order: placed.order,
      });
    }
  }, []);

  // Load note by ID
  const loadNote = useCallback(
    async (noteId: string) => {
      try {
        const note = await getNote(noteId, encryptionKey || undefined);
        if (note) {
          setCurrentNote(note);
        }
      } catch (err) {
        setProblem(err instanceof Error ? err.message : "Failed to load note");
      }
    },
    [encryptionKey]
  );

  /** Loads every note, not one folder's: the sidebar tree needs them all. */
  const loadAllNotes = useCallback(async () => {
    const question = ++listQuestion.current;
    listView.current = null;
    setActiveTagFilter(null);
    try {
      const all = await getAllNotes(encryptionKey || undefined);
      if (question === listQuestion.current) setNotes(all);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Failed to load notes");
    }
  }, [encryptionKey]);

  // Delete note (soft delete)
  const removeNote = useCallback(
    async (noteId: string): Promise<boolean> => {
      try {
        // Before the await, so the timer cannot write it back.
        forgetPendingSave(noteId);
        await deleteNote(noteId);
        pushDeletionToServer(noteId);
        setNotes(prev => prev.filter(n => n.id !== noteId));
        if (currentNote?.id === noteId) {
          setCurrentNote(null);
        }
        // Reload deleted notes
        await loadDeletedNotes();
        // The note may have been the last to carry a tag.
        await loadAvailableTags();
        return true;
      } catch (err) {
        setProblem(
          err instanceof Error ? err.message : "Failed to delete note"
        );
        return false;
      }
    },
    [
      currentNote,
      loadDeletedNotes,
      loadAvailableTags,
      pushDeletionToServer,
      forgetPendingSave,
    ]
  );

  // Search notes
  const performSearch = useCallback(
    async (query: string) => {
      const question = ++listQuestion.current;
      listView.current = { query: query.trim() };
      setActiveTagFilter(null);
      try {
        const results = await searchNotes(
          query.trim(),
          encryptionKey || undefined
        );
        if (question === listQuestion.current) setNotes(results);
      } catch (err) {
        setProblem(
          err instanceof Error ? err.message : "Failed to search notes"
        );
      }
    },
    [encryptionKey]
  );

  // Filter notes by tag
  const filterByTag = useCallback(
    async (tag: string | null) => {
      setActiveTagFilter(tag);
      const question = ++listQuestion.current;
      listView.current = tag ? { tag } : null;
      if (!tag) {
        if (folders.length > 0) {
          const all = await getAllNotes(encryptionKey || undefined);
          if (question === listQuestion.current) setNotes(all);
        }
        return;
      }
      try {
        const results = await getNotesByTag(tag, encryptionKey || undefined);
        if (question === listQuestion.current) {
          setNotes(results.filter(n => !n.isDeleted));
        }
      } catch (err) {
        setProblem(
          err instanceof Error ? err.message : "Failed to filter by tag"
        );
      }
    },
    [encryptionKey, folders]
  );

  // Drop a filter on a tag no note carries any more.
  useEffect(() => {
    if (!activeTagFilter || availableTags.includes(activeTagFilter)) return;
    setActiveTagFilter(null);
    listView.current = null;
    const question = ++listQuestion.current;
    void getAllNotes(encryptionKey || undefined).then(
      all => {
        if (question === listQuestion.current) setNotes(all);
      },
      () => {}
    );
  }, [activeTagFilter, availableTags, encryptionKey]);

  // Create folder
  const createFolder = useCallback(
    async (name: string, parentId: string | null = null) => {
      const newFolder: Folder = {
        id: nanoid(),
        name: uniqueTitle(
          name.trim(),
          foldersRef.current
            .filter(f => f.parentId === parentId)
            .map(f => f.name)
        ),
        parentId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order: Date.now(),
      };

      try {
        await saveFolder(newFolder);
        setFolders(prev => [...prev, newFolder]);
        return newFolder;
      } catch (err) {
        setProblem(
          err instanceof Error ? err.message : "Failed to create folder"
        );
        throw err;
      }
    },
    []
  );

  // Update folder
  const updateFolder = useCallback(
    async (folderId: string, updates: Partial<Folder>) => {
      try {
        const folder = await getFolder(folderId);
        if (folder) {
          const updated = { ...folder, ...updates, updatedAt: Date.now() };
          // A rename keeps names apart among siblings, as a new folder does.
          if (updates.name !== undefined) {
            updated.name = uniqueTitle(
              updates.name.trim(),
              foldersRef.current
                .filter(
                  f => f.parentId === folder.parentId && f.id !== folderId
                )
                .map(f => f.name)
            );
          }
          await saveFolder(updated);
          setFolders(prev => prev.map(f => (f.id === folderId ? updated : f)));
        }
      } catch (err) {
        setProblem(
          err instanceof Error ? err.message : "Failed to update folder"
        );
      }
    },
    []
  );

  /**
   * Folder deletion has no undo, so subfolders and notes move up a level.
   * From a root folder, notes go to another root (created if none).
   * All moves are written before the folder is deleted, so an interruption
   * leaves nothing pointing at a missing folder.
   */
  const removeFolder = useCallback(async (folderId: string) => {
    try {
      // Flush first, so reparenting uses the latest text.
      await persistPendingLocally();

      const liveFolders = foldersRef.current;
      const deleted = liveFolders.find(f => f.id === folderId);

      const promoted = promoteChildren(liveFolders, folderId);

      let destinationFolderId = deleted?.parentId ?? null;
      let createdFolder: Folder | null = null;

      if (destinationFolderId === null) {
        const remainingRoots = liveFolders
          .filter(f => f.id !== folderId)
          .map(f => promoted.find(p => p.id === f.id) ?? f)
          .filter(f => f.parentId === null);

        if (remainingRoots.length > 0) {
          destinationFolderId = remainingRoots[0].id;
        } else {
          createdFolder = {
            id: nanoid(),
            name: "My Notes",
            parentId: null,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            order: 0,
          };
          destinationFolderId = createdFolder.id;
        }
      }

      // Read storage: the flush above did not update `notes` state.
      const liveNotes = await getAllNotes(
        encryptionKeyRef.current ?? undefined
      );
      const reparented = reparentNotes(
        liveNotes,
        folderId,
        destinationFolderId
      );

      if (createdFolder) {
        await saveFolder(createdFolder);
      }

      for (const child of promoted) {
        await saveFolder(child);
      }

      for (const note of reparented) {
        if (encryptionKeyRef.current) {
          await saveNote(note, encryptionKeyRef.current);
        } else {
          await saveNote(note);
        }
      }

      await deleteFolder(folderId);

      setFolders(prev => {
        const next = prev
          .map(f => promoted.find(p => p.id === f.id) ?? f)
          .filter(f => f.id !== folderId);
        return createdFolder ? [...next, createdFolder] : next;
      });

      if (reparented.length > 0) {
        setNotes(prev =>
          prev.map(n => reparented.find(r => r.id === n.id) ?? n)
        );

        // The open note is a separate copy; move its folderId too.
        const openNote = currentNoteRef.current;
        const stillOpen =
          openNote && reparented.find(r => r.id === openNote.id);
        if (stillOpen) setCurrentNote(stillOpen);
      }
    } catch (err) {
      setProblem(
        err instanceof Error ? err.message : "Failed to delete folder"
      );
    }
  }, []);

  /**
   * Every stored note, for export, backup or restore. Flushes the pending
   * edit first and throws on failure: an empty or stale list would pass for
   * a complete one.
   */
  const getAllNotesForExport = useCallback(async () => {
    if (!(await flushPendingSave())) {
      throw new Error(
        "Your latest edit could not be saved, so it is not included"
      );
    }
    try {
      return await getAllNotes(encryptionKey || undefined);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Failed to get notes");
      throw err;
    }
  }, [encryptionKey, flushPendingSave]);

  /**
   * Restore a backup, then refresh the open note so autosave does not write
   * the old text back over it.
   */
  const restoreFromArchive = useCallback(
    async (archive: BackupArchive) => {
      if (!encryptionKey) throw new Error("Encryption key not ready yet");

      const local = await getAllNotesForExport();
      // Pass the bin too, so newer deleted notes are not overwritten.
      const localDeleted = await getDeletedNotes(encryptionKey);
      const restored = await restoreArchive(
        archive,
        encryptionKey,
        local,
        localDeleted
      );

      if (folders.length > 0) await reloadListView(encryptionKey);
      await loadDeletedNotes();
      await loadAvailableTags();

      const open = currentNoteRef.current;
      if (open) {
        const outcome = resolveOpenNote({
          open,
          stored: await getNote(open.id, encryptionKey),
        });

        if (outcome.action === "replace") {
          syncInstalledRef.current = outcome.note;
          setCurrentNote(outcome.note);
        }
      }

      return restored;
    },
    [
      encryptionKey,
      getAllNotesForExport,
      folders,
      reloadListView,
      loadDeletedNotes,
      loadAvailableTags,
    ]
  );

  // Restore a deleted note
  const restoreDeletedNote = useCallback(
    async (noteId: string) => {
      try {
        await restoreNote(noteId, encryptionKey || undefined);

        // Its folder may have been deleted while it was in the bin.
        const known = foldersRef.current;
        const fallbackFolderId = known[0]?.id;
        if (encryptionKey && fallbackFolderId) {
          const back = await getNote(noteId, encryptionKey);
          if (back && !known.some(f => f.id === back.folderId)) {
            await saveNote(
              { ...back, folderId: fallbackFolderId },
              encryptionKey,
              {
                preserveTimestamp: true,
              }
            );
          }
        }

        // Push now, replacing any tombstone still owed or already on the server.
        if (encryptionKey) {
          const restored = await getNote(noteId, encryptionKey);
          if (restored) void pushNoteToServer(restored, encryptionKey);
        }

        // Reload deleted notes
        await loadDeletedNotes();
        if (folders.length > 0) {
          await reloadListView(encryptionKey ?? undefined);
        }
        await loadAvailableTags();
      } catch (err) {
        setProblem(
          err instanceof Error ? err.message : "Failed to restore note"
        );
        throw err;
      }
    },
    [
      encryptionKey,
      loadDeletedNotes,
      folders,
      reloadListView,
      loadAvailableTags,
      pushNoteToServer,
    ]
  );

  /**
   * Rename `from` on every note that has it; a name that is already a tag
   * merges the two. Resolves whether anything changed.
   */
  const renameTag = useCallback(
    async (from: string, to: string): Promise<boolean> => {
      const target = cleanTag(to);
      if (!encryptionKey || !target || target === from) return false;
      try {
        const all = await getAllNotesForExport();
        const affected = all.filter(n => !n.isDeleted && n.tags.includes(from));
        for (const note of affected) {
          const tags = renameTagIn(note.tags, from, target);
          await saveNote({ ...note, tags }, encryptionKey);
          const saved = await getNote(note.id, encryptionKey);
          if (saved) void pushNoteToServer(saved, encryptionKey);
        }

        // A note in the bin keeps its place and date, but comes back with the
        // new name if it is restored.
        const inBin = (await getDeletedNotes(encryptionKey)).filter(n =>
          n.tags.includes(from)
        );
        await putDeletedNotes(
          inBin.map(n => ({ ...n, tags: renameTagIn(n.tags, from, target) })),
          encryptionKey
        );
        if (affected.length === 0 && inBin.length === 0) return false;
        if (inBin.length > 0) await loadDeletedNotes();
        if (affected.length === 0) return true;

        await loadAvailableTags();
        const view = listView.current;
        if (view && "tag" in view && view.tag === from) {
          // Follow the tag, so the list stays on the notes it was showing.
          const landed = renameTagIn(affected[0].tags, from, target).find(
            t => t.toLowerCase() === target.toLowerCase()
          );
          await filterByTag(landed ?? target);
        } else {
          await reloadListView(encryptionKey);
        }

        const open = currentNoteRef.current;
        if (open) {
          const outcome = resolveOpenNote({
            open,
            stored: await getNote(open.id, encryptionKey),
          });
          if (outcome.action === "replace") {
            syncInstalledRef.current = outcome.note;
            setCurrentNote(outcome.note);
          }
        }
        return true;
      } catch (err) {
        setProblem(
          err instanceof Error ? err.message : "Failed to rename the tag"
        );
        return false;
      }
    },
    [
      encryptionKey,
      getAllNotesForExport,
      pushNoteToServer,
      loadAvailableTags,
      loadDeletedNotes,
      reloadListView,
      filterByTag,
    ]
  );

  // Permanently delete a note
  const permanentlyDelete = useCallback(
    async (noteId: string) => {
      try {
        await permanentlyDeleteNote(noteId);
        // Reload deleted notes
        await loadDeletedNotes();
      } catch (err) {
        setProblem(
          err instanceof Error
            ? err.message
            : "Failed to permanently delete note"
        );
        throw err;
      }
    },
    [loadDeletedNotes]
  );

  const sync: SyncSummary = describeSync(syncState, { online });

  return {
    sync,
    syncNow: runSync,
    conflicts,
    dismissConflicts: () => setConflicts(0),
    unreadable,
    notes,
    folders,
    currentNote,
    deletedNotes,
    isLoading,
    error,
    problem,
    dismissProblem,
    encryptionKey,
    availableTags,
    tagCounts,
    renameTag,
    activeTagFilter,
    setNotes,
    replaceNotes,
    setFolders,
    createNote,
    updateCurrentNote,
    saveNow: flushPendingSave,
    loadNote,
    loadAllNotes,
    removeNote,
    performSearch,
    filterByTag,
    createFolder,
    updateFolder,
    removeFolder,
    getAllNotesForExport,
    restoreFromArchive,
    loadDeletedNotes,
    restoreDeletedNote,
    permanentlyDelete,
  };
}
