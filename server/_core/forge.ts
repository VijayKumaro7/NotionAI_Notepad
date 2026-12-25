import { ENV } from "./env";

/** One place for the AI endpoint and its default. */
export const DEFAULT_FORGE_API_URL = "https://forge.manus.im";

export function forgeUrl(path: string): string {
  const base = ENV.forgeApiUrl.trim() || DEFAULT_FORGE_API_URL;

  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

/** Model names, defaulting to the originals. */
export const DEFAULT_CHAT_MODEL = "gemini-2.5-flash";
export const DEFAULT_TRANSCRIPTION_MODEL = "whisper-1";

export function forgeModel(): string {
  return ENV.forgeModel.trim() || DEFAULT_CHAT_MODEL;
}

export function forgeTranscriptionModel(): string {
  return ENV.forgeTranscriptionModel.trim() || DEFAULT_TRANSCRIPTION_MODEL;
}
