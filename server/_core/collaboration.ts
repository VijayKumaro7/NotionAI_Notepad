import type { IncomingMessage, Server } from "http";
import type { Duplex } from "stream";
import { WebSocket, WebSocketServer } from "ws";
import * as Y from "yjs";
import {
  decodeUpdate,
  docFromState,
  docText,
  encodeDocState,
  TEXT_KEY,
} from "@shared/crdt";
import * as db from "../db";
import { onAccessChanged } from "../accessEvents";
import { resolveNoteAccess, resolveShareLinkAccess } from "../collabAccess";
import { checkSession } from "../sessionStore";
import {
  CLOSE_BAD_ROOM,
  CLOSE_FORBIDDEN,
  CLOSE_UNAUTHENTICATED,
  CollaboratorRole,
  canEdit,
  parseRoomId,
} from "../collabPolicy";
import { clientAddress } from "../demoLimit";
import { RateLimiter } from "../rateLimit";
import { ENV } from "./env";
import { sdk } from "./sdk";

/**
 * Collaboration for published notes. Identity comes from the session cookie
 * and rooms are authorized in the database.
 */

interface CollaborationMessage {
  type: "presence" | "cursor" | "update" | "ack" | "sync" | "error";
  payload: Record<string, unknown>;
  timestamp: number;
  version?: number;
}

interface Member {
  ws: WebSocket;
  /** Per-connection, so one person with two tabs is two members, one identity. */
  connectionId: string;
  userId: number;
  userName: string;
  role: CollaboratorRole;
  /** What the connection was admitted on, so it can be asked again. */
  sid: string | null;
  linkToken: string | null;
  color: string;
  /** Sliding-window counters for cheap per-connection rate limiting. */
  events: { windowStartedAt: number; count: number };
}

interface Room {
  noteId: number;
  members: Map<string, Member>;
  /** The authoritative CRDT document every participant converges on. */
  doc: Y.Doc;
  version: number;
  dirty: boolean;
  saveTimer: NodeJS.Timeout | null;
  /** Saves that failed in a row; 0 once one lands. Drives the retry wait. */
  saveFailures: number;
  /** Writes in flight. A room is not let go while one might still fail. */
  saving: number;
}

const MAX_PAYLOAD_BYTES = 256 * 1024;

/** Caps on sockets per account and handshakes per address. */
export const MAX_CONNECTIONS_PER_USER = 10;
export const MAX_UPGRADES_PER_MINUTE = 120;

/**
 * The link token travels in Sec-WebSocket-Protocol, not the logged URL, and
 * is not echoed.
 */
export const SOCKET_PROTOCOL = "notepad.v1";
const LINK_PROTOCOL_PREFIX = "link.";

function linkTokenFrom(request: IncomingMessage, url: URL): string | null {
  const header = request.headers["sec-websocket-protocol"];
  const offered = (Array.isArray(header) ? header.join(",") : (header ?? ""))
    .split(",")
    .map(entry => entry.trim());

  const fromHeader = offered.find(entry =>
    entry.startsWith(LINK_PROTOCOL_PREFIX)
  );
  if (fromHeader) return fromHeader.slice(LINK_PROTOCOL_PREFIX.length) || null;

  // Older clients put it in the query string. Still honoured so a tab open
  // across a deploy keeps working; new clients never send it.
  return url.searchParams.get("link");
}
const MAX_CONTENT_LENGTH = 200_000;
/** Cursor moves are frequent by nature; this bounds what one socket can cost. */
const RATE_LIMIT_WINDOW_MS = 1_000;
const RATE_LIMIT_MAX_EVENTS = 60;
const SAVE_DEBOUNCE_MS = 2_000;
const SAVE_RETRY_MS = 5_000;
const SAVE_RETRY_MAX_MS = 60_000;

const defaultSaveTiming = {
  debounceMs: SAVE_DEBOUNCE_MS,
  retryMs: SAVE_RETRY_MS,
  retryMaxMs: SAVE_RETRY_MAX_MS,
};
/** Test seam: the waits, shortened so a case does not sit through seconds. */
export const __saveTimingForTest = { ...defaultSaveTiming };

const USER_COLORS = [
  "#FF6B6B",
  "#4ECDC4",
  "#45B7D1",
  "#FFA07A",
  "#98D8C8",
  "#F7DC6F",
  "#BB8FCE",
  "#85C1E9",
];

const rooms = new Map<number, Room>();

let connectionCounter = 0;
function nextConnectionId(): string {
  connectionCounter += 1;
  return `c${connectionCounter}`;
}

