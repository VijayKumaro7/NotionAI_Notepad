import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  InsertNote,
  InsertUser,
  chatConversations,
  chatMessages,
  collaborativeDocuments,
  demoSessions,
  emailAuthTokens,
  noteCollaborators,
  noteInvitations,
  noteShareLinks,
  notes,
  rateLimits,
  securityEvents,
  twoFactorRecoveryCodes,
  userSessions,
  userTwoFactor,
  users,
} from "../drizzle/schema";
import { dbConnection } from "./_core/dbPool";
import { ENV } from "./_core/env";
import { emitAccessChanged } from "./accessEvents";
import type { Bucket, RateLimitRows } from "./rateLimitStore";

let _db: ReturnType<typeof drizzle> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle({ connection: dbConnection(process.env.DATABASE_URL) });
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = "admin";
      updateSet.role = "admin";
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db
    .select()
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);

  return result.length > 0 ? result[0] : undefined;
}

export async function getUserNotes(userId: number) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get notes: database not available");
    return [];
  }
  return db
    .select()
    .from(notes)
    .where(and(eq(notes.userId, userId), isNull(notes.deletedAt)))
    .orderBy(notes.order);
}

export async function createNote(data: InsertNote) {
  const db = await getDb();
  if (!db) {
    throw new Error("Database not available: cannot create note");
  }
  try {
    const result = await db.insert(notes).values(data);
    return (result[0] as { insertId: number }).insertId;
  } catch (error) {
    console.error("[Database] Failed to create note:", error);
    throw error;
  }
}

export async function updateNote(
  noteId: number,
  userId: number,
  patch: Partial<InsertNote>
) {
  const db = await getDb();
  if (!db) {
    throw new Error("Database not available: cannot update note");
  }
  try {
    await db
      .update(notes)
      .set(patch)
      .where(and(eq(notes.id, noteId), eq(notes.userId, userId)));
  } catch (error) {
    console.error("[Database] Failed to update note:", error);
    throw error;
  }
}

export async function upsertNoteByClientId(
  userId: number,
  clientId: string,
  payload: string
) {
  const db = await getDb();
  if (!db) {
    throw new Error("Database not available: cannot sync note");
  }
  try {
    await db
      .insert(notes)
      .values({ userId, clientId, title: "", content: payload })
      .onDuplicateKeyUpdate({
        set: { content: payload, deletedAt: null },
      });
  } catch (error) {
    console.error("[Database] Failed to upsert synced note:", error);
    throw error;
  }
}

export async function softDeleteNoteByClientId(
  userId: number,
  clientId: string,
  clientUpdatedAt?: number
) {
  const db = await getDb();
  if (!db) {
    throw new Error("Database not available: cannot delete synced note");
  }
  try {
    // Explicit updatedAt keeps the deleting device's clock.
    await db
      .update(notes)
      .set({
        deletedAt: new Date(),
        updatedAt: clientUpdatedAt ? new Date(clientUpdatedAt) : new Date(),
      })
      .where(and(eq(notes.userId, userId), eq(notes.clientId, clientId)));

    const row = await getNoteByClientId(userId, clientId);
    if (row) await removeSharing([row.id]);
  } catch (error) {
    console.error("[Database] Failed to soft delete synced note:", error);
    throw error;
  }
}

export async function getSyncedNotes(userId: number) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get synced notes: database not available");
    return [];
  }
  return db.select().from(notes).where(eq(notes.userId, userId));
}

/** Deleting a note ends all sharing, including the readable copy. */
export async function removeSharing(noteIds: number[]) {
  const db = await getDb();
  if (!db || noteIds.length === 0) return;

  await db
    .delete(collaborativeDocuments)
    .where(inArray(collaborativeDocuments.noteId, noteIds));
  await db
    .delete(noteCollaborators)
    .where(inArray(noteCollaborators.noteId, noteIds));
  await db
    .delete(noteShareLinks)
    .where(inArray(noteShareLinks.noteId, noteIds));
  await db
    .delete(noteInvitations)
    .where(inArray(noteInvitations.noteId, noteIds));

  for (const noteId of noteIds) emitAccessChanged({ noteId });
}

export async function softDeleteNote(noteId: number, userId: number) {
  const db = await getDb();
  if (!db) {
    throw new Error("Database not available: cannot delete note");
  }
  try {
    await db
      .update(notes)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(notes.id, noteId),
          eq(notes.userId, userId),
          isNull(notes.deletedAt)
        )
      );
    await removeSharing([noteId]);
  } catch (error) {
    console.error("[Database] Failed to soft delete note:", error);
    throw error;
  }
}

/** See server/demoLimit.ts. */
export async function findDemoSession(visitorHash: string) {
  const db = await getDb();
  if (!db) return null;

  const rows = await db
    .select()
    .from(demoSessions)
    .where(eq(demoSessions.visitorHash, visitorHash))
    .limit(1);

  return rows[0] ?? null;
}

export async function createDemoSession(visitorHash: string, expiresAt: Date) {
  const db = await getDb();
  if (!db) return null;

  await db.insert(demoSessions).values({ visitorHash, expiresAt });
  return findDemoSession(visitorHash);
}

