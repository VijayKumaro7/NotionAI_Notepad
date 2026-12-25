/**
 * WebSocket Collaboration Client
 * Manages real-time communication for collaborative editing
 */

import * as Y from "yjs";
import { decodeUpdate, encodeUpdate } from "@shared/crdt";
import {
  CLOSE_BAD_ROOM,
  CLOSE_FORBIDDEN,
  CLOSE_UNAUTHENTICATED,
} from "@shared/collab";
import {
  CollaborationMessage,
  CollaborationUser,
  CursorUpdate,
  PresenceUpdate,
  generateUserId,
  getRandomUserColor,
  isValidCollaborationMessage,
} from "./collaboration";

export interface RoomState {
  content: string;
  /** Base64 Yjs state for the whole document, for a client that is joining. */
  state?: string;
  version: number;
  seeded: boolean;
  /** The role the server granted this connection; the client never asserts it. */
  role: "owner" | "editor" | "viewer";
  canEdit: boolean;
  selfUserId: string;
  selfName: string;
  selfColor: string;
}

export interface CollaborationClientConfig {
  /** Server-addressed room, e.g. `note:42`. */
  room: string;
  /** Optional share-link token, when access comes from a link. */
  linkToken?: string;
  onPresenceUpdate?: (users: CollaborationUser[]) => void;
  onCursorUpdate?: (cursor: CursorUpdate) => void;
  /** A CRDT update from another participant, base64-encoded. */
  onUpdate?: (update: string) => void;
  onSync?: (state: RoomState) => void;
  onError?: (error: Error) => void;
  onConnect?: () => void;
  onDisconnect?: () => void;
}

/** Half the server's 60 messages a second, which leaves room for live ones. */
const FLUSH_BATCH = 30;
const FLUSH_INTERVAL_MS = 1000;

/** A client that keeps trying should not be polite for ever or rude at once. */
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
/** About eight minutes of retries, enough to outlast a deploy. */
const MAX_RECONNECT_ATTEMPTS = 20;
const REFUSED = new Set([
  CLOSE_UNAUTHENTICATED,
  CLOSE_FORBIDDEN,
  CLOSE_BAD_ROOM,
]);

/** Exponential backoff with jitter, so clients do not reconnect in step. */
export function reconnectDelayMs(
  attempt: number,
  random = Math.random
): number {
  const ceiling = Math.min(
    RECONNECT_MAX_MS,
    RECONNECT_BASE_MS * 2 ** (attempt - 1)
  );
  return ceiling / 2 + (random() * ceiling) / 2;
}

/** Cap for a folded update; the server closes frames over 256KB. */
const MAX_FOLDED_UPDATE_CHARS = 64 * 1024;

/** Merge two updates, or null if too large or unreadable. */
function foldUpdates(first: string, second: string): string | null {
  if (first.length + second.length > MAX_FOLDED_UPDATE_CHARS) return null;
  try {
    return encodeUpdate(
      Y.mergeUpdates([decodeUpdate(first), decodeUpdate(second)])
    );
  } catch {
    return null;
  }
}

