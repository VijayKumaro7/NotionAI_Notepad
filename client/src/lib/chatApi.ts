/**
 * The chat box's other backend: the Python service's `POST /api/chat`.
 *
 * Off unless `VITE_CHAT_API_URL` is set, in which case the chat box uses it in
 * place of the tRPC `ai.chat`. The value is a base URL, not a secret: `/` means
 * "this origin" (a reverse proxy routes `/api/chat` to the service), and the
 * browser's CSP only allows other origins the Node server was told about
 * (`CHAT_API_ORIGIN`). The service keeps no database: with `save` it hands the
 * finished exchange to the Node app, which stores it in the same tables the
 * tRPC chat uses, so a saved chat looks the same whichever backend wrote it.
 * The reply says which conversation it landed in, or null when nothing was kept.
 */

import type { ChatTurn } from "@shared/chat";

export class ChatApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChatApiError";
  }
}

const configured = () =>
  (import.meta.env.VITE_CHAT_API_URL as string | undefined)?.trim() ?? "";

export function isChatApiConfigured(): boolean {
  return configured() !== "";
}

const STATUS_MESSAGES: Record<number, string> = {
  401: "Sign in to use the assistant.",
  422: "That message could not be sent. Try a shorter one.",
  429: "Too many chat messages. Try again in a minute.",
  503: "Sign-in could not be checked. Try again in a moment.",
};

/**
 * Send one turn and read the reply as it is written.
 *
 * The service answers with server-sent events, one JSON object each: `delta`
 * (more text), then `done`, or `error` if it failed after the first byte (the
 * status line is long gone by then). `onText` is handed the whole reply so far,
 * not the piece, so a caller that misses one event still shows the right text.
 */
export async function sendChatViaApi(
  input: {
    messages: ChatTurn[];
    action: string;
    noteContext?: string;
    /** Keep the exchange (the service hands it to the Node app to store). */
    save?: boolean;
    /** The saved conversation this turn continues. */
    conversationId?: number | null;
    /** "none" skips the model's thinking; left out, the service decides. */
    effort?: "none";
  },
  signal: AbortSignal,
  onText?: (replySoFar: string) => void
): Promise<{ text: string; conversationId: number | null }> {
  const base = configured().replace(/\/+$/, "");
  const response = await fetch(`${base}/api/chat`, {
    method: "POST",
    credentials: "include", // the session cookie is how the service knows who asks
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: input.messages,
      action: input.action,
      note_context: input.noteContext,
      stream: true,
      save: input.save || undefined,
      conversation_id: input.conversationId ?? undefined,
      effort: input.effort,
    }),
    signal,
  });

  if (!response.ok) {
    let detail: unknown;
    try {
      detail = (await response.json()).detail;
    } catch {
      // not JSON: fall through to the generic wording
    }
    // A 422's detail is a list of field errors, which means nothing to a person.
    const message =
      response.status === 422
        ? undefined
        : typeof detail === "string"
          ? detail
          : undefined;
    throw new ChatApiError(
      message ??
        STATUS_MESSAGES[response.status] ??
        "The AI assistant is unavailable right now. Try again in a moment."
    );
  }

  if (!response.body) {
    throw new ChatApiError("The assistant sent back an empty reply.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let finished = false;
  let conversationId: number | null = null;

  const handle = (frame: string) => {
    const line = frame.split("\n").find(l => l.startsWith("data:"));
    if (!line) return;
    let event: {
      delta?: unknown;
      done?: unknown;
      error?: unknown;
      conversation_id?: unknown;
    };
    try {
      event = JSON.parse(line.slice(5));
    } catch {
      throw new ChatApiError("The assistant's reply could not be read.");
    }
    if (typeof event.error === "string") throw new ChatApiError(event.error);
    if (typeof event.delta === "string") {
      text += event.delta;
      onText?.(text);
    }
    if (event.done) {
      finished = true;
      if (typeof event.conversation_id === "number") {
        conversationId = event.conversation_id;
      }
    }
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: !done });
    let boundary: number;
    while ((boundary = buffer.indexOf("\n\n")) !== -1) {
      handle(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
    }
    if (done) break;
  }
  if (buffer.trim()) handle(buffer);

  if (!text.trim()) {
    throw new ChatApiError("The assistant sent back an empty reply.");
  }
  if (!finished) {
    throw new ChatApiError("The reply was cut off. Try again.");
  }
  return { text, conversationId };
}