/** Drop expired records. */
export async function purgeExpiredDemoSessions(before: Date) {
  const db = await getDb();
  if (!db) return;

  await db.delete(demoSessions).where(lt(demoSessions.expiresAt, before));
}

/**
 * These do not swallow errors: a failed lookup must not read as "no second
 * factor".
 */
export async function getTwoFactor(userId: number) {
  const db = await getDb();
  if (!db) return null;

  const rows = await db
    .select()
    .from(userTwoFactor)
    .where(eq(userTwoFactor.userId, userId))
    .limit(1);

  return rows[0] ?? null;
}

/** Re-enrolling resets confirmation and the step counter. */
export async function upsertTwoFactorSecret(userId: number, secret: string) {
  const db = await getDb();
  if (!db)
    throw new Error(
      "Database not available: cannot set up two-step verification"
    );

  await db
    .insert(userTwoFactor)
    .values({ userId, secret, confirmedAt: null, lastUsedStep: null })
    .onDuplicateKeyUpdate({
      set: { secret, confirmedAt: null, lastUsedStep: null },
    });
}

/** Re-seal under the current key, keeping enrolment state. */
export async function resealTwoFactorSecret(userId: number, secret: string) {
  const db = await getDb();
  if (!db) return;

  await db
    .update(userTwoFactor)
    .set({ secret })
    .where(eq(userTwoFactor.userId, userId));
}

/** Finish enrolment. Only after this does the account require a second factor. */
export async function confirmTwoFactor(
  userId: number,
  step: number,
  codeHashes: string[]
) {
  const db = await getDb();
  if (!db)
    throw new Error(
      "Database not available: cannot confirm two-step verification"
    );

  await db.transaction(async tx => {
    await tx
      .update(userTwoFactor)
      .set({ confirmedAt: new Date(), lastUsedStep: step })
      .where(eq(userTwoFactor.userId, userId));
    await tx
      .delete(twoFactorRecoveryCodes)
      .where(eq(twoFactorRecoveryCodes.userId, userId));
    await tx
      .insert(twoFactorRecoveryCodes)
      .values(codeHashes.map(codeHash => ({ userId, codeHash })));
  });
}

/** Claim a TOTP step atomically in the WHERE clause, preventing replay. */
export async function claimTwoFactorStep(userId: number, step: number) {
  const db = await getDb();
  if (!db) return false;

  const result = await db
    .update(userTwoFactor)
    .set({ lastUsedStep: step })
    .where(
      and(
        eq(userTwoFactor.userId, userId),
        or(
          isNull(userTwoFactor.lastUsedStep),
          lt(userTwoFactor.lastUsedStep, step)
        )
      )
    );

  return (result[0] as { affectedRows: number }).affectedRows > 0;
}

/** Turn it off and take the recovery codes with it — they are useless alone. */
export async function disableTwoFactor(userId: number) {
  const db = await getDb();
  if (!db)
    throw new Error(
      "Database not available: cannot disable two-step verification"
    );

  await db.transaction(async tx => {
    await tx.delete(userTwoFactor).where(eq(userTwoFactor.userId, userId));
    await tx
      .delete(twoFactorRecoveryCodes)
      .where(eq(twoFactorRecoveryCodes.userId, userId));
  });
}

/** Replace all codes in one transaction. */
export async function replaceRecoveryCodes(
  userId: number,
  codeHashes: string[]
) {
  const db = await getDb();
  if (!db)
    throw new Error("Database not available: cannot store recovery codes");

  await db.transaction(async tx => {
    await tx
      .delete(twoFactorRecoveryCodes)
      .where(eq(twoFactorRecoveryCodes.userId, userId));

    if (codeHashes.length === 0) return;

    await tx
      .insert(twoFactorRecoveryCodes)
      .values(codeHashes.map(codeHash => ({ userId, codeHash })));
  });
}

export async function countUnusedRecoveryCodes(userId: number) {
  const db = await getDb();
  if (!db) return 0;

  const rows = await db
    .select({ id: twoFactorRecoveryCodes.id })
    .from(twoFactorRecoveryCodes)
    .where(
      and(
        eq(twoFactorRecoveryCodes.userId, userId),
        isNull(twoFactorRecoveryCodes.usedAt)
      )
    );

  return rows.length;
}

/** Atomic single use via `usedAt IS NULL`. */
export async function consumeRecoveryCode(userId: number, codeHash: string) {
  const db = await getDb();
  if (!db) return false;

  const result = await db
    .update(twoFactorRecoveryCodes)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(twoFactorRecoveryCodes.userId, userId),
        eq(twoFactorRecoveryCodes.codeHash, codeHash),
        isNull(twoFactorRecoveryCodes.usedAt)
      )
    );

  return (result[0] as { affectedRows: number }).affectedRows > 0;
}

/* -------------------------------------------------------------------------
 * Email and Google sign-in
 * ---------------------------------------------------------------------- */

