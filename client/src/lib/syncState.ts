/** Tracks what is still owed to the server and when a sync last succeeded. */

/** A note's content, or the tombstone that says it is gone. */
export type OwedKind = "note" | "deletion";

export type SyncState = {
  /** Client ids the server has not taken yet, and what to send for each. */
  owed: Record<string, OwedKind>;
  /** Attempts currently running. More than one is normal: pushes overlap. */
  inFlight: number;
  /** When a sync run last completed with nothing left owed. */
  lastSyncedAt: number | null;
  /** What the most recent failure said, cleared by the next success. */
  lastError: string | null;
};

export type SyncEvent =
  | { type: "started" }
  | { type: "settled" }
  /** A push landed. `at` stamps it so "synced 2 minutes ago" can be true. */
  | { type: "pushed"; id: string; at: number }
  | { type: "push-failed"; id: string; kind: OwedKind; message: string }
  /** A whole sync run — pull, merge, flush — finished with nothing left. */
  | { type: "synced"; at: number }
  | { type: "sync-failed"; message: string };

export const initialSyncState: SyncState = {
  owed: {},
  inFlight: 0,
  lastSyncedAt: null,
  lastError: null,
};

export function syncReducer(state: SyncState, event: SyncEvent): SyncState {
  switch (event.type) {
    case "started":
      return { ...state, inFlight: state.inFlight + 1 };

    // Never below zero. A settle without a start is a bookkeeping slip, and a
    // negative count would read as "syncing" forever afterwards.
    case "settled":
      return { ...state, inFlight: Math.max(0, state.inFlight - 1) };

    case "pushed": {
      if (!(event.id in state.owed)) {
        return { ...state, lastSyncedAt: event.at, lastError: null };
      }
      const owed = { ...state.owed };
      delete owed[event.id];
      return { ...state, owed, lastSyncedAt: event.at, lastError: null };
    }

    case "push-failed":
      return {
        ...state,
        owed: { ...state.owed, [event.id]: event.kind },
        lastError: event.message,
      };

    // Only a run with nothing owed may stamp the time.
    case "synced":
      return hasOwed(state)
        ? state
        : { ...state, lastSyncedAt: event.at, lastError: null };

    case "sync-failed":
      return { ...state, lastError: event.message };
  }
}

export type SyncPhase =
  /** Everything this device has written, the server has. */
  | "synced"
  /** Something is on its way. */
  | "syncing"
  /** Changes are owed and are not moving — offline, or failing. */
  | "waiting"
  /** Nothing has been attempted yet, so there is nothing honest to claim. */
  | "unknown";

export type SyncSummary = {
  phase: SyncPhase;
  /** How many client ids the server has not taken. */
  owed: number;
  offline: boolean;
  lastSyncedAt: number | null;
  error: string | null;
};

/** Priority: offline, then in flight, then owed, then synced. */
export function describeSync(
  state: SyncState,
  context: { online: boolean }
): SyncSummary {
  const owed = Object.keys(state.owed).length;
  const base = {
    owed,
    offline: !context.online,
    lastSyncedAt: state.lastSyncedAt,
    error: state.lastError,
  };

  if (!context.online) {
    // Offline with no prior sync is not "synced".
    if (owed > 0) return { ...base, phase: "waiting" };
    return {
      ...base,
      phase: state.lastSyncedAt === null ? "unknown" : "synced",
    };
  }
  if (state.inFlight > 0) return { ...base, phase: "syncing" };
  if (owed > 0) return { ...base, phase: "waiting" };
  if (state.lastError) return { ...base, phase: "waiting" };
  if (state.lastSyncedAt === null) return { ...base, phase: "unknown" };
  return { ...base, phase: "synced" };
}

/** Unordered: each entry is the note's full current state. */
export function owedEntries(
  state: SyncState
): Array<{ id: string; kind: OwedKind }> {
  return Object.entries(state.owed).map(([id, kind]) => ({ id, kind }));
}

function hasOwed(state: SyncState): boolean {
  return Object.keys(state.owed).length > 0;
}
