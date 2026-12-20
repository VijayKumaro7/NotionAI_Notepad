import { useState } from "react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Copy, Link2, Trash2, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { copyToClipboard } from "@/lib/clipboard";

type GrantableRole = "editor" | "viewer";

interface CollaboratorsPanelProps {
  /** The browser-side note id; the server maps it to its own record. */
  clientId: string;
  noteTitle: string;
  noteContent: string;
}

const ROLE_HINT: Record<GrantableRole, string> = {
  editor: "Can edit the note with you",
  viewer: "Can read the note, but not change it",
};

/**
 * A list that failed to load must not read as an empty one. For share links
 * that is the worse way round: a link that is live but not shown is one the
 * owner cannot see to revoke.
 */
function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <p className="text-sm text-muted-foreground">
      Could not load {what}. This is not the same as there being none.{" "}
      <button className="underline" onClick={onRetry}>
        Try again
      </button>
    </p>
  );
}

/**
 * People and links for one note.
 *
 * A private note is end-to-end encrypted and unreadable by the server, so it
 * cannot be collaborated on until it is published. That is an explicit,
 * stated step rather than something that happens quietly on first share.
 */
export function CollaboratorsPanel({
  clientId,
  noteTitle,
  noteContent,
}: CollaboratorsPanelProps) {
  const utils = trpc.useUtils();
  // These are protected procedures, and a 401 from any query trips the global
  // unauthorized handler, which would send a demo visitor to the login page.
  const { isAuthenticated } = useAuth();
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<GrantableRole>("editor");
  const [linkRole, setLinkRole] = useState<GrantableRole>("viewer");

  const status = trpc.collaboration.status.useQuery(
    { clientId },
    { retry: false, enabled: isAuthenticated }
  );
  const noteId = status.data?.published ? status.data.noteId : null;

  const collaborators = trpc.collaboration.collaborators.useQuery(
    { noteId: noteId ?? 0 },
    { enabled: noteId !== null, retry: false }
  );
  const links = trpc.collaboration.links.useQuery(
    { noteId: noteId ?? 0 },
    { enabled: noteId !== null, retry: false }
  );
  const invitations = trpc.collaboration.invitations.useQuery(
    { noteId: noteId ?? 0 },
    { enabled: noteId !== null, retry: false }
  );

  const refresh = async () => {
    await Promise.all([
      utils.collaboration.status.invalidate({ clientId }),
      noteId === null
        ? Promise.resolve()
        : utils.collaboration.collaborators.invalidate({ noteId }),
      noteId === null
        ? Promise.resolve()
        : utils.collaboration.links.invalidate({ noteId }),
      noteId === null
        ? Promise.resolve()
        : utils.collaboration.invitations.invalidate({ noteId }),
    ]);
  };

  const showError = (error: unknown) =>
    toast.error(
      error instanceof Error
        ? error.message
        : "Unable to complete that. Check your connection and try again."
    );

  const publish = trpc.collaboration.publish.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success("Note published for collaboration");
    },
    onError: showError,
  });

  const invite = trpc.collaboration.invite.useMutation({
    onSuccess: async (_data, variables) => {
      // The address that was sent, not whatever the box holds by the time the
      // reply lands: the owner may already be typing the next one.
      const address = variables.email;
      setInviteEmail(current => (current.trim() === address ? "" : current));
      await refresh();
      // The same words whether or not that address has an account: the server
      // does not say, so neither can this.
      toast.success(`Invitation sent to ${address}`);
    },
    onError: showError,
  });

  const cancelInvitation = trpc.collaboration.cancelInvitation.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success("Invitation cancelled");
    },
    onError: showError,
  });

  const setRole = trpc.collaboration.setRole.useMutation({
    onSuccess: refresh,
    onError: showError,
  });

  const removeCollaborator = trpc.collaboration.removeCollaborator.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success("Collaborator removed");
    },
    onError: showError,
  });

  const createLink = trpc.collaboration.createLink.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success("Share link created");
    },
    onError: showError,
  });

  const revokeLink = trpc.collaboration.revokeLink.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success("Link revoked");
    },
    onError: showError,
  });

  const copyLink = async (token: string) => {
    const ok = await copyToClipboard(
      `${window.location.origin}/shared/${token}`
    );
    if (ok) toast.success("Link copied to clipboard");
    else toast.error("Could not copy — select the link and copy it manually.");
  };

  if (!isAuthenticated) {
    return (
      <div className="bg-card/50 rounded-lg border border-border/50 p-4 text-sm text-muted-foreground">
        Sharing needs an account. Sign in to share this note with other people.
      </div>
    );
  }

  if (status.isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
        <Spinner /> Checking sharing status…
      </div>
    );
  }

  // Signed-out or offline: sharing needs the server.
  if (status.isError) {
    return (
      <div className="bg-card/50 rounded-lg border border-border/50 p-4 text-sm text-muted-foreground">
        Sharing needs an account. Sign in to share this note with other people.
      </div>
    );
  }

  if (!status.data?.published) {
    return (
      <div className="bg-card/50 rounded-lg border border-border/50 p-4 space-y-3">
        <h3 className="text-sm font-medium text-foreground flex items-center gap-2">
          <Users className="w-4 h-4 text-accent" />
          Collaborate with others
        </h3>
        <p className="text-sm text-muted-foreground">
          This note is encrypted on your device, so no one else can open it yet.
          Publishing stores a copy the people you invite can read and edit
          together in real time.
        </p>
        <button
          onClick={() =>
            publish.mutate({
              clientId,
              title: noteTitle,
              content: noteContent,
            })
          }
          disabled={publish.isPending}
          className="btn-notion"
        >
          {publish.isPending ? (
            <Spinner className="mr-2" />
          ) : (
            <Users className="w-4 h-4 mr-2" />
          )}
          Publish for collaboration
        </button>
      </div>
    );
  }

  // Capture the narrowed id: reading status.data inside a callback widens it
  // back to possibly-undefined.
  const publishedNoteId = status.data.noteId;
  const people = collaborators.data ?? [];
  const pending = invitations.data ?? [];

  return (
    <div className="space-y-4">
      {/* Invite */}
      <div className="bg-card/50 rounded-lg border border-border/50 p-4 space-y-3">
        <h3 className="text-sm font-medium text-foreground flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-accent" />
          Invite someone
        </h3>
        <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
          <div className="flex-1">
            <label
              htmlFor="invite-email"
              className="text-sm font-medium text-foreground block mb-2"
            >
              Email address
            </label>
            <Input
              id="invite-email"
              type="email"
              value={inviteEmail}
              onChange={e => setInviteEmail(e.target.value)}
              placeholder="person@example.com"
              variant="notion"
            />
          </div>
          <Select
            value={inviteRole}
            onValueChange={value => setInviteRole(value as GrantableRole)}
          >
            <SelectTrigger
              variant="notion"
              className="sm:w-36"
              aria-label="Role"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-card border-border">
              <SelectItem value="editor">Editor</SelectItem>
              <SelectItem value="viewer">Viewer</SelectItem>
            </SelectContent>
          </Select>
          <button
            onClick={() =>
              invite.mutate({
                noteId: publishedNoteId,
                email: inviteEmail.trim(),
                role: inviteRole,
              })
            }
            disabled={!inviteEmail.trim() || invite.isPending}
            className="btn-notion"
          >
            {invite.isPending ? <Spinner className="mr-2" /> : null}
            Invite
          </button>
        </div>
        <p className="text-xs text-muted-foreground">{ROLE_HINT[inviteRole]}</p>
        <p className="text-xs text-muted-foreground">
          They get access once they sign in with this address and accept the
          invitation. Nothing is shared before then.
        </p>
      </div>

      {/* Invitations nobody has answered yet. A list that failed to load is not
          an empty one: hiding it leaves an invitation the owner can no longer
          see, and so cannot withdraw. */}
      {invitations.isError && (
        <LoadFailed
          what="the invitations waiting for a reply"
          onRetry={() => void invitations.refetch()}
        />
      )}
      {pending.length > 0 && (
        <div>
          <h3 className="text-sm font-medium text-foreground mb-3">
            Waiting for a reply ({pending.length})
          </h3>
          <div className="space-y-2">
            {pending.map(invitation => (
              <div
                key={invitation.id}
                className="bg-card/50 rounded-lg border border-border/50 p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate">
                    {invitation.email}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {invitation.role === "editor" ? "Editor" : "Viewer"} ·
                    expires{" "}
                    {new Date(invitation.expiresAt).toLocaleDateString()}
                  </p>
                </div>
                <button
                  className="btn-notion-secondary btn-notion-sm"
                  aria-label={`Cancel invitation for ${invitation.email}`}
                  onClick={() =>
                    cancelInvitation.mutate({
                      noteId: publishedNoteId,
                      invitationId: invitation.id,
                    })
                  }
                  disabled={cancelInvitation.isPending}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* People with access */}
      <div>
        <h3 className="text-sm font-medium text-foreground mb-3">
          People with access
          {collaborators.isLoading || collaborators.isError
            ? ""
            : ` (${people.length})`}
        </h3>
        {collaborators.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> Loading…
          </div>
        ) : collaborators.isError ? (
          <LoadFailed
            what="who has access"
            onRetry={() => void collaborators.refetch()}
          />
        ) : (
          <div className="space-y-2">
            {people.map(person => (
              <div
                key={person.userId}
                className="bg-card/50 rounded-lg border border-border/50 p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate">
                    {person.name || person.email}
                  </p>
                  {person.name && person.email && (
                    <p className="text-xs text-muted-foreground truncate">
                      {person.email}
                    </p>
                  )}
                </div>

                {person.role === "owner" ? (
                  <span className="text-xs font-medium text-muted-foreground px-2 py-1">
                    Owner
                  </span>
                ) : (
                  <div className="flex items-center gap-2">
                    <Select
                      value={person.role}
                      onValueChange={value =>
                        setRole.mutate({
                          noteId: publishedNoteId,
                          userId: person.userId,
                          role: value as GrantableRole,
                        })
                      }
                    >
                      <SelectTrigger
                        variant="notion"
                        className="h-8 w-28"
                        aria-label={`Role for ${person.name || person.email}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border">
                        <SelectItem value="editor">Editor</SelectItem>
                        <SelectItem value="viewer">Viewer</SelectItem>
                      </SelectContent>
                    </Select>
                    <button
                      className="btn-notion-secondary btn-notion-sm"
                      aria-label={`Remove ${person.name || person.email}`}
                      onClick={() =>
                        removeCollaborator.mutate({
                          noteId: publishedNoteId,
                          userId: person.userId,
                        })
                      }
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Links */}
      <div className="bg-card/50 rounded-lg border border-border/50 p-4 space-y-3">
        <h3 className="text-sm font-medium text-foreground flex items-center gap-2">
          <Link2 className="w-4 h-4 text-accent" />
          Share links
        </h3>
        <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
          <Select
            value={linkRole}
            onValueChange={value => setLinkRole(value as GrantableRole)}
          >
            <SelectTrigger
              variant="notion"
              className="sm:w-36"
              aria-label="Link role"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-card border-border">
              <SelectItem value="viewer">Viewer</SelectItem>
              <SelectItem value="editor">Editor</SelectItem>
            </SelectContent>
          </Select>
          <button
            onClick={() =>
              createLink.mutate({
                noteId: publishedNoteId,
                role: linkRole,
                expiresInDays: 30,
              })
            }
            disabled={createLink.isPending}
            className="btn-notion"
          >
            {createLink.isPending ? <Spinner className="mr-2" /> : null}
            Create link
          </button>
        </div>

        {links.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> Loading…
          </div>
        ) : links.isError ? (
          <LoadFailed
            what="the share links"
            onRetry={() => void links.refetch()}
          />
        ) : (links.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No active links.</p>
        ) : (
          <div className="space-y-2">
            {(links.data ?? []).map(link => (
              <div
                key={link.token}
                className="flex items-center justify-between gap-2 bg-background rounded p-2"
              >
                <div className="min-w-0">
                  <code className="text-xs font-mono text-foreground/70 truncate block">
                    /shared/{link.token.slice(0, 12)}…
                  </code>
                  <span className="text-xs text-muted-foreground capitalize">
                    {link.role}
                    {link.expiresAt
                      ? ` • expires ${new Date(link.expiresAt).toLocaleDateString()}`
                      : " • no expiry"}
                  </span>
                </div>
                <div className="flex gap-1">
                  <button
                    className="btn-notion-secondary btn-notion-sm"
                    aria-label="Copy link"
                    onClick={() => copyLink(link.token)}
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    className="btn-notion-secondary btn-notion-sm"
                    aria-label="Revoke link"
                    onClick={() =>
                      revokeLink.mutate({
                        noteId: publishedNoteId,
                        token: link.token,
                      })
                    }
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