/** Addresses are lowercased, so case variants cannot register twice. */
export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export async function getUserByEmail(email: string) {
  const db = await getDb();
  if (!db) return null;

  const rows = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizeEmail(email)))
    .limit(1);

  return rows[0] ?? null;
}

export async function getUserByGoogleSub(googleSub: string) {
  const db = await getDb();
  if (!db) return null;

  const rows = await db
    .select()
    .from(users)
    .where(eq(users.googleSub, googleSub))
    .limit(1);

  return rows[0] ?? null;
}

export async function getUserById(userId: number) {
  const db = await getDb();
  if (!db) return null;

  const rows = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0] ?? null;
}

/** Null on a unique-index conflict. */
export async function insertUser(user: InsertUser) {
  const db = await getDb();
  if (!db) throw new Error("Database not available: cannot create an account");

  try {
    await db.insert(users).values({
      ...user,
      email: user.email ? normalizeEmail(user.email) : null,
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "ER_DUP_ENTRY") return null;
    throw error;
  }

  return user.openId ? ((await getUserByOpenId(user.openId)) ?? null) : null;
}

export async function setPasswordHash(userId: number, passwordHash: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available: cannot set a password");

  await db.update(users).set({ passwordHash }).where(eq(users.id, userId));
}

export async function markEmailVerified(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available: cannot verify an address");

  await db
    .update(users)
    .set({ emailVerifiedAt: new Date() })
    .where(eq(users.id, userId));
}

/** Only if no Google id is attached yet. */
export async function linkGoogleSub(userId: number, googleSub: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available: cannot link the account");

  const result = await db
    .update(users)
    .set({ googleSub })
    .where(and(eq(users.id, userId), isNull(users.googleSub)));

  return (result[0] as { affectedRows: number }).affectedRows > 0;
}

export async function touchLastSignedIn(userId: number) {
  const db = await getDb();
  if (!db) return;

  await db
    .update(users)
    .set({ lastSignedIn: new Date() })
    .where(eq(users.id, userId));
}

export async function createEmailAuthToken(input: {
  userId: number;
  purpose: "verify_email" | "reset_password";
  tokenHash: string;
  expiresAt: Date;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available: cannot issue the token");

  await db.insert(emailAuthTokens).values(input);
}

/** Spend a token atomically, including the expiry check. */
export async function consumeEmailAuthToken(
  tokenHash: string,
  purpose: "verify_email" | "reset_password"
) {
  const db = await getDb();
  if (!db) return null;

  const rows = await db
    .select()
    .from(emailAuthTokens)
    .where(eq(emailAuthTokens.tokenHash, tokenHash))
    .limit(1);

  const token = rows[0];
  if (!token || token.purpose !== purpose) return null;

  const result = await db
    .update(emailAuthTokens)
    .set({ consumedAt: new Date() })
    .where(
      and(
        eq(emailAuthTokens.tokenHash, tokenHash),
        eq(emailAuthTokens.purpose, purpose),
        isNull(emailAuthTokens.consumedAt),
        gt(emailAuthTokens.expiresAt, new Date())
      )
    );

  if ((result[0] as { affectedRows: number }).affectedRows === 0) return null;
  return token;
}

/** Retire outstanding tokens on password change. */
export async function invalidateEmailAuthTokens(
  userId: number,
  purpose: "verify_email" | "reset_password"
) {
  const db = await getDb();
  if (!db) return;

  await db
    .update(emailAuthTokens)
    .set({ consumedAt: new Date() })
    .where(
      and(
        eq(emailAuthTokens.userId, userId),
        eq(emailAuthTokens.purpose, purpose),
        isNull(emailAuthTokens.consumedAt)
      )
    );
}

/**
 * An unverified registration must not keep its password when Google proves
 * the address.
 */
export async function claimAccountForGoogle(userId: number, googleSub: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available: cannot link the account");

  const result = await db
    .update(users)
    .set({
      googleSub,
      passwordHash: null,
      emailVerifiedAt: new Date(),
      loginMethod: "google",
    })
    .where(and(eq(users.id, userId), isNull(users.googleSub)));

  return (result[0] as { affectedRows: number }).affectedRows > 0;
}

/* Collaboration reads fail closed without a database. */

export async function getNoteById(noteId: number) {
  const db = await getDb();
  if (!db) return undefined;

  const rows = await db
    .select()
    .from(notes)
    .where(eq(notes.id, noteId))
    .limit(1);
  return rows[0];
}

/** Get or create the server row for a note. */
export async function ensureNoteForClientId(
  userId: number,
  clientId: string
): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available: cannot publish the note");

  const existing = await db
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.userId, userId), eq(notes.clientId, clientId)))
    .limit(1);
  if (existing[0]) return existing[0].id;

  await db
    .insert(notes)
    .values({ userId, clientId, title: "", content: "" })
    .onDuplicateKeyUpdate({ set: { deletedAt: null } });

  const created = await db
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.userId, userId), eq(notes.clientId, clientId)))
    .limit(1);

  if (!created[0]) throw new Error("Could not create the note record");
  return created[0].id;
}

