/** The shared Yjs document format, base64 in transit. */

import * as Y from "yjs";

/** The Y.Text field every collaborative note stores its body in. */
export const TEXT_KEY = "content";

export function encodeUpdate(bytes: Uint8Array): string {
  let binary = "";
  // Built one char at a time rather than by spreading into fromCharCode: a
  // document of any size would blow the argument limit.
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function decodeUpdate(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function docText(doc: Y.Doc): string {
  return doc.getText(TEXT_KEY).toString();
}

/** Older notes without CRDT state start from their text. */
export function docFromState(
  state: string | null,
  fallbackText: string
): Y.Doc {
  const doc = new Y.Doc();
  if (state) {
    Y.applyUpdate(doc, decodeUpdate(state));
    return doc;
  }
  if (fallbackText) {
    doc.getText(TEXT_KEY).insert(0, fallbackText);
  }
  return doc;
}

/** The whole document as a single update, for a client that is just joining. */
export function encodeDocState(doc: Y.Doc): string {
  return encodeUpdate(Y.encodeStateAsUpdate(doc));
}

/**
 * Apply textarea text as the smallest edit, preserving others' concurrent
 * edits.
 */
export function applyTextToYText(text: Y.Text, next: string): void {
  const current = text.toString();
  if (current === next) return;

  let prefix = 0;
  const maxPrefix = Math.min(current.length, next.length);
  while (prefix < maxPrefix && current[prefix] === next[prefix]) prefix += 1;

  let suffix = 0;
  const maxSuffix = Math.min(current.length, next.length) - prefix;
  while (
    suffix < maxSuffix &&
    current[current.length - 1 - suffix] === next[next.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  // Keep surrogate pairs whole, or half a character becomes U+FFFD.
  if (prefix > 0 && isHighSurrogate(current.charCodeAt(prefix - 1))) {
    prefix -= 1;
  }
  if (
    suffix > 0 &&
    isLowSurrogate(current.charCodeAt(current.length - suffix))
  ) {
    suffix -= 1;
  }

  const removed = current.length - prefix - suffix;
  const inserted = next.slice(prefix, next.length - suffix);

  if (removed > 0) text.delete(prefix, removed);
  if (inserted.length > 0) text.insert(prefix, inserted);
}

function isHighSurrogate(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff;
}

function isLowSurrogate(unit: number): boolean {
  return unit >= 0xdc00 && unit <= 0xdfff;
}
