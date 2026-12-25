/**
 * The `aud` claim stops tokens signed with the same key being swapped. Old
 * sessions without it are accepted; flow cookies require it.
 */

import type { JWTPayload } from "jose";

export const AUDIENCE = {
  session: "notepad:session",
  googleFlow: "notepad:google-flow",
  portalFlow: "notepad:portal-flow",
} as const;

export type Audience = (typeof AUDIENCE)[keyof typeof AUDIENCE];

/** Legacy tokens without an audience pass only if `allowLegacy`. */
export function hasAudience(
  payload: JWTPayload,
  expected: Audience,
  options: { allowLegacy?: boolean } = {}
): boolean {
  const { aud } = payload;
  if (aud === undefined) return options.allowLegacy === true;
  return typeof aud === "string"
    ? aud === expected
    : aud.length === 1 && aud[0] === expected;
}
