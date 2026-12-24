import { usePageTitle } from "@/hooks/usePageTitle";
import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { getStoredSession, removeStoredSession } from "@/lib/safeStorage";
import type { Note } from "@/lib/storage";
import { useNotes } from "@/hooks/useNotes";
import { useWorkspaceFonts } from "@/hooks/useWorkspaceFonts";
import { Sidebar } from "@/components/Sidebar";
import { RichTextEditor } from "@/components/RichTextEditor";
import { AIChatBox } from "@/components/AIChatBox";
import { VoiceMemo } from "@/components/VoiceMemo";
import { RecentlyDeleted } from "@/components/RecentlyDeleted";
import { CloudBackupList } from "@/components/CloudBackupList";
import VersionHistory from "@/components/VersionHistory";
import ShareModal from "@/components/ShareModal";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import ShortcutsModal from "@/components/ShortcutsModal";
import { TemplateSelector } from "@/components/TemplateSelector";
import {
  CommandPalette,
  type CommandAction,
} from "@/components/CommandPalette";
import type { NoteTemplate } from "@shared/templates";
import { useTheme } from "@/contexts/ThemeContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Download,
  Archive,
  Search,
  Lock,
  Cloud,
  FileText,
  X,
  Home,
  LogOut,
  Clock,
  ShieldCheck,
  UserRound,
  Users,
  LayoutTemplate,
  Menu,
  CloudOff,
  FolderPlus,
  Share2,
  Moon,
  Keyboard,
} from "lucide-react";
import { BrandedLoader } from "@/components/BrandedLoader";
import { Spinner } from "@/components/ui/spinner";
import { useAuth } from "@/_core/hooks/useAuth";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { insertAtRange, type TextRange } from "@/lib/insertText";
import { trpc } from "@/lib/trpc";
import { DemoExpiredDialog } from "@/components/DemoExpiredDialog";
import {
  adoptServerDeadline,
  demoTimeRemaining,
  endDemoSession,
  formatTimeRemaining,
  isDemoSessionActive,
} from "@/lib/demoSession";
import {
  disableLocalMode,
  enableLocalMode,
  isLocalModeActive,
} from "@/lib/localMode";
import { AccountSettings } from "@/components/AccountSettings";
import { SyncIndicator } from "@/components/SyncIndicator";
import { ConflictNotice, UnreadableNotice } from "@/components/ConflictNotice";
import { TwoFactorSettings } from "@/components/TwoFactorSettings";
import {
  encryptBackup,
  decryptBackup,
  previewRestore,
  verifyBackup,
  restoreSummary,
  type BackupArchive,
  type RestorePreview,
} from "@/lib/cloudBackup";
import { planChangesAnything } from "@/lib/restorePlan";
import {
  backupDue,
  verificationDue,
  describeBackupHealth,
} from "@/lib/backupSchedule";
import { readBackupJournal, writeBackupJournal } from "@/lib/backupJournal";
import {
  getAllNoteVersions,
  getDeletedNotes,
  getNoteCount,
} from "@/lib/storage";
import {
  exportNote,
  downloadFile,
  downloadBlob,
  exportAsPDF,
  countPdfUnsupported,
  exportFilename,
  getFileExtension,
  getMimeType,
  createBackup,
} from "@/lib/exportService";
import { localDate, noteTitle } from "@/lib/noteTitle";