export async function countUserNotes(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const rows = await db
    .select({ total: count() })
    .from(notes)
    .where(eq(notes.userId, userId));
  return Number(rows[0]?.total ?? 0);
}

export async function getNoteByClientId(userId: number, clientId: string) {
  const db = await getDb();
  if (!db) return undefined;

  const rows = await db
    .select()
    .from(notes)
    .where(and(eq(notes.userId, userId), eq(notes.clientId, clientId)))
    .limit(1);
  return rows[0];
}

/** Notes shared with this user (not the ones they own). */
export async function listNotesSharedWithUser(userId: number) {
  const db = await getDb();
  if (!db) return [];

  return db
    .select({
      noteId: noteCollaborators.noteId,
      role: noteCollaborators.role,
      title: collaborativeDocuments.title,
      updatedAt: collaborativeDocuments.updatedAt,
      ownerName: users.name,
    })
    .from(noteCollaborators)
    .innerJoin(
      collaborativeDocuments,
      eq(collaborativeDocuments.noteId, noteCollaborators.noteId)
    )
    .innerJoin(notes, eq(notes.id, noteCollaborators.noteId))
    .innerJoin(users, eq(users.id, notes.userId))
    .where(and(eq(noteCollaborators.userId, userId), isNull(notes.deletedAt)));
}

/* -------------------------------------------------------------------------- *
 * Invitations
 * -------------------------------------------------------------------------- */

/** Invite (or re-invite: the role and the expiry are replaced). */
export async function upsertInvitation(input: {
  noteId: number;
  email: string;
  role: "editor" | "viewer";
  invitedBy: number;
  expiresAt: Date;
}) {
  const db = await getDb();
  if (!db)
    throw new Error("Database not available: cannot save the invitation");

  const email = normalizeEmail(input.email);
  await db
    .insert(noteInvitations)
    .values({ ...input, email })
    .onDuplicateKeyUpdate({
      set: {
        role: input.role,
        invitedBy: input.invitedBy,
        expiresAt: input.expiresAt,
      },
    });
}

export async function getPendingInvitation(
  noteId: number,
  email: string,
  now = new Date()
) {
  const db = await getDb();
  if (!db) return undefined;

  const rows = await db
    .select()
    .from(noteInvitations)
    .where(
      and(
        eq(noteInvitations.noteId, noteId),
        eq(noteInvitations.email, normalizeEmail(email)),
        gt(noteInvitations.expiresAt, now)
      )
    )
    .limit(1);
  return rows[0];
}

export async function listInvitationsForNote(noteId: number, now = new Date()) {
  const db = await getDb();
  if (!db) return [];

  return db
    .select({
      id: noteInvitations.id,
      email: noteInvitations.email,
      role: noteInvitations.role,
      createdAt: noteInvitations.createdAt,
      expiresAt: noteInvitations.expiresAt,
    })
    .from(noteInvitations)
    .where(
      and(
        eq(noteInvitations.noteId, noteId),
        gt(noteInvitations.expiresAt, now)
      )
    )
    .orderBy(noteInvitations.createdAt);
}

/** What was offered to this address, for the person who holds it. */
export async function listInvitationsForEmail(email: string, now = new Date()) {
  const db = await getDb();
  if (!db) return [];

  return db
    .select({
      id: noteInvitations.id,
      noteId: noteInvitations.noteId,
      role: noteInvitations.role,
      createdAt: noteInvitations.createdAt,
      expiresAt: noteInvitations.expiresAt,
      title: collaborativeDocuments.title,
      ownerName: users.name,
    })
    .from(noteInvitations)
    .innerJoin(notes, eq(notes.id, noteInvitations.noteId))
    .innerJoin(users, eq(users.id, notes.userId))
    .leftJoin(
      collaborativeDocuments,
      eq(collaborativeDocuments.noteId, noteInvitations.noteId)
    )
    .where(
      and(
        eq(noteInvitations.email, normalizeEmail(email)),
        gt(noteInvitations.expiresAt, now),
        isNull(notes.deletedAt)
      )
    )
    .orderBy(desc(noteInvitations.createdAt));
}

export async function getInvitation(invitationId: number) {
  const db = await getDb();
  if (!db) return undefined;

  const rows = await db
    .select()
    .from(noteInvitations)
    .where(eq(noteInvitations.id, invitationId))
    .limit(1);
  return rows[0];
}

/** True only for the call that removed it. */
export async function deleteInvitation(invitationId: number, noteId?: number) {
  const db = await getDb();
  if (!db) return false;

  const result = await db
    .delete(noteInvitations)
    .where(
      noteId === undefined
        ? eq(noteInvitations.id, invitationId)
        : and(
            eq(noteInvitations.id, invitationId),
            eq(noteInvitations.noteId, noteId)
          )
    );
  return (result[0] as { affectedRows: number }).affectedRows > 0;
}

