/**
 * Transcription runs server-side to keep the key off the client. A data:
 * URL avoids needing S3.
 */

import { waitMinutes } from "./_core/retryText";
import { transcribeAudio } from "./_core/voiceTranscription";
import { voiceTranscribeLimiter } from "./rateLimit";

export class VoiceMemoError extends Error {
  constructor(
    message: string,
    readonly reason: "rate_limited" | "too_large" | "failed" | "cancelled",
    readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = "VoiceMemoError";
  }
}

/** Checked before decoding, to refuse large uploads cheaply. */
const MAX_BASE64_LENGTH = Math.ceil((16 * 1024 * 1024 * 4) / 3);

export async function transcribeMemo(
  userId: number,
  audioBase64: string,
  mimeType: string,
  /** The request's own signal — see the note on it in server/chat.ts. */
  signal?: AbortSignal
): Promise<string> {
  if (audioBase64.length > MAX_BASE64_LENGTH) {
    throw new VoiceMemoError(
      "That recording is too long — try again in shorter takes.",
      "too_large"
    );
  }

  const limit = await voiceTranscribeLimiter.check(`voice:${userId}`);
  if (!limit.allowed) {
    throw new VoiceMemoError(
      `Too many transcriptions. Try again in ${waitMinutes(limit.retryAfterMs)}.`,
      "rate_limited",
      limit.retryAfterMs
    );
  }

  const result = await transcribeAudio({
    audioUrl: `data:${mimeType};base64,${audioBase64}`,
    signal,
  });

  if ("error" in result) {
    // Whisper charges by the length of the recording, so a cancelled upload is
    // the one worth stopping — and it is not a failure to report as one.
    if (signal?.aborted) {
      throw new VoiceMemoError("The request was cancelled.", "cancelled");
    }

    // The helper's `details` name environment variables and upstream status
    // codes, so they stay in the log rather than going to the browser.
    console.error("[VoiceMemo] transcription failed", result);
    throw new VoiceMemoError(
      result.code === "FILE_TOO_LARGE"
        ? "That recording is too long — try again in shorter takes."
        : "Transcription is unavailable right now. The recording was not saved.",
      result.code === "FILE_TOO_LARGE" ? "too_large" : "failed"
    );
  }

  return result.text;
}
