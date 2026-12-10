import { useEffect, useState, useCallback, useReducer, useRef } from "react";
import { nanoid } from "nanoid";
import { trpc } from "@/lib/trpc";
import { resolveOpenNote } from "@/lib/openNote";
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
  restoreNote,
  permanentlyDeleteNote,
  cleanupExpiredDeletedNotes,
  removeOrphanedVersions,
  createNoteVersion,
} from "@/lib/storage";

/** How often to retry while something is still owed to the server. */
const RETRY_INTERVAL_MS = 30_000;

/**
 * What to remember about a failure.
 *
 * Only the message, and only to show it: a network error reads "Failed to
 * fetch", which is unhelpful on its own but is the difference between "the
 * server said no" and "there is no server to ask".
 */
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
  // Numbers the questions the list on screen is asked (a search, the whole
  // workspace, a tag). Each answer is read off the store some time after it
  // was asked, so one that arrives after a newer question was started is for a
  // list nobody is looking at any more.
  const listQuestion = useRef(0);
  // What the list on screen is an answer to, so a refresh that is not a new
  // question (a sync that pulled something in) asks the same one again instead
  // of replacing a search or one tag's notes with the whole workspace.
  const listView = useRef<{ query: string } | { tag: string } | null>(null);
  // Ask again the question the list is answering (everything, one search or one
  // tag), so a path that brings notes in refreshes that list and not another.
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
  // `error` is only the workspace failing to open: there is nothing to show, so
  // the page replaces itself with the message. Anything later (a save that did
  // not land, a search, a delete) is a `problem`: said once, and the workspace
  // stays where it is, with the person's note still on screen.
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const dismissProblem = useCallback(() => setProblem(null), []);
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const autoSaveTimer = useRef<NodeJS.Timeout | null>(null);
  const lastSnapshotRef = useRef<{ noteId: string; content: string } | null>(
    null
  );

  // The edit the debounce is currently sitting on, cleared once it is written.
  // Without this there is nothing to save on the way out: the effect's cleanup
  // only had the timer to cancel, so leaving a note inside the debounce window
  // discarded the edit instead of flushing it.
  const pendingSave = useRef<{ note: Note; key: CryptoKey } | null>(null);
  const askedForPersistence = useRef(false);

  // End-to-end encrypted sync — notes are encrypted with the local key before
  // upload; the server only stores opaque blobs. Failures never block
  // local-first behaviour, but they are no longer silent either: what the
  // server has not taken is remembered in syncState.ts so it can be sent
  // again, and so the header can say plainly that it has not been sent.
  const { isAuthenticated } = useAuth();
  const utils = trpc.useUtils();
  const syncRef = useRef({ isAuthenticated, client: utils.client });
  syncRef.current = { isAuthenticated, client: utils.client };

  const [syncState, dispatchSync] = useReducer(syncReducer, initialSyncState);
  // Read by callbacks that must not be rebuilt every time a push lands —
  // rebuilding them would restart the effect that owns the retry timer.
  const syncStateRef = useRef(syncState);
  syncStateRef.current = syncState;

  const [online, setOnline] = useState(
    () => typeof navigator === "undefined" || navigator.onLine !== false
  );

  /**
   * Conflicting copies kept since this tab opened.
   *
   * A count rather than a list: the copies are real notes sitting in the
   * sidebar, so all this has to do is say that something happened. Saying
   * nothing was the old behaviour, and the whole point is that quietly
   * resolving a conflict is indistinguishable from losing the work.
   */
  const [conflicts, setConflicts] = useState(0);

  /**
   * Rows on the server this browser cannot read.
   *
   * The encryption key is generated per browser and never leaves it, so notes
   * written elsewhere come back as ciphertext this device has no key for. The
   * merge correctly leaves them alone — overwriting them would be worse — but
   * the result was a workspace that looked empty while the header said
   * "Synced", which is the same lie by omission the indicator exists to stop.
   * Whatever is unreadable gets counted and said out loud.
   */
  const [unreadable, setUnreadable] = useState(0);

  /**
   * Push one note's content, and say whether the server actually took it.
   *
   * The return value matters to `runSync`, which uses it to decide whether to
   * record a baseline — see the comment on that loop for why a failed push
   * must not look like an agreement.
   */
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
        // A push the server took is an agreement, and it has to be recorded
        // here and not only in runSync: almost every push happens on this path,
        // as the note is edited. Without it a note merely waiting to be pushed
        // has no baseline, and the next sync reads "local is ahead of the
        // server" as two devices disagreeing and splits off a copy of a note
        // nobody else ever touched.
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
      const allNotes = await getAllNotes();
      const tagSet = new Set<string>();
      for (const note of allNotes) {
        if (!note.isDeleted) {
          for (const tag of note.tags) {
            tagSet.add(tag);
          }
        }
      }
      setAvailableTags(Array.from(tagSet).sort((a, b) => a.localeCompare(b)));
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

        // Called with the key directly rather than through loadDeletedNotes,
        // whose closure still holds the pre-init null at this point.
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
    // Runs once, and the empty dependency list is the whole point.
    //
    // This used to depend on [loadDeletedNotes, loadAvailableTags].
    // loadDeletedNotes is rebuilt whenever encryptionKey changes, and
    // initialize() calls setEncryptionKey — with a CryptoKey that
    // crypto.subtle.importKey mints fresh on every call, so the reference
    // always differs and the state always counts as changed. Each run
    // therefore scheduled the next one.
    //
    // Measured in a browser before the fix: ~200 initialisations per second,
    // indefinitely — reopening IndexedDB, re-importing the key, reloading
    // folders, deleted notes and tags each time, for as long as the workspace
    // stayed open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Write one note out. Shared by the debounce and by the flush that runs when
  // the note is being left, so both paths save the same way — including the
  // version snapshot and the server push, which a separate "quick save" would
  // have quietly skipped.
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

        // Once, and only after something has really been written: Firefox
        // shows a prompt for this, and one at page load comes before the
        // person has done anything that would make them want to grant it.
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

  // Save whatever the debounce is holding, right now. Safe to call when there
  // is nothing pending, which counts as saved: nothing is owed. Resolves to
  // whether the write landed, so a caller can say so rather than assume it.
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
   * Drop the debounce's hold on a note that no longer exists.
   *
   * Deleting a note leaves `pendingSave` holding it: the autosave effect bails
   * out early once `currentNote` is null, so nothing clears what it was already
   * carrying. The next sync then calls `persistPendingLocally`, which writes
   * that note back into the store — a deletion undone, locally, by the thing
   * meant to protect an unsaved edit.
   *
   * The timer goes with it. Left running it fires into `writeNote`, which saves
   * *and pushes*, so the note comes back on the server too.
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
   * Put whatever the debounce is holding into IndexedDB, and nowhere else.
   *
   * Called at the top of a sync, and deliberately not `flushPendingSave`: that
   * one pushes, and a push before the pull is the exact ordering the merge
   * depends on not happening — it would send this device's edit over whatever
   * arrived on the server, and the merge would then compare this device
   * against its own edit and find nothing wrong.
   *
   * Writing locally has neither problem and fixes the thing that made the open
   * editor dangerous: `runSync` reads local state with `getAllNotes`, so an
   * edit still inside the two-second window is invisible to it. The merge sees
   * local as unchanged, calls the remote row a clean win, and overwrites. The
   * edit being typed never gets to be a conflict at all. Persisted first, it
   * is ordinary local state, and `mergeNotes` can do its job — including
   * keeping both sides via `conflictCopy`.
   *
   * The push is not lost by skipping it here: a note the store holds and the
   * server has not agreed to comes back as `plan.push` after the merge.
   */
  const persistPendingLocally = useCallback(async () => {
    const pending = pendingSave.current;
    if (!pending) return;

    pendingSave.current = null;
    if (autoSaveTimer.current) {
      clearTimeout(autoSaveTimer.current);
      autoSaveTimer.current = null;
    }

    // The timestamp the keystroke set, not the time of this write.
    // `updateCurrentNote` stamps `updatedAt` on every edit, so a note that was
    // genuinely typed into already carries a fresh one. A note merely opened
    // carries its original — and letting `saveNote` stamp now instead would
    // re-date it to the moment of the sync, which is how simply having a note
    // on screen came to beat a newer edit from another device: local looked
    // newer, the merge called it a clean win because the baseline agreed with
    // the remote copy, and the other side was dropped with no conflict raised
    // and no copy kept.
    await saveNote(pending.note, pending.key, { preserveTimestamp: true });
  }, []);

  // Held in a ref so the unmount effect below can have empty deps. With
  // flushPendingSave itself as a dependency the effect would tear down and
  // re-run whenever the callback's identity changed, and its cleanup would
  // flush mid-session on an ordinary re-render rather than on the way out.
  const flushPendingSaveRef = useRef(flushPendingSave);
  flushPendingSaveRef.current = flushPendingSave;

  /**
   * The exact note object the sync below put into the editor.
   *
   * Compared by identity, which is what makes it reliable: `updateCurrentNote`
   * builds a new object for every keystroke, so only the version the sync
   * installed can match, and it stops matching the moment anyone types.
   */
  const syncInstalledRef = useRef<Note | null>(null);

  // Auto-save current note
  useEffect(() => {
    if (!currentNote || !encryptionKey) return;

    // Changing note is not the same as changing its text. The effect re-runs on
    // both, but only the first means the previous edit will never be revisited,
    // so it is written out before the new note takes over the debounce.
    //
    // This is what was losing work: switch notes inside the two-second window
    // and the cleanup cancelled the timer with the edit still only in state.
    const previous = pendingSave.current;
    if (previous && previous.note.id !== currentNote.id) {
      void writeNote(previous.note, previous.key);
      pendingSave.current = null;
    }

    // A note the sync just installed is already in the store, exactly as it
    // stands. Arming the debounce for it writes it straight back — `saveNote`
    // stamps `updatedAt` with the time of the write, not the time of the edit
    // — and pushes that, which is wrong three times over: it dates another
    // device's edit to now, it breaks the baseline the sync has just recorded,
    // and it sends a write nobody made.
    //
    // Two devices with the same note open make that visible. Each refresh
    // re-saves and pushes, the other device pulls something "newer", refreshes
    // and pushes in turn, and the note's modified time walks forward on its
    // own for as long as both tabs are open.
    if (syncInstalledRef.current === currentNote) {
      syncInstalledRef.current = null;
      return;
    }

    pendingSave.current = { note: currentNote, key: encryptionKey };

    if (autoSaveTimer.current) {
      clearTimeout(autoSaveTimer.current);
    }

    // Set new timer for auto-save (2 seconds after last change)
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

  // Leaving the workspace entirely — navigating away, signing out — is the
  // other way an edit inside the window used to disappear.
  useEffect(() => {
    return () => {
      void flushPendingSaveRef.current();
    };
  }, []);

  // And the page itself going away. Closing the tab runs no React cleanup, and
  // a phone that backgrounds the browser can discard the page without any
  // unload at all, so the last two seconds of typing were only ever in memory.
  // The page turning hidden is the last moment a write can reliably be started
  // (`pagehide` covers the engines that skip it), so both flush what is held.
  // Nothing held counts as saved and does nothing.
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

  // End-to-end encrypted sync: pull remote blobs, decrypt locally, merge
  // last-write-wins, persist and upload the winners, then send anything a
  // previous attempt failed to send.
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const encryptionKeyRef = useRef(encryptionKey);
  // Read inside runSync, which must not take currentNote as a dependency: the
  // callback would be rebuilt on every keystroke and the effects keyed on it
  // would tear down and re-arm with it.
  const currentNoteRef = useRef(currentNote);
  currentNoteRef.current = currentNote;
  encryptionKeyRef.current = encryptionKey;

  // One run at a time. The triggers below overlap by nature — coming back to
  // the tab restores focus and fires the beat at almost the same moment — and
  // two merges racing over the same IndexedDB would each write the other's
  // losers back.
  const syncing = useRef(false);

  /**
   * Send what a previous attempt could not.
   *
   * The owed list is a snapshot taken once: each entry is the whole current
   * truth about one note, so a note edited again mid-flush is simply pushed
   * again by that edit.
   */
  const flushOwed = useCallback(
    async (key: CryptoKey) => {
      for (const { id, kind } of owedEntries(syncStateRef.current)) {
        if (kind === "deletion") {
          await pushDeletionToServer(id);
          continue;
        }

        const note = await getNote(id, key);
        if (!note) {
          // Deleted locally since the push failed. Its tombstone is owed
          // separately and carries the truth; re-sending the content here
          // would put the note back.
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
      // Before the pull reads local state, so that an edit still inside the
      // autosave window is part of it. See persistPendingLocally.
      await persistPendingLocally();

      // The pull goes first, and what is owed is flushed after the merge has
      // been computed against it.
      //
      // Flushing first looks safer and is not. An owed push is a local edit
      // the server has not taken; sending it before looking at the server
      // overwrites whatever arrived there in the meantime, and the merge then
      // compares this device against its own edit and sees nothing wrong. A
      // browser run caught exactly that: an edit made here while offline
      // silently destroyed a newer one made elsewhere, and no conflict was
      // ever reported because by the time anything looked, there was none.
      //
      // Pulling first is what makes the other version still visible. The
      // deletion problem that first argued for the old order is handled by
      // the owedDeletions filter below, which is what actually prevents it.
      const owedDeletions = new Set(
        owedEntries(syncStateRef.current)
          .filter(entry => entry.kind === "deletion")
          .map(entry => entry.id)
      );

      const rows = await client.notes.pull.query();
      const remote = await decryptRemoteNotes(rows, key);
      const local = await getAllNotes(key);
      // What this device last agreed with the server, which is the only way to
      // tell "they edited and I did not" from "we both did". Without it the
      // merge falls back to picking a winner, and the loser is gone.
      let baselines = readBaselines();
      const plan = mergeNotes(local, remote, baselines);

      const localFolderIds = new Set(foldersRef.current.map(f => f.id));
      const fallbackFolderId = foldersRef.current[0]?.id;

      // Before anything is overwritten. The losing content is held in memory by
      // the plan, but a copy written first survives a run that dies halfway.
      for (const conflict of plan.conflicts) {
        if (owedDeletions.has(conflict.id)) continue;
        const copy = conflictCopy(conflict, Date.now(), nanoid());
        const folderId =
          localFolderIds.has(copy.folderId) || !fallbackFolderId
            ? copy.folderId
            : fallbackFolderId;
        await saveNote({ ...copy, folderId }, key, { preserveTimestamp: true });
        // Recorded only if the push actually landed. A copy whose push failed
        // is still owed — it stays in `flushOwed`'s queue below and is not the
        // server's problem yet, so it must not look agreed upon.
        const pushed = await pushNoteToServer({ ...copy, folderId }, key);
        if (pushed) baselines = agree(baselines, copy.id, copy.updatedAt);
      }

      for (const note of plan.saveLocal) {
        // The belt to that braces: if the tombstone still has not landed — the
        // flush above failed too — the deletion is the truth and the note
        // stays gone here rather than reappearing every thirty seconds.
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

      // Now that local holds the winning version of everything, an owed push
      // sends that rather than the copy it was queued with. Owed tombstones
      // go out here too, which is what stops a deletion this device made from
      // being undone by the note it just declined to resurrect.
      await flushOwed(key);

      for (const note of plan.push) {
        // Agreeing here is what usually happens anyway, on the direct-push
        // path in `pushNoteToServer` itself — this loop only needs to repeat
        // it for a note that was already local and never went through that
        // path this run. Recording it unconditionally was the bug: a push
        // that failed here left the server holding nothing for this note, but
        // the baseline said otherwise, and the next pull would then read
        // local as unchanged since a moment that server never saw — a
        // genuinely independent edit arriving after would look like a clean
        // win instead of the conflict it actually is, and local's still-owed
        // writing would vanish with no copy kept and nothing reported.
        const pushed = await pushNoteToServer(note, key);
        if (pushed) baselines = agree(baselines, note.id, note.updatedAt);
      }
      // Agreement leaves no trace in the plan, so it has to be recorded here
      // or the steady state never gets a baseline at all.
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
      // Replaces, not adds: this is a standing fact about the server's rows,
      // not an event, and it stops being true the moment the key is shared.
      setUnreadable(remote.filter(r => !r.deleted && !r.note).length);

      if (
        (plan.saveLocal.length > 0 ||
          plan.deleteLocal.length > 0 ||
          plan.conflicts.length > 0) &&
        foldersRef.current.length > 0
      ) {
        // Every note, not folders[0]'s. A sync is precisely where notes
        // spread across folders arrive from another device, and refreshing
        // one folder's left the rest of what had just been pulled in
        // invisible until something else happened to fetch them.
        //
        // But of what the list is showing: a search or a tag's notes stays
        // that, with the incoming notes in it only if they belong there.
        await reloadListView(key);
        await loadAvailableTags();
      }

      // A deletion from another device moves the note into the bin here, and
      // the Recently Deleted list is state of its own.
      if (plan.deleteLocal.length > 0) {
        setDeletedNotes(await getDeletedNotes(key));
      }

      // The note on screen, which is React state the merge knows nothing about.
      // Without this it keeps showing the pre-merge version and, worse, the
      // autosave writes that back over what the sync just pulled in.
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
        // Deleted on another device. Leaving it open would autosave it back
        // into existence on the next keystroke.
        if (outcome.action === "close") setCurrentNote(null);
      }

      // The reducer refuses this stamp while anything is still owed, so a run
      // that pulled cleanly but could not push does not report itself synced.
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
   * When to sync.
   *
   * It used to be once, on mount, which meant a second device never caught up
   * without a reload and a failed push was lost until that note happened to be
   * edited again. Three triggers replace that: coming back to the tab (the
   * moment someone is most likely to have edited elsewhere), the network
   * returning, and a slow beat that only does anything while something is
   * still owed — so an idle, fully synced tab makes no requests at all.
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
    async (folderId: string, title: string = "Untitled Note") => {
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
          // A new note belongs to no search and no tag, so the list it joins
          // is the workspace: appending it to a narrower one put a note under
          // a badge or a query it does not match.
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
  // The patch is applied to whichever note is current when this runs, so one
  // built from a copy of the note taken earlier overwrites whatever happened in
  // between. Anything that arrives late — a transcription, a reply — passes a
  // function, which is handed the latest note instead.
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

  // Load notes by folder
  /**
   * Every note in the workspace — which is what a folder tree needs.
   *
   * The sidebar used to be filled by loading one folder's notes, `folders[0]`,
   * which was the same thing while every note lived in the one default
   * folder. It stopped being the same thing as soon as there were two: notes
   * in any other folder were in IndexedDB and absent from the sidebar, and a
   * reload put them out of sight until a search happened to turn them up.
   * Nested folders make that the normal case rather than the odd one.
   *
   * `getAllNotes` reads the live store only — a deleted note is moved to
   * `deletedNotes` rather than flagged — so nothing deleted comes back here.
   */
  const loadAllNotes = useCallback(async () => {
    const question = ++listQuestion.current;
    listView.current = null;
    // The whole workspace is not a tag's share of it: with the filter left on,
    // the sidebar kept a badge naming a tag the list no longer honoured.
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
    async (noteId: string) => {
      try {
        // Before the delete, so a timer that fires mid-await cannot write it
        // back between the two.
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
      } catch (err) {
        setProblem(
          err instanceof Error ? err.message : "Failed to delete note"
        );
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
      // A search looks through every note, so a tag filter does not survive it.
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
        // Clearing the filter restores the whole workspace, not the first
        // folder's share of it.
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

  // A filter on a tag that no note carries any more is over. Left active, the
  // list was empty, the page took that for a workspace not yet loaded and put
  // everything back, and the sidebar still said it was filtered by the tag.
  useEffect(() => {
    if (!activeTagFilter || availableTags.includes(activeTagFilter)) return;
    setActiveTagFilter(null);
    listView.current = null;
    // A question like any other, so a search or a tag chosen while this read is
    // still going is not overwritten when it lands.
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
        name,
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

  // Delete folder
  /**
   * Delete a folder, lifting anything nested inside it to where it was —
   * its subfolders, and its own notes.
   *
   * Folders nest, and this used to delete one row and stop. The children kept
   * a `parentId` pointing at nothing: invisible in the sidebar, their notes
   * with them, and a walk up that chain is the loop that once froze the tab.
   * Folder deletion has no undo and no recently-deleted list, so taking a
   * subtree out of sight is not something to do quietly — the children move
   * up one level instead, and nothing stops being reachable.
   *
   * That fixed the subfolders. It missed the folder's own notes — the ones
   * filed on it directly, not inside any child — which kept exactly the same
   * dangling `folderId`, for exactly the same reason: on disk, undeleted,
   * decryptable, and rendered nowhere. `reparentNotes` is the other half.
   *
   * A note cannot be homeless (`Note.folderId` is not nullable), so the
   * destination has to be a folder that survives the delete: the parent, when
   * there is one. A root folder has none, so its own notes go to another root
   * folder that is left once this one and its promoted children are counted —
   * or, if none is, to a freshly created one, the same default the workspace
   * starts with when it has none at all.
   *
   * Every write below lands before `deleteFolder` does, so an interruption
   * leaves rows pointing at folders that exist rather than at the one about
   * to stop existing.
   */
  const removeFolder = useCallback(async (folderId: string) => {
    try {
      // The same reason `runSync` calls this at its own top: an edit still
      // sitting in the two-second debounce is invisible to anything reading
      // `notes` state. Writing it down first means the note this folder is
      // about to lose is reparented as it actually reads on screen, not as it
      // read before the last keystroke.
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

      // Read fresh from storage rather than `notesRef.current`: the flush
      // above just wrote the in-progress edit to IndexedDB, not to `notes`
      // state, so the ref is exactly the stale copy this note would
      // otherwise be reparented under.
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

        // If the note on screen was one of them, it is still carrying the
        // deleted folder's id in this state — a separate copy from the one
        // `notes` just got. The sidebar opens whichever folder holds
        // `currentNote`, precisely so a note does not disappear the moment it
        // is looked at; that effect reads this field, not the array, so it is
        // this field that has to move too.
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
   * Every note as the store holds it, for an export, a backup or a restore.
   *
   * Two things this used to get wrong, both of which end in a file or a plan
   * that looks complete and is not. An edit still inside the autosave window is
   * not in the store, so it is written out first. And a store that cannot be
   * read used to come back as `[]`, which a backup writes as a successful
   * archive of nothing, a restore plan reads as "nothing here to displace", and
   * the account export hands over as the only copy right above the button that
   * deletes the account. It throws instead; every caller already reports a
   * failure.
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
   * Put a backup back, and keep the open editor in step with it.
   *
   * A restore rewrites rows in IndexedDB — including the note on screen, which
   * is separate React state. Left alone the editor keeps showing the text the
   * restore replaced, the next keystroke builds on that, and the autosave
   * writes it back over what was just restored: a restore that undid itself at
   * the first character typed afterwards. The same shape as a sync, so it asks
   * the same question (`resolveOpenNote`) and installs the answer the same way.
   */
  const restoreFromArchive = useCallback(
    async (archive: BackupArchive) => {
      if (!encryptionKey) throw new Error("Encryption key not ready yet");

      const local = await getAllNotesForExport();
      // The bin needs the same newer-wins-nothing protection the active notes
      // already get: a note deleted again since the backup was taken is
      // newer than the archive's copy of it, and restoreArchive can only
      // compare against it if it is handed what is actually in the bin now.
      const localDeleted = await getDeletedNotes(encryptionKey);
      const restored = await restoreArchive(
        archive,
        encryptionKey,
        local,
        localDeleted
      );

      if (folders.length > 0) await reloadListView(encryptionKey);
      // The archive carries the bin too, and the list is state of its own.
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

        // The folder it was deleted from may be gone since: removeFolder only
        // reparents the notes it can see, and one in the bin is not among them.
        // Filed under a folder that does not exist it is listed nowhere, so a
        // restore would report success and leave the note out of reach.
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

        // Tell the server now rather than at the next sync. Until it knows, the
        // tombstone stands and another device keeps showing the note as deleted;
        // and a tombstone this device never managed to send is still owed, so
        // the next flush would send it. A successful push clears what was owed
        // for the note, and a failed one replaces it with the note itself,
        // which is the truth now.
        if (encryptionKey) {
          const restored = await getNote(noteId, encryptionKey);
          if (restored) void pushNoteToServer(restored, encryptionKey);
        }

        // Reload deleted notes
        await loadDeletedNotes();
        // Every note, not folders[0]'s. A note is restored to the folder it
        // was deleted from, which is often not the first one, and reloading
        // one folder's notes put it straight back out of sight.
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
    activeTagFilter,
    setNotes,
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