/** Spend the invitation and add the collaborator in one transaction. */
export async function acceptInvitation(
  invitationId: number,
  collaborator: {
    noteId: number;
    userId: number;
    role: "editor" | "viewer";
    invitedBy: number;
  }
) {
  const db = await getDb();
  if (!db)
    throw new Error("Database not available: cannot accept the invitation");

  return db.transaction(async tx => {
    const result = await tx
      .delete(noteInvitations)
      .where(eq(noteInvitations.id, invitationId));
    if ((result[0] as { affectedRows: number }).affectedRows === 0) {
      return false;
    }

    await tx
      .insert(noteCollaborators)
      .values(collaborator)
      .onDuplicateKeyUpdate({ set: { role: collaborator.role } });
    return true;
  });
}

export async function purgeExpiredInvitations(now = new Date()) {
  const db = await getDb();
  if (!db) return 0;

  const result = await db
    .delete(noteInvitations)
    .where(lt(noteInvitations.expiresAt, now));
  return Number(
    (result as unknown as { affectedRows?: number }).affectedRows ?? 0
  );
}

export async function getCollaborativeDocument(noteId: number) {
  const db = await getDb();
  if (!db) return undefined;

  const rows = await db
    .select()
    .from(collaborativeDocuments)
    .where(eq(collaborativeDocuments.noteId, noteId))
    .limit(1);
  return rows[0];
}

