/** The deletion phrase, shared so client and server agree. */

export const CONFIRMATION_PHRASE = "delete my account";

/** Ignore case and surrounding spaces. */
export function matchesConfirmation(typed: string): boolean {
  return (
    typed.trim().replace(/\s+/g, " ").toLowerCase() === CONFIRMATION_PHRASE
  );
}
