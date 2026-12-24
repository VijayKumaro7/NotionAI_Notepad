import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import {
  getNoteVersions,
  readVersionContent,
  restoreNoteVersion,
} from "@/lib/storage";
import { NoteVersion } from "@/lib/storage";
import { formatDistanceToNow } from "date-fns";
import { Clock, RotateCcw } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { noteTitle } from "@/lib/noteTitle";

interface VersionHistoryProps {
  noteId: string;
  /**
   * Needed to read a version back and to re-encrypt on restore.
   *
   * Without it restoreNoteVersion took the branch that leaves content as-is —
   * which for an encrypted note is the ciphertext — and then saved it with
   * isEncrypted: false. Restoring a version corrupted the note into base64
   * gibberish and dropped it out of encryption at the same time.
   */
  encryptionKey?: CryptoKey | null;
  onRestore?: (version: NoteVersion) => void;
  onClose?: () => void;
}

export default function VersionHistory({
  noteId,
  encryptionKey,
  onRestore,
  onClose,
}: VersionHistoryProps) {
  const [versions, setVersions] = useState<NoteVersion[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<NoteVersion | null>(
    null
  );
  const [previewContent, setPreviewContent] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [restoring, setRestoring] = useState(false);
  // Whether the selected version can be read here. An unreadable one must not
  // offer a restore button: restoring it is refused, so the button would do
  // nothing but look broken.
  const [readable, setReadable] = useState(true);

  // Which version the preview is for. Opening one takes a decryption, so a
  // slower earlier click can finish after a later one and, unchecked, paint its
  // text beside the version that is actually selected — the one Restore acts on.
  const previewing = useRef<string | null>(null);

  useEffect(() => {
    loadVersions();
  }, [noteId]);

  // The note the list on screen was asked for. The id can change while the
  // dialog is up, and an earlier note's list that lands late must not replace
  // the current one's — Restore would then pair its versions with this note.
  const listFor = useRef(noteId);

  const loadVersions = async () => {
    listFor.current = noteId;
    setVersions([]);
    setSelectedVersion(null);
    previewing.current = null;
    try {
      setLoading(true);
      const versionsList = await getNoteVersions(
        noteId,
        encryptionKey ?? undefined
      );
      if (listFor.current !== noteId) return;
      setVersions(versionsList);
      if (versionsList.length > 0) {
        setSelectedVersion(versionsList[0]);
        await showPreview(versionsList[0]);
      }
    } catch (error) {
      console.error("Failed to load versions:", error);
    } finally {
      if (listFor.current === noteId) setLoading(false);
    }
  };

  /**
   * Snapshots are ciphertext now, so the preview has to open one rather than
   * print `version.content` — which would show a screenful of base64 and look
   * like the note had been corrupted.
   */
  const showPreview = async (version: NoteVersion) => {
    previewing.current = version.id;
    const content = await readVersionContent(
      version,
      encryptionKey ?? undefined
    );
    if (previewing.current !== version.id) return;

    setPreviewContent(
      content ??
        "This version was written in another browser and cannot be read here."
    );
    setReadable(content !== null);
  };

  const handleSelectVersion = async (version: NoteVersion) => {
    setSelectedVersion(version);
    await showPreview(version);
  };

  const handleRestore = async () => {
    if (!selectedVersion) return;

    try {
      setRestoring(true);
      const restoredNote = await restoreNoteVersion(
        noteId,
        selectedVersion.id,
        encryptionKey ?? undefined
      );
      if (!restoredNote) {
        toast.error("That version could not be restored.");
      } else if (onRestore) {
        onRestore(selectedVersion);
      }
    } catch (error) {
      console.error("Failed to restore version:", error);
      toast.error("Could not restore that version. The note is unchanged.");
    } finally {
      setRestoring(false);
    }
  };

  const getChangeTypeLabel = (changeType?: string) => {
    switch (changeType) {
      case "auto-save":
        return "Auto-saved";
      case "restore":
        return "Restored";
      case "edit":
      default:
        return "Edited";
    }
  };

  const getChangeTypeColor = (changeType?: string) => {
    switch (changeType) {
      case "auto-save":
        return "bg-muted text-foreground";
      case "restore":
        return "bg-accent/15 text-accent";
      case "edit":
      default:
        return "bg-primary/10 text-primary";
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Spinner className="size-8 text-primary" />
      </div>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row h-full bg-background">
      {/* Version List */}
      <div className="w-full max-h-[35%] shrink-0 border-b sm:border-b-0 sm:max-h-none sm:w-1/3 sm:border-r border-border overflow-y-auto overscroll-contain">
        <div className="p-4 border-b border-border">
          <h3 className="text-lg font-semibold text-foreground hidden sm:flex items-center gap-2">
            <Clock className="w-5 h-5" />
            Version History
          </h3>
          <p className="text-sm text-muted-foreground mt-1">
            {versions.length} version{versions.length !== 1 ? "s" : ""}
          </p>
        </div>

        <div className="divide-y divide-border">
          {versions.length === 0 ? (
            <div className="p-4 text-center text-muted-foreground">
              No versions yet
            </div>
          ) : (
            versions.map(version => (
              <button
                key={version.id}
                onClick={() => handleSelectVersion(version)}
                disabled={restoring}
                className={`w-full text-left p-4 hover:bg-muted transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  selectedVersion?.id === version.id
                    ? "bg-muted border-l-4 border-primary"
                    : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-foreground truncate">
                      v{version.versionNumber}
                    </p>
                    <p className="text-sm text-muted-foreground mt-1">
                      {formatDistanceToNow(version.createdAt, {
                        addSuffix: true,
                      })}
                    </p>
                  </div>
                  <span
                    className={`text-xs px-2 py-1 rounded-full whitespace-nowrap ${getChangeTypeColor(
                      version.changeType
                    )}`}
                  >
                    {getChangeTypeLabel(version.changeType)}
                  </span>
                </div>
                <p
                  className="text-xs text-muted-foreground mt-2 truncate"
                  title={noteTitle(version.title)}
                >
                  {noteTitle(version.title)}
                </p>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Preview & Actions */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {selectedVersion ? (
          <>
            {/* Preview Content */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4">
              {/* Preview Header */}
              <div className="pb-4 mb-4 border-b border-border">
                <h4 className="text-lg font-semibold text-foreground break-words">
                  {noteTitle(selectedVersion.title)}
                </h4>
                <p className="text-sm text-muted-foreground mt-1">
                  Version {selectedVersion.versionNumber} •{" "}
                  {formatDistanceToNow(selectedVersion.createdAt, {
                    addSuffix: true,
                  })}
                </p>
              </div>

              <div className="prose prose-sm dark:prose-invert max-w-none">
                <div className="bg-muted rounded-lg p-4 text-muted-foreground whitespace-pre-wrap break-words text-sm">
                  {previewContent || "No content"}
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="p-2 sm:p-4 border-t border-border flex gap-2">
              <button
                onClick={handleRestore}
                disabled={restoring || !readable}
                className="flex-1 min-w-0 flex items-center justify-center gap-2 px-3 sm:px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                {restoring ? "Restoring…" : "Restore This Version"}
              </button>
              {onClose && (
                <button
                  onClick={onClose}
                  className="px-4 py-2 border border-border text-foreground rounded-lg hover:bg-muted transition-colors"
                >
                  Close
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="flex items-center justify-center h-full text-muted-foreground">
            <p>Select a version to preview</p>
          </div>
        )}
      </div>
    </div>
  );
}