/** Publish (or refresh) the readable copy a collaborative session works on. */
export async function upsertCollaborativeDocument(input: {
  noteId: number;
  title: string;
  content: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available: cannot publish the note");

  await db
    .insert(collaborativeDocuments)
    .values({
      noteId: input.noteId,
      title: input.title,
      content: input.content,
    })
    .onDuplicateKeyUpdate({
      set: { title: input.title, content: input.content },
    });
}

/** `version` stops late writes moving the copy backwards. */
export async function saveCollaborativeDocument(input: {
  noteId: number;
  content: string;
  state: string;
  version: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available: cannot save the document");

  await db
    .update(collaborativeDocuments)
    .set({ content: input.content, state: input.state, version: input.version })
    .where(
      and(
        eq(collaborativeDocuments.noteId, input.noteId),
        lt(collaborativeDocuments.version, input.version)
      )
    );
}

export async function getCollaboratorRole(noteId: number, userId: number) {
  const db = await getDb();
  if (!db) return undefined;

  const rows = await db
    .select({ role: noteCollaborators.role })
    .from(noteCollaborators)
    .where(
      and(
        eq(noteCollaborators.noteId, noteId),
        eq(noteCollaborators.userId, userId)
      )
    )
    .limit(1);
  return rows[0]?.role;
}

export async function listCollaborators(noteId: number) {
  const db = await getDb();
  if (!db) return [];

  return db
    .select({
      userId: noteCollaborators.userId,
      role: noteCollaborators.role,
      createdAt: noteCollaborators.createdAt,
      name: users.name,
      email: users.email,
    })
    .from(noteCollaborators)
    .innerJoin(users, eq(users.id, noteCollaborators.userId))
    .where(eq(noteCollaborators.noteId, noteId));
}

export async function upsertCollaborator(input: {
  noteId: number;
  userId: number;
  role: "editor" | "viewer";
  invitedBy: number;
}) {
  const db = await getDb();
  if (!db)
    throw new Error("Database not available: cannot add the collaborator");

  await db
    .insert(noteCollaborators)
    .values(input)
    .onDuplicateKeyUpdate({ set: { role: input.role } });
}

export async function removeCollaborator(noteId: number, userId: number) {
  const db = await getDb();
  if (!db)
    throw new Error("Database not available: cannot remove the collaborator");

  await db
    .delete(noteCollaborators)
    .where(
      and(
        eq(noteCollaborators.noteId, noteId),
        eq(noteCollaborators.userId, userId)
      )
    );
}

export async function createShareLink(input: {
  noteId: number;
  token: string;
  role: "editor" | "viewer";
  createdBy: number;
  expiresAt: Date | null;
}) {
  const db = await getDb();
  if (!db)
    throw new Error("Database not available: cannot create a share link");

  await db.insert(noteShareLinks).values(input);
}

export async function getShareLinkByToken(token: string) {
  const db = await getDb();
  if (!db) return undefined;

  const rows = await db
    .select()
    .from(noteShareLinks)
    .where(eq(noteShareLinks.token, token))
    .limit(1);
  return rows[0];
}

export async function listShareLinks(noteId: number) {
  const db = await getDb();
  if (!db) return [];

  return db
    .select()
    .from(noteShareLinks)
    .where(
      and(eq(noteShareLinks.noteId, noteId), isNull(noteShareLinks.revokedAt))
    );
}

export async function revokeShareLink(noteId: number, token: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available: cannot revoke the link");

  await db
    .update(noteShareLinks)
    .set({ revokedAt: new Date() })
    .where(
      and(eq(noteShareLinks.noteId, noteId), eq(noteShareLinks.token, token))
    );
}

/** All filtered by user id. */

export async function createChatConversation(userId: number, title: string) {
  const db = await getDb();
  if (!db) return null;

  const result = await db.insert(chatConversations).values({ userId, title });
  return (result[0] as { insertId: number }).insertId;
}

export async function listChatConversations(userId: number) {
  const db = await getDb();
  if (!db) return [];

  return db
    .select({
      id: chatConversations.id,
      title: chatConversations.title,
      updatedAt: chatConversations.updatedAt,
    })
    .from(chatConversations)
    .where(eq(chatConversations.userId, userId))
    .orderBy(desc(chatConversations.updatedAt))
    .limit(50);
}

/** Null (not []) when missing or not yours. */
export async function getChatMessages(userId: number, conversationId: number) {
  const db = await getDb();
  if (!db) return null;

  const owned = await db
    .select({ id: chatConversations.id })
    .from(chatConversations)
    .where(
      and(
        eq(chatConversations.id, conversationId),
        eq(chatConversations.userId, userId)
      )
    )
    .limit(1);
  if (!owned[0]) return null;

  return db
    .select({
      role: chatMessages.role,
      content: chatMessages.content,
      createdAt: chatMessages.createdAt,
    })
    .from(chatMessages)
    .where(eq(chatMessages.conversationId, conversationId))
    .orderBy(chatMessages.id);
}

/** Append turns and bump updatedAt. */
export async function appendChatMessages(
  conversationId: number,
  turns: Array<{ role: "user" | "assistant"; content: string }>
) {
  const db = await getDb();
  if (!db || turns.length === 0) return;

  await db.transaction(async tx => {
    await tx
      .insert(chatMessages)
      .values(turns.map(turn => ({ conversationId, ...turn })));
    await tx
      .update(chatConversations)
      .set({ updatedAt: new Date() })
      .where(eq(chatConversations.id, conversationId));
  });
}

export async function renameChatConversation(
  userId: number,
  conversationId: number,
  title: string
) {
  const db = await getDb();
  if (!db) return false;

  const result = await db
    .update(chatConversations)
    .set({ title })
    .where(
      and(
        eq(chatConversations.id, conversationId),
        eq(chatConversations.userId, userId)
      )
    );
  return (result[0] as { affectedRows: number }).affectedRows > 0;
}

/** Hard delete, messages first. */
export async function deleteChatConversation(
  userId: number,
  conversationId: number
) {
  const db = await getDb();
  if (!db) return false;

  const owned = await db
    .select({ id: chatConversations.id })
    .from(chatConversations)
    .where(
      and(
        eq(chatConversations.id, conversationId),
        eq(chatConversations.userId, userId)
      )
    )
    .limit(1);
  if (!owned[0]) return false;

  await db.transaction(async tx => {
    await tx
      .delete(chatMessages)
      .where(eq(chatMessages.conversationId, conversationId));
    await tx
      .delete(chatConversations)
      .where(eq(chatConversations.id, conversationId));
  });
  return true;
}

/**
 * Delete everything an account owns. No transaction: `users` goes last so
 * it can be retried.
 */
export async function deleteAccountData(userId: number) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot delete account: database not available");
    return null;
  }

  const ownedNotes = await db
    .select({ id: notes.id })
    .from(notes)
    .where(eq(notes.userId, userId));
  const noteIds = ownedNotes.map(note => note.id);

  const ownedConversations = await db
    .select({ id: chatConversations.id })
    .from(chatConversations)
    .where(eq(chatConversations.userId, userId));
  const conversationIds = ownedConversations.map(
    conversation => conversation.id
  );

  if (conversationIds.length > 0) {
    await db
      .delete(chatMessages)
      .where(inArray(chatMessages.conversationId, conversationIds));
  }
  await db
    .delete(chatConversations)
    .where(eq(chatConversations.userId, userId));

  if (noteIds.length > 0) {
    await db
      .delete(collaborativeDocuments)
      .where(inArray(collaborativeDocuments.noteId, noteIds));
    await db
      .delete(noteCollaborators)
      .where(inArray(noteCollaborators.noteId, noteIds));
    await db
      .delete(noteShareLinks)
      .where(inArray(noteShareLinks.noteId, noteIds));
    await db
      .delete(noteInvitations)
      .where(inArray(noteInvitations.noteId, noteIds));
  }

  await db
    .delete(noteCollaborators)
    .where(eq(noteCollaborators.userId, userId));
  await db.delete(noteShareLinks).where(eq(noteShareLinks.createdBy, userId));

  // The invitations they sent, and any addressed to their email. An address is
  // personal data, so it should not outlive the account it belonged to.
  await db.delete(noteInvitations).where(eq(noteInvitations.invitedBy, userId));
  const [leaving] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (leaving?.email) {
    await db
      .delete(noteInvitations)
      .where(eq(noteInvitations.email, normalizeEmail(leaving.email)));
  }

  // Clear dangling "invited by" references.
  await db
    .update(noteCollaborators)
    .set({ invitedBy: null })
    .where(eq(noteCollaborators.invitedBy, userId));

  await db
    .delete(twoFactorRecoveryCodes)
    .where(eq(twoFactorRecoveryCodes.userId, userId));
  await db.delete(userTwoFactor).where(eq(userTwoFactor.userId, userId));
  await db.delete(emailAuthTokens).where(eq(emailAuthTokens.userId, userId));

  // Sessions and audit rows go too, as the user id may be reused.
  await db.delete(userSessions).where(eq(userSessions.userId, userId));
  await db.delete(securityEvents).where(eq(securityEvents.userId, userId));

  await db.delete(notes).where(eq(notes.userId, userId));
  await db.delete(users).where(eq(users.id, userId));

  return { notes: noteIds.length, conversations: conversationIds.length };
}

