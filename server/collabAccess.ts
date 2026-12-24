/**
 * The single access check for tRPC and WebSocket. Client-supplied roles are
 * never trusted.
 */

import * as db from "./db";
import {
  CollaboratorRole,
  isShareLinkUsable,
  strongestRole,
} from "./collabPolicy";

export type NoteAccess = {
  noteId: number;
  role: CollaboratorRole;
  ownerId: number;
};

/** The user's role on a published note, or null. */
export async function resolveNoteAccess(
  noteId: number,
  userId: number
): Promise<NoteAccess | null> {
  const note = await db.getNoteById(noteId);
  if (!note || note.deletedAt !== null) return null;

  if (note.userId === userId) {
    return { noteId, role: "owner", ownerId: note.userId };
  }

  const role = await db.getCollaboratorRole(noteId, userId);
  if (!role) return null;

  return { noteId, role, ownerId: note.userId };
}

/** Link access merged with any direct role; the stronger wins. */
export async function resolveShareLinkAccess(
  token: string,
  userId: number | null,
  now: Date = new Date()
): Promise<NoteAccess | null> {
  const link = await db.getShareLinkByToken(token);
  if (!link || !isShareLinkUsable(link, now)) return null;

  const note = await db.getNoteById(link.noteId);
  if (!note || note.deletedAt !== null) return null;

  const direct =
    userId === null ? null : await resolveNoteAccess(link.noteId, userId);

  const role = strongestRole(direct?.role ?? null, link.role);
  if (!role) return null;

  return { noteId: link.noteId, role, ownerId: note.userId };
}

/** Requires manage access; throws. */
export async function requireManageAccess(
  noteId: number,
  userId: number
): Promise<NoteAccess> {
  const access = await resolveNoteAccess(noteId, userId);
  if (!access || access.role !== "owner") {
    throw new Error("FORBIDDEN");
  }
  return access;
}
