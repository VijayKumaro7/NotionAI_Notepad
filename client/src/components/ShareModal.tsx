import React, { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Copy, Trash2, Lock, Eye, MessageSquare, Activity } from "lucide-react";
import { toast } from "sonner";
import { CollaboratorsPanel } from "@/components/CollaboratorsPanel";
import {
  getNoteShares,
  revokeShare,
  getShareActivity,
  PermissionLevel,
  NoteShare,
  ShareActivity,
} from "@/lib/storage";
import { copyToClipboard } from "@/lib/clipboard";

interface ShareModalProps {
  noteId: string;
  noteTitle: string;
  /** Needed to publish the note for collaboration. */
  noteContent: string;
  onClose: () => void;
}

const activityLabels: Record<ShareActivity["type"], string> = {
  created: "Link created",
  revoked: "Link revoked",
  viewed: "Link opened",
  commented: "Comment added",
};

const permissionIcons: Record<PermissionLevel, React.ReactNode> = {
  view: <Eye className="w-4 h-4" />,
  comment: <MessageSquare className="w-4 h-4" />,
  edit: <Lock className="w-4 h-4" />,
};

export default function ShareModal({
  noteId,
  noteTitle,
  noteContent,
  onClose,
}: ShareModalProps) {
  const [shares, setShares] = useState<NoteShare[]>([]);
  const [activity, setActivity] = useState<ShareActivity[]>([]);

  // Every call below takes a moment, and the note can change while it does. A
  // reply is only about the note on screen if this still names it.
  const openNoteId = useRef(noteId);
  openNoteId.current = noteId;

  useEffect(() => {
    setShares([]);
    setActivity([]);
    void loadShares();
  }, [noteId]);

  const loadShares = async () => {
    try {
      const [noteShares, log] = await Promise.all([
        getNoteShares(noteId),
        getShareActivity(noteId),
      ]);
      if (openNoteId.current !== noteId) return;
      setShares(noteShares);
      setActivity(log);
    } catch (error) {
      if (openNoteId.current === noteId) toast.error("Failed to load shares");
    }
  };

  // The log is a convenience read after the action has already happened, so
  // its failure is not the action's, and its reply is only for the note it was
  // asked about.
  const refreshActivity = async () => {
    try {
      const log = await getShareActivity(noteId);
      if (openNoteId.current === noteId) setActivity(log);
    } catch (error) {
      console.error("Failed to refresh sharing activity:", error);
    }
  };

  const handleCopyLink = async (shareToken: string) => {
    const shareUrl = `${window.location.origin}/shared/${shareToken}`;
    const ok = await copyToClipboard(shareUrl);
    if (ok) toast.success("Share link copied to clipboard");
    else toast.error("Could not copy — select the link and copy it manually.");
  };

  const handleRevokeShare = async (shareId: string) => {
    try {
      await revokeShare(shareId);
      setShares(current => current.filter(s => s.id !== shareId));
      toast.success("Share link revoked");
      void refreshActivity();
    } catch (error) {
      toast.error("Failed to revoke share");
    }
  };

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  const isExpired = (share: NoteShare) => {
    return share.expiresAt && share.expiresAt < Date.now();
  };

  return (
    // Radix rather than a hand-rolled overlay: this dialog used to ignore
    // Escape and clicks outside it, leave focus on the button that opened it,
    // and carry no role, so a screen reader announced nothing and a keyboard
    // tabbed straight through to the page behind. All of that comes with the
    // primitive the rest of the app already uses.
    <Dialog open onOpenChange={onClose}>
      {/* sm: prefix required — DialogContent's own sm:max-w-lg would otherwise
          win. Same reason as the template picker. */}
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto overscroll-contain">
        <DialogHeader>
          <DialogTitle className="text-xl">Share Note</DialogTitle>
          <DialogDescription>{noteTitle}</DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          <CollaboratorsPanel
            clientId={noteId}
            noteTitle={noteTitle}
            noteContent={noteContent}
          />

          <div className="h-px bg-border" />

          {/* Links made before sharing moved to the server. They live in this
              browser's storage, so they open nowhere else. */}
          {shares.length > 0 && (
            <div>
              <h3 className="text-sm font-medium text-foreground mb-1">
                Links that only open in this browser ({shares.length})
              </h3>
              <p className="text-xs text-muted-foreground mb-3">
                Nobody else can open these. You can revoke them here.
              </p>
              <div className="space-y-3">
                {shares.map(share => (
                  <div
                    key={share.id}
                    className="bg-card/50 rounded-lg border border-border/50 p-4 flex items-center justify-between hover:border-border transition-colors"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-2">
                        <div className="flex items-center gap-1.5 px-2 py-1 bg-primary/10 rounded text-xs font-medium text-primary">
                          {permissionIcons[share.permission]}
                          <span className="capitalize">{share.permission}</span>
                        </div>
                        {isExpired(share) && (
                          <span className="text-xs font-medium text-destructive bg-destructive/10 px-2 py-1 rounded">
                            Expired
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mb-1">
                        <code className="text-xs bg-background px-2 py-1 rounded font-mono text-foreground/70 flex-1 min-w-0 truncate">
                          {share.shareToken}
                        </code>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleCopyLink(share.shareToken)}
                          aria-label="Copy link"
                          className="hover:bg-primary/10"
                        >
                          <Copy className="w-4 h-4" />
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Created {formatDate(share.createdAt)}
                        {share.expiresAt &&
                          ` • Expires ${formatDate(share.expiresAt)}`}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRevokeShare(share.id)}
                      aria-label="Revoke link"
                      className="text-destructive hover:text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Activity log */}
          {activity.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
                <Activity className="w-4 h-4" />
                Sharing activity
              </h3>
              <ul className="space-y-2 max-h-48 overflow-y-auto overscroll-contain">
                {activity.map(entry => (
                  <li
                    key={entry.id}
                    className="flex items-start justify-between gap-3 text-sm border-b border-border pb-2 last:border-0"
                  >
                    <div className="min-w-0">
                      <span className="text-foreground">
                        {activityLabels[entry.type]}
                      </span>
                      {entry.actor && (
                        <span className="text-muted-foreground">
                          {" "}
                          by {entry.actor}
                        </span>
                      )}
                      {entry.detail && (
                        <p className="text-xs text-muted-foreground truncate">
                          {entry.detail}
                        </p>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground whitespace-nowrap">
                      {formatDate(entry.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Info */}
          <div className="bg-accent/10 rounded-lg border border-accent/20 p-4">
            <p className="text-sm text-foreground">
              <strong>Note:</strong> A note you publish for sharing is stored on
              the server, which can read it. Your private notes stay encrypted.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