function isValidMessage(msg: unknown): msg is CollaborationMessage {
  if (!msg || typeof msg !== "object") return false;
  const m = msg as Record<string, unknown>;
  return (
    typeof m.type === "string" &&
    ["presence", "cursor", "update", "ack", "sync", "error"].includes(m.type) &&
    // `null` must be rejected: reading a property of it would crash the
    // process.
    typeof m.payload === "object" &&
    m.payload !== null &&
    typeof m.timestamp === "number"
  );
}

function send(ws: WebSocket, message: CollaborationMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

function broadcast(
  room: Room,
  message: CollaborationMessage,
  excludeConnectionId?: string
) {
  const data = JSON.stringify(message);
  room.members.forEach(member => {
    if (member.connectionId === excludeConnectionId) return;
    if (member.ws.readyState === WebSocket.OPEN) {
      member.ws.send(data);
    }
  });
}

function errorMessage(message: string, code: string): CollaborationMessage {
  return { type: "error", payload: { message, code }, timestamp: Date.now() };
}

function presenceMessage(
  member: Member,
  isActive: boolean
): CollaborationMessage {
  return {
    type: "presence",
    payload: {
      userId: String(member.userId),
      connectionId: member.connectionId,
      name: member.userName,
      color: member.color,
      role: member.role,
      isActive,
    },
    timestamp: Date.now(),
  };
}

function syncMessage(room: Room, member: Member): CollaborationMessage {
  return {
    type: "sync",
    payload: {
      userId: "server",
      content: docText(room.doc),
      state: encodeDocState(room.doc),
      version: room.version,
      seeded: true,
      role: member.role,
      canEdit: canEdit(member.role),
      // Identity is assigned here, so the client learns who it is rather than
      // asserting it.
      selfUserId: String(member.userId),
      selfName: member.userName,
      selfColor: member.color,
    },
    timestamp: Date.now(),
    version: room.version,
  };
}

/** Someone else is still connected under this user id (a second tab). */
function userStillPresent(room: Room, userId: number): boolean {
  for (const member of room.members.values()) {
    if (member.userId === userId) return true;
  }
  return false;
}

function scheduleSave(room: Room) {
  room.dirty = true;
  if (room.saveTimer) return;
  armSave(room, __saveTimingForTest.debounceMs);
}

function armSave(room: Room, delayMs: number) {
  room.saveTimer = setTimeout(() => {
    room.saveTimer = null;
    void flushRoom(room);
  }, delayMs);
}

async function flushRoom(room: Room) {
  if (!room.dirty) return;
  room.dirty = false;
  room.saving += 1;

  try {
    await db.saveCollaborativeDocument({
      noteId: room.noteId,
      content: docText(room.doc),
      state: encodeDocState(room.doc),
      version: room.version,
    });
    room.saveFailures = 0;
  } catch (error) {
    room.dirty = true;
    room.saveFailures += 1;
    console.error("[Collaboration] Failed to persist document", error);

    // Retry a failed save without waiting for another edit, unless the room has
    // been released.
    if (rooms.get(room.noteId) === room && !room.saveTimer) {
      const { retryMs, retryMaxMs } = __saveTimingForTest;
      armSave(
        room,
        Math.min(retryMaxMs, retryMs * 2 ** (room.saveFailures - 1))
      );
    }
  } finally {
    room.saving -= 1;
    dropIfIdle(room);
  }
}

/** Release an empty room only after its edits are written. */
function dropIfIdle(room: Room) {
  if (room.members.size > 0 || room.dirty || room.saving > 0) return;
  if (room.saveTimer) {
    clearTimeout(room.saveTimer);
    room.saveTimer = null;
  }
  if (rooms.get(room.noteId) === room) rooms.delete(room.noteId);
}

async function getOrCreateRoom(noteId: number): Promise<Room | null> {
  const existing = rooms.get(noteId);
  if (existing) return existing;

  const document = await db.getCollaborativeDocument(noteId);
  if (!document) return null;

  const room: Room = {
    noteId,
    members: new Map(),
    doc: docFromState(document.state, document.content),
    version: document.version,
    dirty: false,
    saveTimer: null,
    saveFailures: 0,
    saving: 0,
  };
  rooms.set(noteId, room);
  return room;
}

/** True when the connection is within its event budget for this window. */
function withinRateLimit(member: Member, now: number): boolean {
  if (now - member.events.windowStartedAt >= RATE_LIMIT_WINDOW_MS) {
    member.events.windowStartedAt = now;
    member.events.count = 0;
  }
  member.events.count += 1;
  return member.events.count <= RATE_LIMIT_MAX_EVENTS;
}

type Authorized = {
  userId: number;
  userName: string;
  noteId: number;
  role: CollaboratorRole;
  sid: string | null;
  linkToken: string | null;
};

/**
 * Origin check: WebSockets ignore same-origin policy. A missing Origin
 * means a non-browser client.
 */
export function isSameOrigin(
  origin: string | undefined,
  host: string | undefined,
  publicOrigin: string
): boolean {
  if (!origin) return true;

  let requestOrigin;
  try {
    requestOrigin = new URL(origin);
  } catch {
    return false;
  }

  // Configured origin wins where there is one: it is the deployment's own
  // statement of what it is, rather than a header the caller wrote.
  if (publicOrigin) {
    try {
      return requestOrigin.host === new URL(publicOrigin).host;
    } catch {
      // A malformed PUBLIC_ORIGIN falls through to the host comparison rather
      // than refusing every connection.
    }
  }

  return Boolean(host) && requestOrigin.host === host;
}

/** Authenticate and authorize before a socket exists. */
async function authorizeUpgrade(
  request: IncomingMessage
): Promise<{ ok: true; access: Authorized } | { ok: false; code: number }> {
  const url = new URL(request.url ?? "", "http://localhost");
  const roomParam = url.searchParams.get("room");
  const linkToken = linkTokenFrom(request, url);

  const room = roomParam ? parseRoomId(roomParam) : null;
  if (!room) return { ok: false, code: CLOSE_BAD_ROOM };

  if (
    !isSameOrigin(
      request.headers.origin,
      request.headers.host,
      ENV.publicOrigin
    )
  ) {
    return { ok: false, code: CLOSE_UNAUTHENTICATED };
  }

  let user;
  try {
    // Same cookie, same scope check (including two-step verification) that
    // every protected procedure goes through.
    user = await sdk.authenticateRequest(request as never);
  } catch {
    return { ok: false, code: CLOSE_UNAUTHENTICATED };
  }

  const access = linkToken
    ? await resolveShareLinkAccess(linkToken, user.id)
    : await resolveNoteAccess(room.id, user.id);

  // A link for one note may not be used to enter another note's room.
  if (!access || access.noteId !== room.id) {
    return { ok: false, code: CLOSE_FORBIDDEN };
  }

  const session = await sdk.verifySession(
    sdk.readSessionCookie(request as never),
    {
      quiet: true,
    }
  );

  return {
    ok: true,
    access: {
      userId: user.id,
      userName: user.name?.trim() || "Collaborator",
      noteId: room.id,
      role: access.role,
      sid: session?.sid ?? null,
      linkToken: linkToken || null,
    },
  };
}

async function handleConnection(ws: WebSocket, access: Authorized) {
  const room = await getOrCreateRoom(access.noteId);
  if (!room) {
    send(
      ws,
      errorMessage(
        "This note is not available for collaboration.",
        "no_document"
      )
    );
    ws.close(CLOSE_BAD_ROOM, "No collaborative document");
    return;
  }

  const member: Member = {
    ws,
    connectionId: nextConnectionId(),
    userId: access.userId,
    userName: access.userName,
    role: access.role,
    sid: access.sid,
    linkToken: access.linkToken,
    color: USER_COLORS[access.userId % USER_COLORS.length],
    events: { windowStartedAt: Date.now(), count: 0 },
  };
  room.members.set(member.connectionId, member);

  // Current document first, then who else is here, then announce the newcomer.
  send(ws, syncMessage(room, member));
  room.members.forEach(existing => {
    if (existing.connectionId !== member.connectionId) {
      send(ws, presenceMessage(existing, true));
    }
  });
  broadcast(room, presenceMessage(member, true), member.connectionId);

  ws.on("message", data => {
    let message: unknown;
    try {
      message = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (!isValidMessage(message)) return;

    if (!withinRateLimit(member, Date.now())) {
      send(ws, errorMessage("Slow down — too many updates.", "rate_limited"));
      return;
    }

    switch (message.type) {
      case "presence":
        // Heartbeat only. Identity and colour come from the session, never
        // from the payload, so presence cannot be forged.
        broadcast(room, presenceMessage(member, true), member.connectionId);
        break;

      case "cursor":
        broadcast(
          room,
          {
            type: "cursor",
            payload: {
              userId: String(member.userId),
              connectionId: member.connectionId,
              position: Number(message.payload.position) || 0,
              selectionStart: Number(message.payload.selectionStart) || 0,
              selectionEnd: Number(message.payload.selectionEnd) || 0,
            },
            timestamp: Date.now(),
          },
          member.connectionId
        );
        break;

      // A CRDT update. Merging is order-independent, so two people editing at
      // once converge rather than one overwriting the other.
      case "update": {
        if (!canEdit(member.role)) {
          send(
            ws,
            errorMessage("You have view-only access to this note.", "forbidden")
          );
          // Put the sender back on the authoritative document so a rejected
          // local edit cannot linger on screen.
          send(ws, syncMessage(room, member));
          return;
        }

        const encoded = message.payload.update;
        if (typeof encoded !== "string") return;

        try {
          const update = decodeUpdate(encoded);

          // Check size on a copy when near the limit; undoing an oversized edit
          // would grow history.
          if (
            docText(room.doc).length + update.byteLength >
            MAX_CONTENT_LENGTH
          ) {
            const probe = new Y.Doc();
            try {
              Y.applyUpdate(probe, Y.encodeStateAsUpdate(room.doc));
              Y.applyUpdate(probe, update);
              if (probe.getText(TEXT_KEY).length > MAX_CONTENT_LENGTH) {
                send(
                  ws,
                  errorMessage(
                    "This note has reached its size limit.",
                    "too_large"
                  )
                );
                send(ws, syncMessage(room, member));
                return;
              }
            } finally {
              probe.destroy();
            }
          }

          Y.applyUpdate(room.doc, update);
        } catch {
          send(
            ws,
            errorMessage("That edit could not be applied.", "bad_update")
          );
          send(ws, syncMessage(room, member));
          return;
        }

        room.version += 1;
        scheduleSave(room);
        // Relay the update itself: every other client merges it into its own
        // copy, so nobody has to re-download the document.
        broadcast(
          room,
          {
            type: "update",
            payload: { update: encoded, userId: String(member.userId) },
            timestamp: Date.now(),
            version: room.version,
          },
          member.connectionId
        );
        break;
      }

      case "sync":
        // The server owns the document; a client may ask for it, never set it.
        send(ws, syncMessage(room, member));
        break;
    }
  });

  ws.on("close", () => {
    const current = rooms.get(access.noteId);
    if (!current) return;

    current.members.delete(member.connectionId);
    // Only report someone as gone once their last tab closes.
    if (!userStillPresent(current, member.userId)) {
      broadcast(current, presenceMessage(member, false));
    }

    if (current.members.size === 0) {
      if (current.saveTimer) {
        clearTimeout(current.saveTimer);
        current.saveTimer = null;
      }
      void flushRoom(current);
      dropIfIdle(current);
    }
  });

  ws.on("error", () => ws.close());
}

/**
 * Re-check access for open sockets. Only a definite "no" removes anyone; a
 * failed lookup does not.
 */
async function reassess(
  room: Room,
  member: Member
): Promise<CollaboratorRole | null | "unknown"> {
  try {
    if (member.sid) {
      const session = await checkSession(member.sid);
      if (!session.ok || session.scope !== "full") return null;
    }

    const access = member.linkToken
      ? await resolveShareLinkAccess(member.linkToken, member.userId)
      : await resolveNoteAccess(room.noteId, member.userId);

    if (!access || access.noteId !== room.noteId) return null;
    return access.role;
  } catch (error) {
    console.error("[Collaboration] Could not re-check access", error);
    return "unknown";
  }
}

export async function enforceAccess(
  filter: { noteId?: number; userId?: number } = {}
): Promise<void> {
  for (const room of Array.from(rooms.values())) {
    if (filter.noteId !== undefined && room.noteId !== filter.noteId) continue;

    for (const member of Array.from(room.members.values())) {
      if (filter.userId !== undefined && member.userId !== filter.userId) {
        continue;
      }

      const role = await reassess(room, member);
      if (role === "unknown" || !room.members.has(member.connectionId)) {
        continue;
      }

      if (role === null) {
        send(
          member.ws,
          errorMessage("Your access to this note was removed.", "forbidden")
        );
        member.ws.close(CLOSE_FORBIDDEN, "Access revoked");
        continue;
      }

      if (role !== member.role) {
        member.role = role;
        send(member.ws, syncMessage(room, member));
        broadcast(room, presenceMessage(member, true));
      }
    }
  }
}

export const ACCESS_SWEEP_MS = 15_000;

/** Unanswered pings drop the connection. */
export const PING_INTERVAL_MS = 30_000;

export function registerCollaborationServer(
  server: Server,
  { pingIntervalMs = PING_INTERVAL_MS }: { pingIntervalMs?: number } = {}
) {
  let sweeping = false;
  const sweep = () => {
    if (sweeping) return;
    sweeping = true;
    void enforceAccess().finally(() => {
      sweeping = false;
    });
  };

  const timer = setInterval(sweep, ACCESS_SWEEP_MS);
  timer.unref();
  const unsubscribe = onAccessChanged(change => void enforceAccess(change));
  server.on("close", () => {
    clearInterval(timer);
    clearInterval(pinger);
    unsubscribe();
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_PAYLOAD_BYTES,
    handleProtocols: protocols =>
      protocols.has(SOCKET_PROTOCOL) ? SOCKET_PROTOCOL : false,
  });

  // Ping to detect vanished clients, which send no close.
  const answered = new WeakSet<WebSocket>();
  const pinger = setInterval(() => {
    for (const ws of wss.clients) {
      if (!answered.has(ws)) {
        ws.terminate();
        continue;
      }
      answered.delete(ws);
      ws.ping();
    }
  }, pingIntervalMs);
  pinger.unref();

  // Per server, not per process: a test (or a second server) starts clean.
  const upgrades = new RateLimiter({
    name: "socket-handshake",
    shared: false,
    limit: MAX_UPGRADES_PER_MINUTE,
    windowMs: 60_000,
  });
  const openByUser = new Map<number, number>();

  const onUpgrade = async (
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ) => {
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    // Leave every other upgrade alone so Vite HMR keeps working.
    if (pathname !== "/api/collaborate") return;

    // Before any lookup: this path never passes through the HTTP rate limit,
    // and each handshake below costs a signature check and several queries.
    if (!(await upgrades.check(clientAddress(request as never))).allowed) {
      socket.write("HTTP/1.1 429 Too Many Requests\r\n\r\n");
      socket.destroy();
      return;
    }

    void authorizeUpgrade(request)
      .then(result => {
        if (!result.ok) {
          // Refuse before the handshake: an unauthorized client never gets a
          // socket, so it cannot probe rooms.
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
          return;
        }

        const { userId } = result.access;
        if ((openByUser.get(userId) ?? 0) >= MAX_CONNECTIONS_PER_USER) {
          socket.write("HTTP/1.1 429 Too Many Requests\r\n\r\n");
          socket.destroy();
          return;
        }

        wss.handleUpgrade(request, socket, head, ws => {
          answered.add(ws);
          ws.on("pong", () => answered.add(ws));
          openByUser.set(userId, (openByUser.get(userId) ?? 0) + 1);
          ws.once("close", () => {
            const left = (openByUser.get(userId) ?? 1) - 1;
            if (left > 0) openByUser.set(userId, left);
            else openByUser.delete(userId);
          });
          // Catch here, or one failed room would crash the process.
          handleConnection(ws, result.access).catch(error => {
            console.error("[Collaboration] Could not join the room", error);
            ws.close(CLOSE_INTERNAL_ERROR, "Could not join the room");
          });
        });
      })
      .catch(error => {
        console.error("[Collaboration] Upgrade failed", error);
        socket.destroy();
      });
  };

  // Catch here: it runs before authentication, and a bad URL would crash the
  // process.
  server.on(
    "upgrade",
    (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      onUpgrade(request, socket, head).catch(error => {
        console.error("[Collaboration] Upgrade refused", error);
        socket.destroy();
      });
    }
  );
}

export const CLOSE_GOING_AWAY = 1001;
const CLOSE_INTERNAL_ERROR = 1011;

/**
 * On shutdown, save pending rooms and close sockets (1001), or
 * server.close() hangs.
 */
export async function shutdownCollaboration(): Promise<void> {
  const flushes: Promise<void>[] = [];
  for (const room of Array.from(rooms.values())) {
    flushes.push(flushRoom(room));
    for (const member of Array.from(room.members.values())) {
      member.ws.close(CLOSE_GOING_AWAY, "Server restarting");
    }
  }
  await Promise.all(flushes);
}

/** Test seam: drop all in-memory room state between cases. */
export function __resetRoomsForTest() {
  Object.assign(__saveTimingForTest, defaultSaveTiming);
  rooms.forEach(room => {
    if (room.saveTimer) clearTimeout(room.saveTimer);
  });
  rooms.clear();
}
