import {
  bigint,
  char,
  index,
  int,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

/** Core user table for auth. */
export const users = mysqlTable(
  "users",
  {
    id: int("id").autoincrement().primaryKey(),
    /**
     * Keys the session JWT. Namespaced by method (`google:`, `email:`), so
     * identities cannot collide.
     */
    openId: varchar("openId", { length: 64 }).notNull().unique(),
    name: text("name"),
    email: varchar("email", { length: 320 }),
    /**
     * Set once the address is proved; unproved addresses never link
     * accounts.
     */
    emailVerifiedAt: timestamp("emailVerifiedAt"),
    /**
     * scrypt hash (see server/password.ts). Null means no password, never
     * any password.
     */
    passwordHash: varchar("passwordHash", { length: 255 }),
    /** Google's `sub`, stable where email is not. */
    googleSub: varchar("googleSub", { length: 255 }),
    loginMethod: varchar("loginMethod", { length: 64 }),
    role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
    lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
  },
  table => [
    // The database enforces uniqueness, since check-then-insert races. NULLs do
    // not collide.
    uniqueIndex("users_email_unique").on(table.email),
    uniqueIndex("users_googleSub_unique").on(table.googleSub),
  ]
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const notes = mysqlTable(
  "notes",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    clientId: varchar("clientId", { length: 128 }),
    title: text("title").notNull(),
    // Holds an opaque client-side-encrypted blob for synced notes;
    // mediumtext because AES-GCM + base64 payloads exceed the 64KB text limit
    content: mediumtext("content").notNull(),
    tags: text("tags"), // JSON-serialized string array
    order: int("order").default(0).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp("deletedAt"),
  },
  table => [
    index("notes_userId_deletedAt_idx").on(table.userId, table.deletedAt),
    uniqueIndex("notes_userId_clientId_unique").on(
      table.userId,
      table.clientId
    ),
  ]
);

export type Note = typeof notes.$inferSelect;
export type InsertNote = typeof notes.$inferInsert;

/**
 * The readable copy of a note published for collaboration, separate from
 * the encrypted `notes.content`.
 */
export const collaborativeDocuments = mysqlTable(
  "collaborativeDocuments",
  {
    id: int("id").autoincrement().primaryKey(),
    noteId: int("noteId")
      .notNull()
      .references(() => notes.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** Readable snapshot of the CRDT state. */
    content: mediumtext("content").notNull(),
    /** Base64 Yjs state. Null for older documents, seeded from `content`. */
    state: mediumtext("state"),
    /** Monotonic per document; lets a reconnecting client ask for just the tail. */
    version: int("version").default(0).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("collaborativeDocuments_noteId_unique").on(table.noteId),
  ]
);

export type CollaborativeDocument = typeof collaborativeDocuments.$inferSelect;
export type InsertCollaborativeDocument =
  typeof collaborativeDocuments.$inferInsert;

/**
 * Collaborators other than the owner. Every realtime event is authorized
 * here.
 */
export const noteCollaborators = mysqlTable(
  "noteCollaborators",
  {
    id: int("id").autoincrement().primaryKey(),
    noteId: int("noteId")
      .notNull()
      .references(() => notes.id, { onDelete: "cascade" }),
    userId: int("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: mysqlEnum("role", ["editor", "viewer"]).default("viewer").notNull(),
    // Set null, not cascade: the person invited keeps their access when the
    // person who invited them leaves.
    invitedBy: int("invitedBy").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("noteCollaborators_noteId_userId_unique").on(
      table.noteId,
      table.userId
    ),
    index("noteCollaborators_userId_idx").on(table.userId),
  ]
);

export type NoteCollaborator = typeof noteCollaborators.$inferSelect;
export type InsertNoteCollaborator = typeof noteCollaborators.$inferInsert;

/**
 * An invitation to an email address, not an account, so inviting reveals
 * nothing. One row per note and address; a row is pending.
 */
export const noteInvitations = mysqlTable(
  "noteInvitations",
  {
    id: int("id").autoincrement().primaryKey(),
    noteId: int("noteId")
      .notNull()
      .references(() => notes.id, { onDelete: "cascade" }),
    /** Lower-cased, as `users.email` is looked up. */
    email: varchar("email", { length: 320 }).notNull(),
    role: mysqlEnum("role", ["editor", "viewer"]).default("viewer").notNull(),
    invitedBy: int("invitedBy")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
  },
  table => [
    uniqueIndex("noteInvitations_noteId_email_unique").on(
      table.noteId,
      table.email
    ),
    index("noteInvitations_email_idx").on(table.email),
    index("noteInvitations_expiresAt_idx").on(table.expiresAt),
  ]
);

export type NoteInvitation = typeof noteInvitations.$inferSelect;
export type InsertNoteInvitation = typeof noteInvitations.$inferInsert;

/** Server-side share links, so they work on any device. */
export const noteShareLinks = mysqlTable(
  "noteShareLinks",
  {
    id: int("id").autoincrement().primaryKey(),
    noteId: int("noteId")
      .notNull()
      .references(() => notes.id, { onDelete: "cascade" }),
    token: varchar("token", { length: 64 }).notNull(),
    role: mysqlEnum("role", ["editor", "viewer"]).default("viewer").notNull(),
    createdBy: int("createdBy")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    expiresAt: timestamp("expiresAt"),
    revokedAt: timestamp("revokedAt"),
  },
  table => [
    uniqueIndex("noteShareLinks_token_unique").on(table.token),
    index("noteShareLinks_noteId_idx").on(table.noteId),
  ]
);

export type NoteShareLink = typeof noteShareLinks.$inferSelect;
export type InsertNoteShareLink = typeof noteShareLinks.$inferInsert;
/**
 * Demo sessions. visitorHash is an HMAC, so inputs are not recoverable
 * without DEMO_LIMIT_SALT.
 */
export const demoSessions = mysqlTable(
  "demoSessions",
  {
    id: int("id").autoincrement().primaryKey(),
    visitorHash: varchar("visitorHash", { length: 64 }).notNull(),
    startedAt: timestamp("startedAt").defaultNow().notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
  },
  table => [
    uniqueIndex("demoSessions_visitorHash_unique").on(table.visitorHash),
    index("demoSessions_expiresAt_idx").on(table.expiresAt),
  ]
);

export type DemoSession = typeof demoSessions.$inferSelect;
export type InsertDemoSession = typeof demoSessions.$inferInsert;

/**
 * Two-step enrolment. `secret` is encrypted. Until `confirmedAt` is set it
 * does not gate sign-in.
 */
export const userTwoFactor = mysqlTable(
  "userTwoFactor",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    secret: text("secret").notNull(),
    confirmedAt: timestamp("confirmedAt"),
    /** Last accepted TOTP step, so each code works once. */
    lastUsedStep: int("lastUsedStep"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("userTwoFactor_userId_unique").on(table.userId)]
);

export type UserTwoFactor = typeof userTwoFactor.$inferSelect;
export type InsertUserTwoFactor = typeof userTwoFactor.$inferInsert;

/**
 * Single-use recovery codes, stored hashed. Used rows are kept for the
 * remaining count.
 */
export const twoFactorRecoveryCodes = mysqlTable(
  "twoFactorRecoveryCodes",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    codeHash: varchar("codeHash", { length: 64 }).notNull(),
    usedAt: timestamp("usedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    index("twoFactorRecoveryCodes_userId_idx").on(table.userId),
    uniqueIndex("twoFactorRecoveryCodes_userId_codeHash_unique").on(
      table.userId,
      table.codeHash
    ),
  ]
);

export type TwoFactorRecoveryCode = typeof twoFactorRecoveryCodes.$inferSelect;

/**
 * Email links. Only token hashes are stored; used rows are kept to tell
 * replay from expiry.
 */
export const emailAuthTokens = mysqlTable(
  "emailAuthTokens",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    purpose: mysqlEnum("purpose", ["verify_email", "reset_password"]).notNull(),
    /** SHA-256 of the token, hex. */
    tokenHash: varchar("tokenHash", { length: 64 }).notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    consumedAt: timestamp("consumedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    // Lookup is by hash alone: the link carries no user id, so nothing about
    // who a token belongs to has to be trusted from the request.
    uniqueIndex("emailAuthTokens_tokenHash_unique").on(table.tokenHash),
    index("emailAuthTokens_userId_purpose_idx").on(table.userId, table.purpose),
  ]
);

export type EmailAuthToken = typeof emailAuthTokens.$inferSelect;
export type InsertEmailAuthToken = typeof emailAuthTokens.$inferInsert;

/**
 * Saved chats are stored in clear text, unlike notes, since the server
 * rebuilds them for the model.
 */
export const chatConversations = mysqlTable(
  "chatConversations",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    /** Taken from the opening message, and renameable afterwards. */
    title: varchar("title", { length: 200 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    // The list is "my conversations, most recent first", which is this index.
    index("chatConversations_userId_updatedAt_idx").on(
      table.userId,
      table.updatedAt
    ),
  ]
);

export type ChatConversation = typeof chatConversations.$inferSelect;

/** Ordered by id: a question and answer share a timestamp. */
export const chatMessages = mysqlTable(
  "chatMessages",
  {
    id: int("id").autoincrement().primaryKey(),
    conversationId: int("conversationId").notNull(),
    role: mysqlEnum("role", ["user", "assistant"]).notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    index("chatMessages_conversationId_id_idx").on(
      table.conversationId,
      table.id
    ),
  ]
);

export type ChatMessage = typeof chatMessages.$inferSelect;

/**
 * Sessions as rows, so they can be revoked. Only the hash of the sid is
 * stored.
 */
export const userSessions = mysqlTable(
  "userSessions",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    /** SHA-256 of the session id from the cookie, hex. */
    tokenHash: varchar("tokenHash", { length: 64 }).notNull(),
    /** Half-signed-in sessions are rows too, so they can be revoked. */
    scope: mysqlEnum("scope", ["full", "pending_2fa"])
      .default("pending_2fa")
      .notNull(),
    /** Coarse label; the raw user agent is not kept. */
    device: varchar("device", { length: 64 }),
    /** Keyed HMAC of the client address, for "signed in from somewhere new". */
    ipHash: varchar("ipHash", { length: 64 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    /** Moved forward as the session is used; what the idle timeout reads. */
    lastSeenAt: timestamp("lastSeenAt").defaultNow().notNull(),
    /** The absolute deadline. No amount of activity moves it. */
    expiresAt: timestamp("expiresAt").notNull(),
    /** Set, not deleted, so use of a revoked session can be audited. */
    revokedAt: timestamp("revokedAt"),
    revokedReason: varchar("revokedReason", { length: 32 }),
  },
  table => [
    // Lookup is by hash alone: the cookie names no user, so nothing about who
    // a session belongs to has to be trusted from the request.
    uniqueIndex("userSessions_tokenHash_unique").on(table.tokenHash),
    // "My sessions, newest first", and the revoke-all sweep.
    index("userSessions_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    // The expiry sweep.
    index("userSessions_expiresAt_idx").on(table.expiresAt),
  ]
);

export type UserSession = typeof userSessions.$inferSelect;
export type InsertUserSession = typeof userSessions.$inferInsert;

/**
 * Security events. No columns for secrets; `userId` is null for unknown
 * accounts, and the address tried is not recorded.
 */
export const securityEvents = mysqlTable(
  "securityEvents",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId"),
    type: varchar("type", { length: 48 }).notNull(),
    /** Same keyed hash as a session's, so the two can be compared. */
    ipHash: varchar("ipHash", { length: 64 }),
    device: varchar("device", { length: 64 }),
    /** A fixed phrase chosen by the call site, never request text. */
    detail: varchar("detail", { length: 64 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    // "Recent activity on my account", which is what the panel shows.
    index("securityEvents_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    // Sweeping one kind of event across accounts, for retention and for
    // noticing a pattern that spans them.
    index("securityEvents_type_createdAt_idx").on(table.type, table.createdAt),
  ]
);

export type SecurityEvent = typeof securityEvents.$inferSelect;
export type InsertSecurityEvent = typeof securityEvents.$inferInsert;

/** Shared rate-limit counts, keyed by hash. Transient. */
export const rateLimits = mysqlTable(
  "rateLimits",
  {
    keyHash: char("keyHash", { length: 64 }).primaryKey(),
    count: int("count").notNull(),
    resetAt: bigint("resetAt", { mode: "number" }).notNull(),
    lockedUntil: bigint("lockedUntil", { mode: "number" }).notNull(),
  },
  table => [index("rateLimits_resetAt_idx").on(table.resetAt)]
);

export type RateLimitRow = typeof rateLimits.$inferSelect;
