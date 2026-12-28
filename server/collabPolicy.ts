/** Pure authorization rules. */

/** Roles in priority order. The note's own userId is the owner. */
export type CollaboratorRole = "owner" | "editor" | "viewer";

export const COLLABORATOR_ROLES: readonly CollaboratorRole[] = [
  "owner",
  "editor",
  "viewer",
];

/** Roles that may be handed to someone else. Ownership is not transferable here. */
export type GrantableRole = Exclude<CollaboratorRole, "owner">;

export const GRANTABLE_ROLES: readonly GrantableRole[] = ["editor", "viewer"];

export function isGrantableRole(value: unknown): value is GrantableRole {
  return value === "editor" || value === "viewer";
}

/** May this role change the document? */
export function canEdit(role: CollaboratorRole | null): boolean {
  return role === "owner" || role === "editor";
}

/** May this role open the document at all? */
export function canView(role: CollaboratorRole | null): boolean {
  return role !== null;
}

/** May this role invite, remove, change roles, or revoke links? */
export function canManage(role: CollaboratorRole | null): boolean {
  return role === "owner";
}

/** `now` is injected for tests. */
export function isShareLinkUsable(
  link: { revokedAt: Date | null; expiresAt: Date | null },
  now: Date = new Date()
): boolean {
  if (link.revokedAt !== null) return false;
  if (link.expiresAt !== null && link.expiresAt.getTime() <= now.getTime()) {
    return false;
  }
  return true;
}

/** The more capable role wins. */
export function strongestRole(
  ...roles: Array<CollaboratorRole | null>
): CollaboratorRole | null {
  let best: CollaboratorRole | null = null;
  for (const role of roles) {
    if (role === "owner") return "owner";
    if (role === "editor") best = "editor";
    else if (role === "viewer" && best === null) best = "viewer";
  }
  return best;
}

export type RoomId = { resource: "note"; id: number };

/** Strict `note:<id>` room ids. */
export function parseRoomId(value: string): RoomId | null {
  const match = /^note:(\d+)$/.exec(value);
  if (!match) return null;

  const id = Number(match[1]);
  if (!Number.isSafeInteger(id) || id <= 0) return null;

  return { resource: "note", id };
}

export function formatRoomId(room: RoomId): string {
  return `${room.resource}:${room.id}`;
}

/** Close codes the socket uses, so client and server agree on the reason. */
export {
  CLOSE_UNAUTHENTICATED,
  CLOSE_FORBIDDEN,
  CLOSE_BAD_ROOM,
} from "@shared/collab";
