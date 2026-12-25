/**
 * The `updatedAt` last agreed with the server, per note. It tells a
 * one-sided edit from a conflict. Per device, never synced.
 */

const STORAGE_KEY = "notepad-sync-baselines";

/** Note client id → the `updatedAt` this device last agreed with the server. */
export type Baselines = Record<string, number>;

/**
 * Unreadable or malformed storage gives an empty map, which keeps both
 * sides.
 */
export function readBaselines(): Baselines {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return {};
  }
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Baselines = {};
    for (const [id, at] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof at === "number" && Number.isFinite(at)) out[id] = at;
    }
    return out;
  } catch {
    return {};
  }
}

/** Best effort: a device that cannot persist baselines still syncs, it just
 *  treats more merges as conflicts, which errs towards keeping both sides. */
export function writeBaselines(baselines: Baselines): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(baselines));
  } catch {
    // Quota, private mode, storage disabled — nothing useful to do here.
  }
}

/** Record agreement for one note. */
export function agree(
  baselines: Baselines,
  id: string,
  updatedAt: number
): Baselines {
  return { ...baselines, [id]: updatedAt };
}

/** Drop it, or a restored note with the same id inherits it. */
export function forget(baselines: Baselines, id: string): Baselines {
  if (!(id in baselines)) return baselines;
  const next = { ...baselines };
  delete next[id];
  return next;
}

/** Prune, or the map grows forever. */
export function prune(
  baselines: Baselines,
  liveIds: Iterable<string>
): Baselines {
  const live = new Set(liveIds);
  const next: Baselines = {};
  for (const [id, at] of Object.entries(baselines)) {
    if (live.has(id)) next[id] = at;
  }
  return next;
}