export class CollaborationClient {
  private ws: WebSocket | null = null;
  private config: CollaborationClientConfig;
  private userId: string;
  private userColor: string;
  /**
   * Only document updates are queued; stale cursor and sync messages would
   * crowd them out of the server's rate limit.
   */
  private messageQueue: CollaborationMessage[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private isConnected = false;
  private reconnectAttempts = 0;
  private wsUrl: string | null = null;
  /** The server refused this client; do not reconnect on wake. */
  private refused = false;
  private heartbeatInterval: NodeJS.Timeout | null = null;
  /** Kept so disconnect() can cancel a reconnect already scheduled. */
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private presenceUsers: Map<string, CollaborationUser> = new Map();
  private contentVersion = 0;
  /** Distinguishes a deliberate disconnect from a dropped one. */
  private closedByUs = false;

  constructor(config: CollaborationClientConfig) {
    this.config = config;
    this.userId = generateUserId();
    this.userColor = getRandomUserColor();
  }

  /**
   * Connect to collaboration server
   */
  public connect(wsUrl: string): Promise<void> {
    // A later connect() is a fresh intent to be online, so clear the flag.
    this.closedByUs = false;
    this.wsUrl = wsUrl;
    this.listenForWake();

    return new Promise((resolve, reject) => {
      try {
        const url = new URL(wsUrl);
        // Identity comes from the session cookie the browser sends with the
        // upgrade; nothing about who we are travels in the query string.
        url.searchParams.append("room", this.config.room);
        // The link token goes in the WebSocket subprotocol, not the URL, which
        // gets logged. Invalid header values fall back to the query.
        const token = this.config.linkToken;
        const inHeader = token && /^[A-Za-z0-9_-]{1,128}$/.test(token);
        if (token && !inHeader) {
          url.searchParams.append("link", token);
        }

        this.ws = inHeader
          ? new WebSocket(url.toString(), ["notepad.v1", `link.${token}`])
          : new WebSocket(url.toString());

        this.ws.onopen = () => {
          this.isConnected = true;
          this.refused = false;
          this.reconnectAttempts = 0;
          this.startHeartbeat();
          this.flushMessageQueue();
          this.config.onConnect?.();
          resolve();
        };

        this.ws.onmessage = event => {
          this.handleMessage(event.data);
        };

        this.ws.onerror = error => {
          const err = new Error(`WebSocket error: ${error}`);
          this.config.onError?.(err);
          reject(err);
        };

        this.ws.onclose = event => {
          this.isConnected = false;
          this.stopHeartbeat();
          this.cancelFlush();
          this.config.onDisconnect?.();
          this.attemptReconnect(wsUrl, event?.code);
        };
      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * Disconnect from collaboration server
   */
  public disconnect(): void {
    this.closedByUs = true;
    this.stopListeningForWake();
    this.stopHeartbeat();
    this.cancelFlush();
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.isConnected = false;
  }

  /**
   * Send cursor update
   */
  public sendCursorUpdate(
    position: number,
    selectionStart: number,
    selectionEnd: number
  ): void {
    const message: CollaborationMessage = {
      type: "cursor",
      payload: {
        userId: this.userId,
        position,
        selectionStart,
        selectionEnd,
      },
      timestamp: Date.now(),
    };

    this.sendMessage(message);
  }

  /**
   * Send a CRDT update describing this client's own edit.
   */
  public sendUpdate(update: string): void {
    this.contentVersion++;
    this.sendMessage({
      type: "update",
      payload: { update },
      timestamp: Date.now(),
      version: this.contentVersion,
    });
  }

  /**
   * Request full content sync
   */
  public requestSync(): void {
    const message: CollaborationMessage = {
      type: "sync",
      payload: {
        userId: this.userId,
        version: this.contentVersion,
      },
      timestamp: Date.now(),
    };

    this.sendMessage(message);
  }

  /**
   * Get current presence users
   */
  public getPresenceUsers(): CollaborationUser[] {
    return Array.from(this.presenceUsers.values()).filter(u => u.isActive);
  }

  /**
   * Check if connected
   */
  public isConnectedToServer(): boolean {
    return this.isConnected && this.ws?.readyState === WebSocket.OPEN;
  }

  /**
   * Get user ID
   */
  public getUserId(): string {
    return this.userId;
  }

  /**
   * Get user color
   */
  public getUserColor(): string {
    return this.userColor;
  }

  /**
   * Private methods
   */

  private sendMessage(message: CollaborationMessage): void {
    if (this.isConnectedToServer()) {
      try {
        this.ws?.send(JSON.stringify(message));
      } catch (error) {
        if (message.type === "update") this.queueUpdate(message);
        this.config.onError?.(
          new Error("Failed to send message, queued for retry")
        );
      }
    } else if (message.type === "update") {
      this.queueUpdate(message);
    }
  }

  /** Fold offline updates together so the queue stays small. */
  private queueUpdate(message: CollaborationMessage): void {
    const last = this.messageQueue[this.messageQueue.length - 1];
    if (last && last.type === "update") {
      const folded = foldUpdates(last.payload.update, message.payload.update);
      if (folded !== null) {
        last.payload = { ...last.payload, update: folded };
        last.version = message.version;
        last.timestamp = message.timestamp;
        return;
      }
    }
    this.messageQueue.push(message);
  }

  private handleMessage(data: string): void {
    try {
      const message = JSON.parse(data);

      if (!isValidCollaborationMessage(message)) {
        this.config.onError?.(new Error("Invalid collaboration message"));
        return;
      }

      switch (message.type) {
        case "presence":
          this.handlePresenceUpdate(message.payload);
          break;
        case "cursor":
          this.handleCursorUpdate(message.payload);
          break;
        case "update":
          if (typeof message.payload.update === "string") {
            this.config.onUpdate?.(message.payload.update);
          }
          break;
        case "sync":
          this.contentVersion = Math.max(
            this.contentVersion,
            message.payload.version ?? 0
          );
          if (typeof message.payload.selfUserId === "string") {
            this.userId = message.payload.selfUserId;
          }
          if (typeof message.payload.selfColor === "string") {
            this.userColor = message.payload.selfColor;
          }
          this.config.onSync?.(message.payload);
          break;
        case "error":
          this.config.onError?.(new Error(message.payload.message));
          break;
      }
    } catch (error) {
      this.config.onError?.(new Error(`Failed to parse message: ${error}`));
    }
  }

  private handlePresenceUpdate(payload: PresenceUpdate): void {
    const user: CollaborationUser = {
      id: payload.userId,
      name: payload.name,
      color: payload.color,
      cursorPosition: 0,
      selectionStart: 0,
      selectionEnd: 0,
      lastUpdate: payload.timestamp,
      isActive: payload.isActive,
    };

    if (payload.isActive) {
      this.presenceUsers.set(payload.userId, user);
    } else {
      this.presenceUsers.delete(payload.userId);
    }

    this.config.onPresenceUpdate?.(this.getPresenceUsers());
  }

  private handleCursorUpdate(payload: CursorUpdate): void {
    const user = this.presenceUsers.get(payload.userId);
    if (user) {
      user.cursorPosition = payload.position;
      user.selectionStart = payload.selectionStart;
      user.selectionEnd = payload.selectionEnd;
      user.lastUpdate = payload.timestamp;
    }

    this.config.onCursorUpdate?.(payload);
  }

  /** Flush at half the server's 60/s limit, which silently drops the excess. */
  private flushMessageQueue(): void {
    this.cancelFlush();

    let sent = 0;
    while (
      this.messageQueue.length > 0 &&
      sent < FLUSH_BATCH &&
      this.isConnectedToServer()
    ) {
      const message = this.messageQueue.shift();
      if (message) {
        this.sendMessage(message);
        sent++;
      }
    }

    if (this.messageQueue.length > 0 && this.isConnectedToServer()) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        this.flushMessageQueue();
      }, FLUSH_INTERVAL_MS);
    }
  }

  private cancelFlush(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  private startHeartbeat(): void {
    this.heartbeatInterval = setInterval(() => {
      if (this.isConnectedToServer()) {
        const message: CollaborationMessage = {
          type: "presence",
          payload: { isActive: true },
          timestamp: Date.now(),
        };

        try {
          this.ws?.send(JSON.stringify(message));
        } catch (error) {
          // Ignore heartbeat errors
        }
      }
    }, 5000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  /** On reconnect or tab focus, retry at once with a fresh budget. */
  private wake = (): void => {
    if (this.closedByUs || this.refused || !this.wsUrl) return;
    if (this.isConnected) return;
    const state = this.ws?.readyState;
    if (state === WebSocket.CONNECTING || state === WebSocket.OPEN) return;

    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    this.reconnectAttempts = 0;
    this.connect(this.wsUrl).catch(error => {
      this.config.onError?.(error);
    });
  };

  private wakeOnVisible = (): void => {
    if (document.visibilityState === "visible") this.wake();
  };

  private listensForWake = false;

  private listenForWake(): void {
    if (this.listensForWake || typeof window === "undefined") return;
    this.listensForWake = true;
    window.addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wakeOnVisible);
  }

  private stopListeningForWake(): void {
    if (!this.listensForWake) return;
    this.listensForWake = false;
    window.removeEventListener("online", this.wake);
    document.removeEventListener("visibilitychange", this.wakeOnVisible);
  }

  private attemptReconnect(wsUrl: string, closeCode?: number): void {
    if (this.closedByUs) return;
    // The server said no on purpose; asking again gets the same answer.
    if (closeCode !== undefined && REFUSED.has(closeCode)) {
      this.refused = true;
      return;
    }

    if (this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
      this.reconnectAttempts++;
      const delay = reconnectDelayMs(this.reconnectAttempts);

      this.reconnectTimeout = setTimeout(() => {
        this.reconnectTimeout = null;
        this.connect(wsUrl).catch(error => {
          this.config.onError?.(error);
        });
      }, delay);
    }
  }
}
