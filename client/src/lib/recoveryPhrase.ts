/**
 * The encryption key written as a phrase. Crockford base32 (no I, L, O, U;
 * no word list) with a CRC, so a typo cannot install a wrong key.
 */

/** Crockford's alphabet: the digits and the unambiguous letters. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Bytes of key material a phrase carries. AES-256. */
export const KEY_BYTES = 32;

/** Bytes of checksum appended before encoding. */
const CHECKSUM_BYTES = 2;

/** Characters per printed group. Purely for the eye; decoding ignores them. */
const GROUP = 4;

export type PhraseError =
  /** Nothing usable in the input at all. */
  | "empty"
  /** Decoded, but not the length a key phrase is. */
  | "wrong_length"
  /** A character outside the alphabet, and not one we fold. */
  | "bad_character"
  /** Right shape, failed the checksum — so: a typo. */
  | "checksum";

export type DecodeResult =
  { ok: true; key: Uint8Array } | { ok: false; error: PhraseError };

/** CRC-16/CCITT-FALSE, which catches transpositions, unlike a sum. */
export function crc16(bytes: Uint8Array): number {
  let crc = 0xffff;

  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }

  return crc & 0xffff;
}

/** Base32-encode arbitrary bytes, most significant bit first, unpadded. */
function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      output += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  // The final partial group, left-aligned — the same convention the decoder
  // reverses below by discarding leftover bits.
  if (bits > 0) output += ALPHABET[(value << (5 - bits)) & 31];

  return output;
}

/** Accept O as 0, and I and L as 1. */
function symbolValue(character: string): number {
  const upper = character.toUpperCase();

  if (upper === "O") return 0;
  if (upper === "I" || upper === "L") return 1;

  return ALPHABET.indexOf(upper);
}

function base32Decode(text: string): Uint8Array | null {
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const character of text) {
    const symbol = symbolValue(character);
    if (symbol < 0) return null;

    value = (value << 5) | symbol;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  // Leftover bits are the encoder's padding and carry nothing.
  return new Uint8Array(bytes);
}

/**
 * Throws on the wrong length: a phrase that is not a key looks like a
 * backup.
 */
export function encodeRecoveryPhrase(key: Uint8Array): string {
  if (key.length !== KEY_BYTES) {
    throw new Error(
      `A recovery phrase carries exactly ${KEY_BYTES} bytes, not ${key.length}.`
    );
  }

  const checksum = crc16(key);
  const payload = new Uint8Array(KEY_BYTES + CHECKSUM_BYTES);
  payload.set(key);
  payload[KEY_BYTES] = (checksum >>> 8) & 0xff;
  payload[KEY_BYTES + 1] = checksum & 0xff;

  const encoded = base32Encode(payload);

  return (encoded.match(new RegExp(`.{1,${GROUP}}`, "g")) ?? []).join("-");
}

/** Never throws; returns checksummed bytes or a reason. */
export function decodeRecoveryPhrase(phrase: string): DecodeResult {
  // Everything that is not a symbol is decoration: the grouping dashes, the
  // spaces and newlines a phrase picks up in an email, the stray tab.
  const cleaned = phrase.replace(/[\s\-_]/g, "");

  if (cleaned.length === 0) return { ok: false, error: "empty" };

  const decoded = base32Decode(cleaned);
  if (!decoded) return { ok: false, error: "bad_character" };

  if (decoded.length !== KEY_BYTES + CHECKSUM_BYTES) {
    return { ok: false, error: "wrong_length" };
  }

  const key = decoded.slice(0, KEY_BYTES);
  const found = (decoded[KEY_BYTES] << 8) | decoded[KEY_BYTES + 1];

  if (found !== crc16(key)) return { ok: false, error: "checksum" };

  return { ok: true, key };
}

/** What to tell someone whose phrase would not decode. */
export function describePhraseError(error: PhraseError): string {
  switch (error) {
    case "empty":
      return "Paste the recovery phrase from your other device.";
    case "wrong_length":
      return "That phrase is the wrong length — it looks like part of one is missing.";
    case "bad_character":
      return "That does not look like a recovery phrase.";
    case "checksum":
      // The useful message. The phrase is the right shape, so this is a
      // transcription error rather than the wrong thing pasted entirely.
      return "That phrase has a typo in it somewhere — check it against the other device.";
  }
}