/** All conversations for export, not capped at 50. */
export async function exportChats(userId: number) {
  const db = await getDb();
  if (!db) return [];

  const conversations = await db
    .select({
      id: chatConversations.id,
      title: chatConversations.title,
      createdAt: chatConversations.createdAt,
      updatedAt: chatConversations.updatedAt,
    })
    .from(chatConversations)
    .where(eq(chatConversations.userId, userId))
    .orderBy(chatConversations.id);

  if (conversations.length === 0) return [];

  const turns = await db
    .select({
      conversationId: chatMessages.conversationId,
      role: chatMessages.role,
      content: chatMessages.content,
      createdAt: chatMessages.createdAt,
    })
    .from(chatMessages)
    .where(
      inArray(
        chatMessages.conversationId,
        conversations.map(conversation => conversation.id)
      )
    )
    // By id, not by createdAt: a question and its answer are written in the
    // same breath and share a timestamp to the second.
    .orderBy(chatMessages.id);

  const byConversation = new Map<number, typeof turns>();
  for (const turn of turns) {
    const existing = byConversation.get(turn.conversationId);
    if (existing) existing.push(turn);
    else byConversation.set(turn.conversationId, [turn]);
  }

  return conversations.map(conversation => ({
    ...conversation,
    messages: (byConversation.get(conversation.id) ?? []).map(
      ({ conversationId: _conversationId, ...turn }) => turn
    ),
  }));
}

/* Session functions put the owner in the WHERE clause. */

export async function createSession(input: {
  userId: number;
  tokenHash: string;
  scope: "full" | "pending_2fa";
  device: string | null;
  ipHash: string | null;
  expiresAt: Date;
}) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot create session: database not available");
    return null;
  }

  const now = new Date();
  await db.insert(userSessions).values({
    ...input,
    createdAt: now,
    lastSeenAt: now,
  });

  return findSessionByTokenHash(input.tokenHash);
}

export async function findSessionByTokenHash(tokenHash: string) {
  const db = await getDb();
  if (!db) return null;

  const rows = await db
    .select()
    .from(userSessions)
    .where(eq(userSessions.tokenHash, tokenHash))
    .limit(1);

  return rows[0] ?? null;
}

/** A blind update; races are harmless. */
export async function touchSession(tokenHash: string, at: Date) {
  const db = await getDb();
  if (!db) return;

  await db
    .update(userSessions)
    .set({ lastSeenAt: at })
    .where(eq(userSessions.tokenHash, tokenHash));
}

/** New secret for the same row, so old cookies stop working. */
export async function rotateSession(input: {
  currentTokenHash: string;
  nextTokenHash: string;
  scope: "full" | "pending_2fa";
  expiresAt: Date;
}) {
  const db = await getDb();
  if (!db) return null;

  const now = new Date();
  await db
    .update(userSessions)
    .set({
      tokenHash: input.nextTokenHash,
      scope: input.scope,
      expiresAt: input.expiresAt,
      lastSeenAt: now,
    })
    .where(
      and(
        eq(userSessions.tokenHash, input.currentTokenHash),
        isNull(userSessions.revokedAt)
      )
    );

  return findSessionByTokenHash(input.nextTokenHash);
}

export async function revokeSessionByTokenHash(
  tokenHash: string,
  reason: string
) {
  const db = await getDb();
  if (!db) return;

  await db
    .update(userSessions)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(
      and(eq(userSessions.tokenHash, tokenHash), isNull(userSessions.revokedAt))
    );
}

/** `userId` in the WHERE clause prevents IDOR. Returns rows changed. */
export async function revokeSessionForUser(
  userId: number,
  sessionId: number,
  reason: string
): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const result = await db
    .update(userSessions)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(
      and(
        eq(userSessions.id, sessionId),
        eq(userSessions.userId, userId),
        isNull(userSessions.revokedAt)
      )
    );

  return Number(
    (result as unknown as { affectedRows?: number }).affectedRows ?? 0
  );
}

/** End all sessions, optionally sparing one (rotate it too). */
export async function revokeAllSessions(
  userId: number,
  reason: string,
  exceptTokenHash?: string
): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const conditions = [
    eq(userSessions.userId, userId),
    isNull(userSessions.revokedAt),
  ];
  if (exceptTokenHash) {
    conditions.push(sql`${userSessions.tokenHash} <> ${exceptTokenHash}`);
  }

  const result = await db
    .update(userSessions)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(and(...conditions));

  return Number(
    (result as unknown as { affectedRows?: number }).affectedRows ?? 0
  );
}

