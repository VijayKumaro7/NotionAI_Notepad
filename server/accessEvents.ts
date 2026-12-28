/**
 * Signals that access may have changed; the socket server re-checks. No
 * imports, to avoid cycles.
 */

export type AccessChange = {
  /** Every connection to this note should be re-checked. */
  noteId?: number;
  /** Every connection this user holds should be re-checked. */
  userId?: number;
};

type Listener = (change: AccessChange) => void;

const listeners = new Set<Listener>();

export function onAccessChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitAccessChanged(change: AccessChange): void {
  for (const listener of listeners) {
    try {
      listener(change);
    } catch (error) {
      console.error("[Access] A listener failed", error);
    }
  }
}
