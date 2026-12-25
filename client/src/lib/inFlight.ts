/**
 * The request a panel is waiting on. Act on a reply only while its attempt
 * is current; stopping must also abandon it, since a reply may already be
 * on its way.
 */

export type InFlight = {
  /** Abandons anything still running. */
  start(): AbortController;
  /** Is this attempt still the one being waited on? */
  owns(attempt: AbortController): boolean;
  /** Abort and let go. False if nothing was running. */
  abandon(): boolean;
  /** False if already replaced; then leave current state alone. */
  settle(attempt: AbortController): boolean;
};

export function createInFlight(): InFlight {
  let current: AbortController | null = null;

  return {
    start() {
      current?.abort();
      current = new AbortController();
      return current;
    },

    owns(attempt) {
      return current === attempt;
    },

    abandon() {
      if (!current) return false;
      current.abort();
      current = null;
      return true;
    },

    settle(attempt) {
      if (current !== attempt) return false;
      current = null;
      return true;
    },
  };
}