/** Live sessions, without token hashes. */
export async function listActiveSessions(userId: number, now = new Date()) {
  const db = await getDb();
  if (!db) return [];

  return db
    .select({
      id: userSessions.id,
      scope: userSessions.scope,
      device: userSessions.device,
      createdAt: userSessions.createdAt,
      lastSeenAt: userSessions.lastSeenAt,
      expiresAt: userSessions.expiresAt,
    })
    .from(userSessions)
    .where(
      and(
        eq(userSessions.userId, userId),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now)
      )
    )
    .orderBy(desc(userSessions.lastSeenAt))
    .limit(50);
}

/** Housekeeping for expired rows. */
export async function purgeExpiredSessions(before: Date) {
  const db = await getDb();
  if (!db) return 0;

  const result = await db
    .delete(userSessions)
    .where(lt(userSessions.expiresAt, before));

  return Number(
    (result as unknown as { affectedRows?: number }).affectedRows ?? 0
  );
}

/* -------------------------------------------------------------------------- *
 * Security events
 * -------------------------------------------------------------------------- */

/** Never throws: audit logging must not fail a sign-in. */
export async function recordSecurityEvent(input: {
  userId: number | null;
  type: string;
  ipHash: string | null;
  device: string | null;
  detail: string | null;
}): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;

    await db.insert(securityEvents).values(input);
  } catch (error) {
    console.warn("[Security] Failed to record event", input.type, error);
  }
}

export async function listSecurityEvents(userId: number, limit = 20) {
  const db = await getDb();
  if (!db) return [];

  return db
    .select({
      id: securityEvents.id,
      type: securityEvents.type,
      detail: securityEvents.detail,
      device: securityEvents.device,
      createdAt: securityEvents.createdAt,
    })
    .from(securityEvents)
    .where(eq(securityEvents.userId, userId))
    .orderBy(desc(securityEvents.createdAt))
    .limit(Math.min(limit, 100));
}

/* -------------------------------------------------------------------------- *
 * Retention
 * -------------------------------------------------------------------------- */

/** Bounded per run. */
export async function purgeSharingOfDeletedNotes(limit = 500) {
  const db = await getDb();
  if (!db) return 0;

  const rows = await db
    .select({ noteId: collaborativeDocuments.noteId })
    .from(collaborativeDocuments)
    .innerJoin(notes, eq(notes.id, collaborativeDocuments.noteId))
    .where(isNotNull(notes.deletedAt))
    .limit(limit);

  await removeSharing(rows.map(row => row.noteId));
  return rows.length;
}

/** The deleted row is the tombstone, so `before` must exceed offline time. */
export async function purgeDeletedNotes(before: Date, limit = 500) {
  const db = await getDb();
  if (!db) return 0;

  const rows = await db
    .select({ id: notes.id })
    .from(notes)
    .where(and(isNotNull(notes.deletedAt), lt(notes.deletedAt, before)))
    .limit(limit);
  const ids = rows.map(row => row.id);
  if (ids.length === 0) return 0;

  await removeSharing(ids);
  await db.delete(notes).where(inArray(notes.id, ids));
  return ids.length;
}

export async function purgeSecurityEvents(before: Date) {
  const db = await getDb();
  if (!db) return 0;

  const result = await db
    .delete(securityEvents)
    .where(lt(securityEvents.createdAt, before));

  return Number(
    (result as unknown as { affectedRows?: number }).affectedRows ?? 0
  );
}

/* -------------------------------------------------------------------------- *
 * Rate limits
 * -------------------------------------------------------------------------- */

/** `lock` inserts the row before FOR UPDATE to avoid gap-lock deadlocks. */
export async function getRateLimitRows(): Promise<RateLimitRows | null> {
  const db = await getDb();
  if (!db) return null;

  return {
    transact: work =>
      db.transaction(tx =>
        work({
          async lock(keyHash) {
            await tx
              .insert(rateLimits)
              .values({ keyHash, count: 0, resetAt: 0, lockedUntil: 0 })
              .onDuplicateKeyUpdate({ set: { keyHash } });

            const [row] = await tx
              .select()
              .from(rateLimits)
              .where(eq(rateLimits.keyHash, keyHash))
              .for("update");

            const bucket: Bucket = {
              count: row.count,
              resetAt: row.resetAt,
              lockedUntil: row.lockedUntil,
            };
            return bucket;
          },
          async save(keyHash, bucket) {
            await tx
              .update(rateLimits)
              .set(bucket)
              .where(eq(rateLimits.keyHash, keyHash));
          },
          async remove(keyHash) {
            await tx.delete(rateLimits).where(eq(rateLimits.keyHash, keyHash));
          },
        })
      ),
  };
}

/** Drop rows that can no longer change an answer. */
export async function purgeExpiredRateLimits(now = Date.now(), limit = 5_000) {
  const db = await getDb();
  if (!db) return 0;

  const result = await db
    .delete(rateLimits)
    .where(and(lt(rateLimits.resetAt, now), lt(rateLimits.lockedUntil, now)))
    .limit(limit);

  return Number(
    (result as unknown as { affectedRows?: number }).affectedRows ?? 0
  );
}