export default function NotesApp() {
  usePageTitle("Notes");
  useWorkspaceFonts();
  const {
    sync,
    syncNow,
    conflicts,
    dismissConflicts,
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
    createNote: createNoteInList,
    updateCurrentNote,
    saveNow,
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
    restoreDeletedNote,
    permanentlyDelete,
  } = useNotes();

  const { logout, isAuthenticated } = useAuth();

  // A failure after the workspace opened is said once and the page stays put.
  // It used to replace the whole workspace with the message, for good: one
  // save that did not land took the editor away, with the unsaved text in it.
  useEffect(() => {
    if (!problem) return;
    toast.error(problem);
    dismissProblem();
  }, [problem, dismissProblem]);

  // How many invitations are waiting for this account. Quiet when there are
  // none, and a failed lookup is not worth interrupting anyone over.
  const invitationCount =
    trpc.collaboration.myInvitations.useQuery(undefined, {
      enabled: isAuthenticated,
      retry: false,
      refetchOnWindowFocus: true,
    }).data?.length ?? 0;
  const [, navigate] = useLocation();
  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleSignOut = useCallback(async () => {
    setIsSigningOut(true);
    try {
      await logout();
      navigate("/");
    } catch {
      toast.error("Unable to sign out. Try again.");
    } finally {
      setIsSigningOut(false);
    }
  }, [logout, navigate]);

  // Local-only mode: this deployment has no server, so there is no demo to
  // run out and no account to run out into. Held in state rather than read
  // at render because the expired-demo dialog can turn it on, and the rest of
  // this page has to notice.
  const [localOnly, setLocalOnly] = useState(isLocalModeActive);

  // Demo session. Only relevant while signed out — signing in ends it, so an
  // authenticated user never sees the countdown or the dialog.
  const [demoRemaining, setDemoRemaining] = useState(() =>
    isAuthenticated ? 0 : demoTimeRemaining()
  );
  const [demoExpired, setDemoExpired] = useState(false);

  // The server holds this visitor's deadline when DEMO_LIMIT_SALT is set. Its
  // answer overrides the local record, which is what closes the cleared-site-
  // data hole. Public procedure, so no 401 for a signed-out visitor.
  const serverDemo = trpc.demo.status.useQuery(undefined, {
    enabled: !isAuthenticated,
    retry: false,
    refetchOnWindowFocus: false,
  });

  /**
   * Whether there is a server here at all, from the one public query this page
   * already makes rather than a second one asking the same thing.
   *
   * Left enabled during local-only mode on purpose, and this is the whole
   * reason: someone who took the local-only offer has no sign-in control
   * anywhere, so if the deployment later grows a backend — the /api proxy in
   * netlify.toml, most likely — nothing would ever tell them, and the mode
   * would be a door that only locks. An answer to this query is the app
   * noticing, and the header offers signing in from that moment.
   */
  const serverUnreachable = serverDemo.isError;
  const serverAnswered = serverDemo.isSuccess;

  useEffect(() => {
    if (isAuthenticated || localOnly) return;

    const status = serverDemo.data;
    if (!status?.tracked || !status.expiresAt) return;

    // Adopt it whether it is in the future or already past — an expired
    // deadline is precisely what a fresh browser profile needs to be told.
    adoptServerDeadline(status.expiresAt);
    const remaining = Math.max(0, status.expiresAt - Date.now());
    setDemoRemaining(remaining);
    setDemoExpired(remaining <= 0);
  }, [isAuthenticated, localOnly, serverDemo.data]);

  useEffect(() => {
    if (isAuthenticated) {
      // Signing in during a demo retires it rather than leaving a timer
      // running — and retires local-only mode too, which only ever existed
      // because there was no account to be signed in to.
      endDemoSession();
      disableLocalMode();
      setLocalOnly(false);
      setDemoRemaining(0);
      setDemoExpired(false);
      return;
    }

    // No clock in local-only mode. The demo counts down towards signing in,
    // and on a deployment with no server that is counting down to nothing.
    if (localOnly) {
      setDemoRemaining(0);
      setDemoExpired(false);
      return;
    }

    if (!isDemoSessionActive()) {
      setDemoExpired(true);
      return;
    }

    // Ticking from an absolute deadline, so a sleeping tab cannot gain time.
    const tick = () => {
      const remaining = demoTimeRemaining();
      setDemoRemaining(remaining);
      if (remaining <= 0) setDemoExpired(true);
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [isAuthenticated, localOnly]);

  const handleDemoSignIn = useCallback(() => {
    // The demo record is left in place; it expires on its own and signing in
    // clears it. Wiping it here would let a cancelled sign-in start a new one.
    navigate("/login");
  }, [navigate]);

  const handleDemoGoHome = useCallback(() => {
    navigate("/");
  }, [navigate]);

  /**
   * The way out of an expired demo when signing in is not one.
   *
   * The demo record goes rather than being left to sit expired: local-only
   * mode is what lets this browser into /app now, and a stale deadline behind
   * it would only be something to trip over later.
   */
  const handleContinueLocally = useCallback(() => {
    enableLocalMode();
    endDemoSession();
    setLocalOnly(true);
    setDemoExpired(false);
    setDemoRemaining(0);
  }, []);

  const [searchQuery, setSearchQuery] = useState("");
  // The query the list on screen is the answer to; empty when it is the whole
  // workspace. An empty list is a result while this is set, not a sign that
  // nothing has been loaded.
  const [searchedQuery, setSearchedQuery] = useState("");
  const [exportFormat, setExportFormat] = useState<
    "markdown" | "plaintext" | "html" | "json" | "pdf"
  >("markdown");
  const [isSearching, setIsSearching] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [selectedText, setSelectedText] = useState("");
  const cursorRange = useRef<TextRange | null>(null);
  const [showRecentlyDeleted, setShowRecentlyDeleted] = useState(false);
  const [showVersionHistory, setShowVersionHistory] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Whether the sidebar is a static column rather than a drawer. CSS handles
  // the layout on its own, but `inert` cannot be set from a stylesheet, and an
  // off-canvas drawer whose buttons are still in the tab order is a trap: you
  // tab off the header and focus disappears to something nobody can see.
  const [sidebarIsStatic, setSidebarIsStatic] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 768px)").matches
  );

  useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)");
    const sync = () => setSidebarIsStatic(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  const [showCloudBackups, setShowCloudBackups] = useState(false);
  /**
   * The restore being considered, and what it would do.
   *
   * Held rather than acted on: a restore is reached for when something has
   * already gone wrong, and the archive is not always the one someone meant.
   * Nothing is written until this is confirmed.
   */
  const [pendingRestore, setPendingRestore] = useState<{
    backupId: string;
    archive: BackupArchive;
    plan: RestorePreview;
  } | null>(null);
  const [journal, setJournal] = useState(() => readBackupJournal());
  const [showSecurity, setShowSecurity] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  // Reports false when S3 is unconfigured, so the UI can hide the feature
  // rather than offer a button that always errors.
  //
  // Gated on being signed in: these are protected procedures, and a 401 from
  // any query trips the global handler in main.tsx, which sends the browser to
  // the login page. During a demo that would end the session on arrival.
  const backupStatus = trpc.backups.status.useQuery(undefined, {
    retry: false,
    enabled: isAuthenticated,
  });
  const cloudBackups = trpc.backups.list.useQuery(undefined, {
    enabled:
      isAuthenticated &&
      showCloudBackups &&
      backupStatus.data?.configured === true,
    retry: false,
  });
  const createCloudBackup = trpc.backups.create.useMutation();
  const utils = trpc.useUtils();

  /**
   * Take a backup.
   *
   * `announce` is false for the automatic ones. A toast every day saying
   * something worked is how people learn to dismiss toasts without reading
   * them, and the one that matters here is the failure.
   */
  const runCloudBackup = useCallback(
    async (announce: boolean) => {
      if (!encryptionKey) {
        if (announce) toast.error("Encryption key not ready yet");
        return false;
      }

      setIsBackingUp(true);
      try {
        const allNotes = await getAllNotesForExport();
        // Version history and the bin travel too. Left out, a restore brought
        // back the notes and quietly dropped every earlier draft of them.
        const [versions, binned] = await Promise.all([
          getAllNoteVersions(encryptionKey),
          getDeletedNotes(encryptionKey),
        ]);
        const payload = await encryptBackup(allNotes, folders, encryptionKey, {
          versions,
          deletedNotes: binned,
        });

        await createCloudBackup.mutateAsync({ payload });
        await utils.backups.list.invalidate();

        const at = Date.now();
        writeBackupJournal({ lastBackupAt: at });
        setJournal(readBackupJournal());

        if (announce) toast.success("Encrypted backup uploaded");
        return true;
      } catch {
        // Said either way. A backup nobody knows failed is the whole problem.
        toast.error("Cloud backup failed");
        return false;
      } finally {
        setIsBackingUp(false);
      }
    },
    [encryptionKey, getAllNotesForExport, folders, createCloudBackup, utils]
  );

  const handleCloudBackup = useCallback(
    () => runCloudBackup(true),
    [runCloudBackup]
  );

  /**
   * Fetch and decrypt an archive, and work out what restoring it would do.
   *
   * Nothing is written here. The plan goes on screen first, because the cost of
   * reaching for the wrong archive is a second loss on top of the first one.
   */
  const handleRestore = useCallback(
    async (backupId: string) => {
      if (!encryptionKey) {
        toast.error("Encryption key not ready yet");
        return;
      }

      setRestoringId(backupId);
      try {
        const payload = await utils.backups.restore.fetch({ backupId });
        if (!payload) {
          toast.error("That backup is no longer there");
          return;
        }

        const archive = await decryptBackup(payload, encryptionKey);
        const [local, localDeleted] = await Promise.all([
          getAllNotesForExport(),
          getDeletedNotes(encryptionKey),
        ]);
        setPendingRestore({
          backupId,
          archive,
          plan: previewRestore(archive, local, localDeleted),
        });
      } catch {
        // A wrong key fails here, and that is worth saying plainly.
        toast.error("Restore failed — the backup could not be decrypted");
      } finally {
        setRestoringId(null);
      }
    },
    [encryptionKey, utils, getAllNotesForExport]
  );

  /** Carry out the restore that was previewed. */
  const confirmRestore = useCallback(async () => {
    if (!encryptionKey || !pendingRestore) return;

    setRestoringId(pendingRestore.backupId);
    try {
      // In the hook, with the open editor: see `restoreFromArchive`.
      const restored = await restoreFromArchive(pendingRestore.archive);
      setPendingRestore(null);

      toast.success(restoreSummary(restored));
    } catch {
      toast.error("Restore failed");
    } finally {
      setRestoringId(null);
    }
  }, [encryptionKey, pendingRestore, restoreFromArchive]);

  /**
   * Take a backup on a cadence, and prove an old one still opens.
   *
   * Both were manual, which meant both were theoretical. `backupDue` and
   * `verificationDue` hold the decisions so they can be tested without a clock;
   * this effect only supplies the time and acts on the answer.
   *
   * The verification is the half that pays off least visibly and matters most:
   * an archive that cannot be decrypted looks exactly like one that can, right
   * up until it is needed.
   */
  const readyAtRef = useRef(Date.now());
  const autoBackupRunning = useRef(false);

  useEffect(() => {
    if (!isAuthenticated || !encryptionKey) return;
    if (backupStatus.data?.configured !== true) return;

    const tick = async () => {
      if (autoBackupRunning.current) return;
      autoBackupRunning.current = true;
      try {
        const current = readBackupJournal();
        const clock = {
          lastBackupAt: current.lastBackupAt,
          lastVerifiedAt: current.lastVerified?.at ?? null,
          readyAt: readyAtRef.current,
          now: Date.now(),
        };

        // `notes` can be a search or tag filter's narrowed results, not the
        // whole workspace — deciding "no notes yet" from its length would
        // skip a due backup for as long as the filter stayed applied. The
        // store's own count is never filtered.
        if (backupDue(clock, await getNoteCount()).due) {
          await runCloudBackup(false);
          return;
        }

        const stored = await utils.backups.list.fetch();
        if (!verificationDue(clock, stored?.length ?? 0)) return;

        const newest = stored?.[0];
        if (!newest) return;

        const payload = await utils.backups.restore.fetch({
          backupId: newest.id,
        });
        if (!payload) return;

        const outcome = await verifyBackup(payload, encryptionKey);
        writeBackupJournal({ lastVerified: outcome });
        setJournal(readBackupJournal());

        if (!outcome.ok) {
          // The one thing here worth interrupting someone for.
          toast.error(
            "A stored backup could not be decrypted. Take a fresh one."
          );
        }
      } catch {
        // A failed check is not a failed backup. It is retried on the next
        // beat rather than announced as a problem with the archive.
      } finally {
        autoBackupRunning.current = false;
      }
    };

    void tick();
    const timer = setInterval(tick, 10 * 60 * 1000);
    return () => clearInterval(timer);
  }, [
    isAuthenticated,
    encryptionKey,
    backupStatus.data?.configured,
    notes.length,
    runCloudBackup,
    utils,
  ]);

  // The list is only rewritten when the autosave lands, up to two seconds after
  // a keystroke, so the open note's row showed the old title (or "Untitled" for
  // an emptied one) while the title box showed the new one. The open note is
  // the one thing on screen that is ahead of the list, so its row takes the
  // title from it.
  const sidebarNotes = useMemo(
    () =>
      currentNote
        ? notes.map(n =>
            n.id === currentNote.id ? { ...n, title: currentNote.title } : n
          )
        : notes,
    [notes, currentNote]
  );

  // These two dialogs are drawn only for an open note, but their flags outlive
  // it: the shortcut pressed with nothing open, or the note deleted under an
  // open dialog, left the flag set and the dialog came up on its own over the
  // next note someone opened.
  useEffect(() => {
    if (currentNote) return;
    setShowShare(false);
    setShowVersionHistory(false);
  }, [currentNote, showShare, showVersionHistory]);

  // A new note ends a search (the hook ends the list's view), so the box and
  // its "No matches" wording stop describing a list that is not there.
  const createNote = useCallback(
    async (...args: Parameters<typeof createNoteInList>) => {
      const created = await createNoteInList(...args);
      setSearchQuery("");
      setSearchedQuery("");
      return created;
    },
    [createNoteInList]
  );

  const handleNewNote = useCallback(() => {
    if (folders.length > 0) {
      createNote(folders[0].id);
    }
  }, [folders, createNote]);

  const handleNewFolder = useCallback(() => {
    createFolder("New Folder");
  }, [createFolder]);

  const focusSearchInput = useCallback(() => {
    const searchInput = document.querySelector(
      'input[placeholder="Search notes…"]'
    ) as HTMLInputElement;
    if (searchInput) searchInput.focus();
  }, []);

  const handleDeleteCurrentNote = useCallback(() => {
    if (currentNote) removeNote(currentNote.id);
  }, [currentNote, removeNote]);

  const { toggleTheme } = useTheme();

  // Keyboard shortcuts
  useKeyboardShortcuts({
    "new-note": handleNewNote,
    "new-folder": handleNewFolder,
    help: () => setShowShortcuts(true),
    "open-search": focusSearchInput,
    "command-palette": () => setShowCommandPalette(true),
    save: () => {
      if (!currentNote) return;
      void saveNow().then(saved =>
        saved ? toast.success("Note saved") : toast.error("Could not save note")
      );
    },
    "version-history": () => setShowVersionHistory(true),
    "share-note": () => setShowShare(true),
    "toggle-theme": () => toggleTheme?.(),
    "delete-note": handleDeleteCurrentNote,
  });

  const commandPaletteActions: CommandAction[] = [
    {
      id: "new-note",
      label: "New Note",
      icon: FileText,
      enabled: folders.length > 0,
      run: handleNewNote,
    },
    {
      id: "new-folder",
      label: "New Folder",
      icon: FolderPlus,
      enabled: true,
      run: handleNewFolder,
    },
    {
      id: "open-search",
      label: "Search Notes",
      icon: Search,
      enabled: true,
      run: focusSearchInput,
    },
    {
      id: "version-history",
      label: "Version History",
      icon: Clock,
      enabled: !!currentNote,
      run: () => setShowVersionHistory(true),
    },
    {
      id: "share-note",
      label: "Share Note",
      icon: Share2,
      enabled: !!currentNote,
      run: () => setShowShare(true),
    },
    {
      id: "toggle-theme",
      label: "Toggle Theme",
      icon: Moon,
      enabled: !!toggleTheme,
      run: () => toggleTheme?.(),
    },
    {
      id: "help",
      label: "Keyboard Shortcuts",
      icon: Keyboard,
      enabled: true,
      run: () => setShowShortcuts(true),
    },
  ];

  /**
   * Turn a chosen template into a note.
   *
   * One path for both entry points — the picker in this page's header, and the
   * hand-off from the landing page via sessionStorage. They used to be the same
   * code written twice, which is how they would drift.
   */
  const applyTemplate = useCallback(
    async (template: NoteTemplate, customName?: string) => {
      const defaultFolder = folders[0]?.id;
      if (!defaultFolder) {
        toast.error("Create a folder before adding a note");
        return;
      }

      const newNote = await createNote(
        defaultFolder,
        customName || template.name
      );
      if (newNote) {
        updateCurrentNote({
          content: template.content,
          tags: [template.category],
        });
      }
    },
    [createNote, updateCurrentNote, folders]
  );

  useEffect(() => {
    // A template chosen on the landing page, before this page existed to ask.
    const templateData = getStoredSession("selectedTemplate");
    if (!templateData || folders.length === 0) return;

    // Removed before the await, not after: the effect re-runs whenever folders
    // change, and an entry still sitting in storage would create the note twice.
    removeStoredSession("selectedTemplate");

    try {
      const { template, customName } = JSON.parse(templateData);
      void applyTemplate(template, customName);
    } catch (error) {
      console.error("Failed to initialize template:", error);
    }
  }, [applyTemplate, folders]);

  // The whole workspace, not the first folder's notes: the sidebar draws a
  // tree, and a note in any folder but folders[0] was never loaded into it.
  useEffect(() => {
    if (folders.length > 0 && notes.length === 0 && !searchedQuery) {
      loadAllNotes();
    }
  }, [folders, notes.length, loadAllNotes, searchedQuery]);

  // Emptying the box ends the search. The list is only ever refreshed by
  // Enter or the button, so without this it went on answering a question nobody
  // was asking any more until someone pressed Enter on an empty box.
  useEffect(() => {
    if (searchQuery.trim() || !searchedQuery) return;
    setSearchedQuery("");
    if (folders.length > 0) loadAllNotes();
  }, [searchQuery, searchedQuery, folders.length, loadAllNotes]);

  // Choosing a tag answers "which notes" over the search that was on, so the
  // box and the "No matches" wording stop describing a list that is not there.
  const handleFilterByTag = useCallback(
    (tag: string | null) => {
      if (tag) {
        setSearchQuery("");
        setSearchedQuery("");
      }
      return filterByTag(tag);
    },
    [filterByTag]
  );

  const handleSearch = useCallback(async () => {
    setSearchedQuery(searchQuery.trim());
    if (!searchQuery.trim()) {
      if (folders.length > 0) {
        loadAllNotes();
      }
      return;
    }

    setIsSearching(true);
    try {
      await performSearch(searchQuery);
    } finally {
      setIsSearching(false);
    }
  }, [searchQuery, performSearch, loadAllNotes, folders]);

  const handleExport = useCallback(async () => {
    if (!currentNote) {
      toast.error("No note selected");
      return;
    }

    try {
      const filename = exportFilename(
        currentNote.title,
        getFileExtension(exportFormat)
      );

      // PDF is binary, so it comes back as a Blob rather than a string. The
      // await also covers fetching the jsPDF chunk on first use.
      if (exportFormat === "pdf") {
        downloadBlob(await exportAsPDF(currentNote), filename);
        const replaced = countPdfUnsupported(currentNote);
        if (replaced > 0) {
          toast.warning(
            `Note exported as pdf, but ${replaced} ${replaced === 1 ? "character" : "characters"} a PDF cannot show (emoji, non-Latin scripts) ${replaced === 1 ? "was" : "were"} replaced with "?". Export as Markdown or HTML to keep ${replaced === 1 ? "it" : "them"}.`
          );
          return;
        }
      } else {
        downloadFile(
          exportNote(currentNote, exportFormat),
          filename,
          getMimeType(exportFormat)
        );
      }
      toast.success(`Note exported as ${exportFormat}`);
    } catch (error) {
      toast.error("Export failed");
    }
  }, [currentNote, exportFormat]);

  const handleBackup = useCallback(async () => {
    setIsBackingUp(true);
    try {
      const allNotes = await getAllNotesForExport();
      const backup = createBackup(allNotes, folders);
      const filename = `notes-backup-${localDate(Date.now())}.json`;

      downloadFile(backup, filename, "application/json");
      toast.success("Backup created");
    } catch (error) {
      toast.error("Backup failed");
    } finally {
      setIsBackingUp(false);
    }
  }, [getAllNotesForExport, folders]);

  // The selection belongs to the note it was made in. The editor reports it as
  // it changes, but switching notes changes nothing in the textarea that fires
  // an event, so without this the assistant would go on working on text from the
  // note that was just closed.
  useEffect(() => {
    setSelectedText("");
    cursorRange.current = null;
  }, [currentNote?.id]);

  // Appended to the note as it is when the transcription arrives, not as it was
  // when Transcribe was clicked: the reply takes seconds, and whatever was typed
  // in the meantime is in the note now and not in any copy taken earlier.
  const handleVoiceTranscription = useCallback(
    (text: string) => {
      updateCurrentNote(current => ({
        content: current.content + "\n" + text,
      }));
    },
    [updateCurrentNote]
  );

  const handleAIInsert = useCallback(
    (text: string) => {
      updateCurrentNote(current => ({
        content: insertAtRange(current.content, cursorRange.current, text),
      }));
    },
    [updateCurrentNote]
  );

  // Dragging a note — into a new folder, or past its siblings — writes
  // straight to the store and to this list, bypassing the open editor
  // entirely: currentNote is separate React state, and the drag has no
  // reason to know this note is the one on screen. Left alone, the next
  // keystroke's autosave still carries currentNote's old folderId and
  // order, and the write it makes a couple of seconds later overwrites the
  // drag with them — the move undoes itself the moment anyone types.
  // Patching just those two fields, rather than replacing currentNote with
  // the list's copy outright, is what keeps unsaved typing from being
  // thrown away by a drag that touched a different note's position too.
  const handleNotesChange = useCallback(
    (updatedNotes: Note[]) => {
      setNotes(updatedNotes);
      if (!currentNote) return;
      const moved = updatedNotes.find(n => n.id === currentNote.id);
      if (
        moved &&
        (moved.folderId !== currentNote.folderId ||
          moved.order !== currentNote.order)
      ) {
        updateCurrentNote({ folderId: moved.folderId, order: moved.order });
      }
    },
    [setNotes, currentNote, updateCurrentNote]
  );

  if (isLoading) {
    return <BrandedLoader message="Initializing your workspace…" />;
  }

  if (error) {
    return (
      <div className="h-dvh flex items-center justify-center bg-background">
        <div className="text-center space-y-4">
          <p className="text-destructive font-semibold text-lg">Error</p>
          <p className="text-foreground">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-dvh flex bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:ring-2 focus:ring-ring"
      >
        Skip to content
      </a>
      {/* Backdrop for the sidebar drawer. Below md the sidebar sits over the
          content rather than beside it — 256px of a 375px phone leaves no room
          to write in. */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <div
        className={`fixed inset-y-0 left-0 z-40 transition-transform duration-200 ease-out md:static md:z-auto md:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
        inert={!sidebarIsStatic && !sidebarOpen}
      >
        <Sidebar
          folders={folders}
          notes={sidebarNotes}
          currentNote={currentNote}
          encryptionKey={encryptionKey}
          availableTags={availableTags}
          activeTagFilter={activeTagFilter}
          searchActive={!!searchedQuery}
          onSelectNote={note => {
            loadNote(note.id);
            // On a phone the sidebar covers the note it just opened.
            setSidebarOpen(false);
          }}
          onCreateNote={createNote}
          onCreateFolder={createFolder}
          onDeleteNote={removeNote}
          onDeleteFolder={removeFolder}
          onUpdateFolder={(folderId, name) => updateFolder(folderId, { name })}
          onNotesChange={handleNotesChange}
          onFoldersChange={setFolders}
          onFilterByTag={handleFilterByTag}
          onShowRecentlyDeleted={() => setShowRecentlyDeleted(true)}
        />
      </div>

      {/* Main Content. min-w-0 is load-bearing: a flex child defaults to
          min-width:auto and refuses to shrink below its content, which is what
          pushed the search box and the buttons off the screen. */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <h1 className="sr-only">Notes</h1>

        {/* Header */}
        <div className="bg-card/50 border-b border-border p-2 sm:p-4 space-y-3 backdrop-blur-sm">
          <div className="flex flex-wrap items-center gap-1.5 max-sm:[&>button]:px-2 sm:gap-3">
            <button
              onClick={() => setSidebarOpen(open => !open)}
              className="btn-notion-secondary btn-notion-sm shrink-0 md:hidden"
              aria-label={sidebarOpen ? "Hide notes list" : "Show notes list"}
              aria-expanded={sidebarOpen}
              title="Notes"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              onClick={() => navigate("/")}
              className="btn-notion-secondary shrink-0 btn-notion-sm"
              aria-label="Go to home page"
              title="Home"
            >
              <Home className="w-4 h-4" />
            </button>
            <button
              onClick={() => setShowTemplates(true)}
              className="btn-notion-secondary shrink-0 btn-notion-sm"
              aria-label="New note from a template"
              title="New note from a template"
            >
              <LayoutTemplate className="w-4 h-4" />
            </button>
            {/* basis-full below sm puts search on its own row rather than
                squeezing it to nothing next to the buttons. */}
            <div className="order-last basis-full flex min-w-0 gap-2 sm:order-none sm:basis-auto sm:flex-1">
              <div className="flex-1 min-w-0 relative">
                <Input
                  placeholder="Search notes…"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter") handleSearch();
                  }}
                  variant="notion"
                />
              </div>
              <button
                onClick={handleSearch}
                disabled={isSearching}
                className="btn-notion-secondary shrink-0 btn-notion-sm"
                aria-label="Search notes"
              >
                {isSearching ? <Spinner /> : <Search className="w-4 h-4" />}
              </button>
            </div>

            {currentNote && (
              <>
                {/* Export Button */}
                <Dialog>
                  <DialogTrigger asChild>
                    <button
                      className="btn-notion-secondary shrink-0 btn-notion-sm"
                      aria-label="Export note"
                    >
                      <Download className="w-4 h-4 sm:mr-2" />
                      <span className="hidden sm:inline">Export</span>
                    </button>
                  </DialogTrigger>
                  <DialogContent className="bg-card border-border">
                    <DialogHeader>
                      <DialogTitle className="text-foreground">
                        Export Note
                      </DialogTitle>
                      <DialogDescription className="text-muted-foreground">
                        Choose a format to export your note
                      </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                      <div>
                        <label className="text-sm font-medium text-foreground">
                          Format
                        </label>
                        <Select
                          value={exportFormat}
                          onValueChange={value => setExportFormat(value as any)}
                        >
                          <SelectTrigger variant="notion">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="markdown">
                              Markdown (.md)
                            </SelectItem>
                            <SelectItem value="plaintext">
                              Plain Text (.txt)
                            </SelectItem>
                            <SelectItem value="html">HTML (.html)</SelectItem>
                            <SelectItem value="json">JSON (.json)</SelectItem>
                            <SelectItem value="pdf">PDF (.pdf)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <button
                        onClick={handleExport}
                        className="w-full btn-notion"
                      >
                        Download
                      </button>
                    </div>
                  </DialogContent>
                </Dialog>

                {/* Downloads a readable JSON file, and says so. It was
                    labelled "encrypted", which it has never been: the notes
                    are decrypted in memory and `createBackup` is a
                    JSON.stringify over them, so the file lands in Downloads in
                    clear text. Saying otherwise is the worst kind of wrong in
                    an app built on the content being unreadable at rest —
                    someone leaves it in a shared folder believing it is sealed.
                    The format is left alone, because a readable export is
                    useful and people have these files already; only the claim
                    is corrected. The cloud backup beside it is the encrypted
                    one. */}
                <button
                  onClick={handleBackup}
                  disabled={isBackingUp}
                  className="btn-notion-secondary shrink-0 btn-notion-sm"
                  aria-label="Download a readable JSON copy of your notes"
                  title="Downloads a readable JSON file, not an encrypted one"
                >
                  {isBackingUp ? (
                    <Spinner className="sm:mr-2" />
                  ) : (
                    <Archive className="w-4 h-4 sm:mr-2" />
                  )}
                  <span className="hidden sm:inline">Backup</span>
                </button>

                {/* Cloud backup — only offered when the server has S3 set up */}
                {backupStatus.data?.configured && (
                  <Dialog
                    open={showCloudBackups}
                    onOpenChange={setShowCloudBackups}
                  >
                    <DialogTrigger asChild>
                      <button
                        className="btn-notion-secondary shrink-0 btn-notion-sm"
                        aria-label="Cloud backups"
                      >
                        <Cloud className="w-4 h-4 sm:mr-2" />
                        <span className="hidden sm:inline">Cloud</span>
                      </button>
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-lg">
                      <DialogHeader>
                        <DialogTitle>Cloud backup</DialogTitle>
                        <DialogDescription>
                          Archives are encrypted in this browser before upload.
                          Only this device's key can read them back — if you
                          lose it, the backup cannot be recovered.
                        </DialogDescription>
                      </DialogHeader>

                      <div className="space-y-4">
                        {/* Said before the button, not after: a backup that
                            cannot be read is the thing worth knowing, and it
                            is invisible until someone needs it. */}
                        {(() => {
                          const health = describeBackupHealth({
                            lastBackupAt: journal.lastBackupAt,
                            lastVerified: journal.lastVerified,
                            now: Date.now(),
                          });
                          return (
                            <p
                              className={`text-sm ${
                                health.tone === "broken"
                                  ? "text-destructive"
                                  : health.tone === "stale"
                                    ? "text-foreground"
                                    : "text-muted-foreground"
                              }`}
                            >
                              {health.message}
                              {health.tone !== "broken" &&
                                " Backups are taken automatically once a day."}
                            </p>
                          );
                        })()}

                        <button
                          onClick={handleCloudBackup}
                          disabled={isBackingUp}
                          className="w-full btn-notion"
                        >
                          {isBackingUp ? (
                            <Spinner className="mr-2" />
                          ) : (
                            <Cloud className="w-4 h-4 mr-2" />
                          )}
                          Back up now
                        </button>

                        <div>
                          <h3 className="text-sm font-semibold mb-2">
                            Previous backups
                          </h3>
                          <CloudBackupList
                            backups={cloudBackups.data}
                            isLoading={cloudBackups.isLoading}
                            isError={cloudBackups.isError}
                            restoringId={restoringId}
                            onRestore={handleRestore}
                            onRetry={() => void cloudBackups.refetch()}
                          />
                        </div>
                      </div>
                    </DialogContent>
                  </Dialog>
                )}

                {/* What a restore would do, before it does any of it. */}
                <Dialog
                  open={pendingRestore !== null}
                  onOpenChange={open => !open && setPendingRestore(null)}
                >
                  <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                      <DialogTitle>Restore this backup?</DialogTitle>
                      <DialogDescription>
                        {pendingRestore
                          ? `Taken ${new Date(
                              pendingRestore.archive.exportDate
                            ).toLocaleString()}.`
                          : null}
                      </DialogDescription>
                    </DialogHeader>

                    {pendingRestore && (
                      <div className="space-y-4 text-sm">
                        <ul className="space-y-1">
                          <li>
                            <strong>{pendingRestore.plan.notes.added}</strong>{" "}
                            notes brought back that are not in this browser
                          </li>
                          <li>
                            <strong>
                              {pendingRestore.plan.notes.replaced}
                            </strong>{" "}
                            replaced with the backup&apos;s version
                          </li>
                          <li>
                            <strong>
                              {pendingRestore.plan.notes.identical}
                            </strong>{" "}
                            already identical, left alone
                          </li>
                          <li>
                            <strong>
                              {pendingRestore.plan.notes.untouched}
                            </strong>{" "}
                            in this browser that the backup does not mention,
                            left alone
                          </li>
                        </ul>

                        {pendingRestore.plan.notes.displaced > 0 && (
                          <p className="text-foreground border-l-2 border-primary pl-3">
                            <strong>
                              {pendingRestore.plan.notes.displaced}
                            </strong>{" "}
                            {pendingRestore.plan.notes.displaced === 1
                              ? "note has"
                              : "notes have"}{" "}
                            been edited since this backup was taken. The
                            backup&apos;s older version goes back under the
                            original name, and what you wrote since is kept
                            beside it as a separate note — nothing is thrown
                            away.
                          </p>
                        )}

                        {pendingRestore.plan.deletedNotes.displaced > 0 && (
                          <p className="text-foreground border-l-2 border-primary pl-3">
                            <strong>
                              {pendingRestore.plan.deletedNotes.displaced}
                            </strong>{" "}
                            {pendingRestore.plan.deletedNotes.displaced === 1
                              ? "note in the bin has"
                              : "notes in the bin have"}{" "}
                            been deleted again since this backup was taken. The
                            backup&apos;s older version of each goes back into
                            the bin, and what was there since is kept alongside
                            it as a separate entry — nothing is thrown away.
                          </p>
                        )}

                        {(pendingRestore.plan.notes.elsewhere > 0 ||
                          pendingRestore.plan.deletedNotes.elsewhere > 0) && (
                          <p className="text-muted-foreground">
                            {pendingRestore.plan.notes.elsewhere +
                              pendingRestore.plan.deletedNotes.elsewhere}{" "}
                            {pendingRestore.plan.notes.elsewhere +
                              pendingRestore.plan.deletedNotes.elsewhere ===
                            1
                              ? "note has"
                              : "notes have"}{" "}
                            moved between the bin and this browser&apos;s notes
                            since this backup was taken, so restoring it would
                            put the same note in both places at once — left
                            exactly where it is now instead.
                          </p>
                        )}

                        {!planChangesAnything(pendingRestore.plan.notes) &&
                          !planChangesAnything(
                            pendingRestore.plan.deletedNotes
                          ) && (
                            <p className="text-muted-foreground">
                              This backup matches what is already here.
                              Restoring it would change nothing.
                            </p>
                          )}

                        <div className="flex gap-2 justify-end">
                          <Button
                            variant="outline"
                            onClick={() => setPendingRestore(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            onClick={confirmRestore}
                            disabled={
                              restoringId !== null ||
                              (!planChangesAnything(
                                pendingRestore.plan.notes
                              ) &&
                                !planChangesAnything(
                                  pendingRestore.plan.deletedNotes
                                ))
                            }
                          >
                            {restoringId ? <Spinner /> : "Restore"}
                          </Button>
                        </div>
                      </div>
                    )}
                  </DialogContent>
                </Dialog>
              </>
            )}

            {/* Demo countdown, so the limit is visible rather than a surprise */}
            {!isAuthenticated && !localOnly && demoRemaining > 0 && (
              <>
                <span
                  className="flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded-md bg-primary/10 text-primary"
                  title="Time left in your demo"
                >
                  <Clock className="w-3.5 h-3.5" />
                  Demo {formatTimeRemaining(demoRemaining)}
                </span>
                {/* Only where there is a server to sign in to. A deployment
                    with no API answers this button with the login page's own
                    "there is no server here", which is a round trip to a dead
                    end from inside a session that was working. */}
                {!serverUnreachable && (
                  <button
                    onClick={handleDemoSignIn}
                    className="btn-notion btn-notion-sm"
                    aria-label="Sign in to keep your notes"
                  >
                    Sign In
                  </button>
                )}
              </>
            )}

            {/* Local-only mode has no countdown to show, but it does have
                something worth saying: these notes are in this browser and
                nowhere else, so clearing site data is deleting them. */}
            {localOnly && !isAuthenticated && (
              <>
                <span
                  className="flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded-md bg-muted text-muted-foreground"
                  title={
                    serverAnswered
                      ? "Your notes are encrypted and kept in this browser. Sign in to sync them."
                      : "This deployment has no server. Your notes are encrypted and kept in this browser only — export anything you want to keep."
                  }
                >
                  <CloudOff className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">On this device</span>
                </span>

                {/* Appears the moment the API starts answering, which is the
                    only way out of a mode that was entered because it did
                    not. Signing in retires the mode and keeps the notes. */}
                {serverAnswered && (
                  <button
                    onClick={handleDemoSignIn}
                    className="btn-notion btn-notion-sm"
                    aria-label="Sign in to sync your notes"
                  >
                    Sign In
                  </button>
                )}
              </>
            )}

            {/* Notes other people have shared, and invitations to answer */}
            {isAuthenticated && (
              <button
                onClick={() => navigate("/shared-with-me")}
                className="btn-notion-secondary shrink-0 btn-notion-sm relative"
                aria-label={
                  invitationCount > 0
                    ? `Shared with you, ${invitationCount} invitation${invitationCount === 1 ? "" : "s"} waiting`
                    : "Shared with you"
                }
                title="Shared with you"
              >
                <Users className="w-4 h-4 sm:mr-2" />
                <span className="hidden sm:inline">Shared</span>
                {invitationCount > 0 && (
                  <span className="ml-1 rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-accent-foreground">
                    {invitationCount}
                  </span>
                )}
              </button>
            )}

            {/* Security, where two-step verification is set up */}
            {isAuthenticated && (
              <button
                onClick={() => setShowSecurity(true)}
                className="btn-notion-secondary shrink-0 btn-notion-sm"
                aria-label="Security settings"
                title="Security"
              >
                <ShieldCheck className="w-4 h-4 sm:mr-2" />
                <span className="hidden sm:inline">Security</span>
              </button>
            )}

            {/* Whether the notes on this device are actually on the server */}
            {isAuthenticated && <SyncIndicator sync={sync} onRetry={syncNow} />}

            {/* Account, where the account can be deleted */}
            {isAuthenticated && (
              <button
                onClick={() => setShowAccount(true)}
                className="btn-notion-secondary shrink-0 btn-notion-sm"
                aria-label="Account settings"
                title="Account"
              >
                <UserRound className="w-4 h-4 sm:mr-2" />
                <span className="hidden sm:inline">Account</span>
              </button>
            )}

            {/* Sign Out */}
            {isAuthenticated && (
              <button
                onClick={handleSignOut}
                disabled={isSigningOut}
                className="btn-notion-secondary shrink-0 btn-notion-sm"
                aria-label="Sign out and return to home page"
                title="Sign out"
              >
                {isSigningOut ? (
                  <Spinner className="sm:mr-2" />
                ) : (
                  <LogOut className="w-4 h-4 sm:mr-2" />
                )}
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>

          {/* Both versions of a note were kept — where the other one went */}
          <ConflictNotice count={conflicts} onDismiss={dismissConflicts} />

          {/* Notes the server holds that this browser has no key for */}
          <UnreadableNotice count={unreadable} />

          {/* Note Info */}
          {currentNote && (
            <div className="flex items-center justify-between text-xs text-muted-foreground px-2">
              <div className="flex gap-4">
                <span>
                  Created:{" "}
                  {new Date(currentNote.createdAt).toLocaleDateString()}
                </span>
                <span>
                  Updated:{" "}
                  {new Date(currentNote.updatedAt).toLocaleDateString()}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {encryptionKey && (
                  <div className="flex items-center gap-1 text-accent">
                    <Lock className="w-3 h-3" />
                    <span>Encrypted</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Editor Area or Recently Deleted */}
        {showRecentlyDeleted ? (
          <div className="flex-1 flex overflow-hidden p-2 sm:p-4">
            <div
              id="main-content"
              role="main"
              tabIndex={-1}
              className="flex-1 min-w-0 bg-card rounded-lg border border-border/50 overflow-hidden flex flex-col focus:outline-none"
            >
              <div className="p-4 border-b border-border/50 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">
                    Recently Deleted
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Notes are automatically deleted after 30 days
                  </p>
                </div>
                <Button
                  variant="ghost"
                  onClick={() => setShowRecentlyDeleted(false)}
                  aria-label="Close Recently Deleted"
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
              <RecentlyDeleted
                deletedNotes={deletedNotes}
                onRestore={restoreDeletedNote}
                onPermanentlyDelete={permanentlyDelete}
              />
            </div>
          </div>
        ) : (
          // Editor and the AI/voice column. Side by side needs roughly 1024px
          // to leave the editor a usable width, so below lg they stack and the
          // whole area scrolls instead of being clipped.
          <div
            id="main-content"
            role="main"
            tabIndex={-1}
            className="flex-1 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden gap-4 p-2 sm:p-4 focus:outline-none"
          >
            {/* Main Editor */}
            <div className="flex-1 min-w-0 flex flex-col min-h-[max(60vh,24rem)] lg:min-h-0">
              {currentNote ? (
                <>
                  <Input
                    value={currentNote.title}
                    onChange={e => updateCurrentNote({ title: e.target.value })}
                    placeholder="Note title…"
                    variant="notion"
                    className="mb-3 text-2xl font-bold"
                  />
                  <RichTextEditor
                    noteId={currentNote.id}
                    onSelectionChange={(text, range) => {
                      setSelectedText(text);
                      cursorRange.current = range;
                    }}
                    content={currentNote.content}
                    onChange={content => updateCurrentNote({ content })}
                    placeholder="Start typing your note…"
                    onShowVersionHistory={() => setShowVersionHistory(true)}
                    onShowShare={() => setShowShare(true)}
                  />
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center bg-card rounded-lg border border-border/50">
                  <div className="text-center space-y-4">
                    <FileText className="w-12 h-12 text-muted-foreground mx-auto opacity-50" />
                    <div>
                      <p className="text-foreground font-medium">
                        No note selected
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Create a new note or select one from the sidebar
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right Sidebar with AI and Voice. Full width when stacked; the
                fixed 320px only applies once there is room beside the editor.

                Signed in only. Every card here calls an `ai.*` procedure, and
                those are protected — a demo visitor pressing any of the
                buttons got a 401, which the global handler turns into a trip
                to the login page. Offering a control that cannot work and
                ejects you for trying is worse than not offering it. The column
                itself goes too, rather than leaving a 320px gutter. */}
            {currentNote && isAuthenticated && (
              <div className="w-full lg:w-80 shrink-0 flex flex-col gap-4 lg:overflow-y-auto">
                <AIChatBox
                  noteContent={currentNote.content}
                  selectedText={selectedText}
                  onInsert={handleAIInsert}
                />
                <VoiceMemo
                  noteId={currentNote.id}
                  onTranscription={handleVoiceTranscription}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Version History Modal */}
      <Dialog
        open={showVersionHistory && !!currentNote}
        onOpenChange={open => !open && setShowVersionHistory(false)}
      >
        <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-4xl h-5/6 flex flex-col bg-background border-border">
          <DialogHeader>
            <DialogTitle className="text-foreground">
              Version History
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-hidden">
            {currentNote && (
              <VersionHistory
                noteId={currentNote.id}
                encryptionKey={encryptionKey}
                onRestore={async () => {
                  await loadNote(currentNote.id);
                  setShowVersionHistory(false);
                  toast.success("Note restored to previous version");
                }}
                onClose={() => setShowVersionHistory(false)}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Share Modal */}
      {showShare && currentNote && (
        <ShareModal
          noteId={currentNote.id}
          noteTitle={noteTitle(currentNote.title, "Untitled Note")}
          noteContent={currentNote.content}
          onClose={() => setShowShare(false)}
        />
      )}

      {/* Shortcuts Modal */}
      <ShortcutsModal
        isOpen={showShortcuts}
        onClose={() => setShowShortcuts(false)}
      />

      <CommandPalette
        isOpen={showCommandPalette}
        onClose={() => setShowCommandPalette(false)}
        commands={commandPaletteActions}
      />

      {/* Templates. Only mounted while open — its AI drafting panel calls a
          protected procedure, and mounting it permanently would put that query
          on every render of the workspace. */}
      {showTemplates && (
        <TemplateSelector
          isOpen={showTemplates}
          onClose={() => setShowTemplates(false)}
          onSelectTemplate={(template, customName) => {
            void applyTemplate(template, customName);
          }}
        />
      )}

      {/* Demo ran out — sign in, or back to the landing page. Where there is
          no server, signing in is not on offer and carrying on locally is. */}
      <DemoExpiredDialog
        open={demoExpired && !isAuthenticated && !localOnly}
        canSignIn={!serverUnreachable}
        onSignIn={handleDemoSignIn}
        onContinueLocally={handleContinueLocally}
        onGoHome={handleDemoGoHome}
      />

      {/* Both only mounted when open: each opens with a protected query, and a
          401 from one sends the browser to the login page. */}
      {showAccount && isAuthenticated && (
        <AccountSettings
          open={showAccount}
          onOpenChange={setShowAccount}
          getNotes={getAllNotesForExport}
          folders={folders}
        />
      )}

      {showSecurity && isAuthenticated && (
        <TwoFactorSettings open={showSecurity} onOpenChange={setShowSecurity} />
      )}
    </div>
  );
}
