/**
 * Pure decisions made before sending, kept testable. Limits are in
 * shared/chat.ts.
 */

import { ChatApiError } from "./chatApi";
import { TRPCClientError } from "@trpc/client";
import {
  CHAT_LIMITS,
  chatPayloadSize,
  cutUnits,
  type ChatTurn,
} from "@shared/chat";

/** Room for an action's lead-in text. */
const PROMPT_OVERHEAD = 40;

const UNREACHABLE =
  "The assistant could not be reached. Check your connection and try again.";

export type ComposerState = {
  /** The note can be attached without pushing the request over the limit. */
  noteFits: boolean;
  /**
   * The conversation is full. Judged without the draft, or the textarea
   * would vanish mid-typing.
   */
  isFull: boolean;
  /** This particular message still fits. Says whether Send can do anything. */
  draftFits: boolean;
};

/** Worked out before sending, since the server refuses oversized requests. */
export function composerState(input: {
  draft: string;
  messages: ChatTurn[];
  note: string;
}): ComposerState {
  const { draft, messages, note } = input;

  const withNote = chatPayloadSize({
    message: draft,
    history: messages,
    noteContext: note,
  });
  const conversationOnly = chatPayloadSize({ message: "", history: messages });
  const noteFits = note.length > 0 && withNote <= CHAT_LIMITS.total;

  return {
    noteFits,
    isFull:
      messages.length >= CHAT_LIMITS.turns ||
      conversationOnly >= CHAT_LIMITS.total,
    draftFits:
      (noteFits
        ? withNote
        : chatPayloadSize({ message: draft, history: messages })) <=
      CHAT_LIMITS.total,
  };
}

/** Takes the message about to be sent, which quick actions build themselves. */
export function fits(payload: {
  message: string;
  messages: ChatTurn[];
  note: string;
}): boolean {
  return (
    chatPayloadSize({
      message: payload.message,
      history: payload.messages,
      noteContext: payload.note,
    }) <= CHAT_LIMITS.total
  );
}

/** The selection, else the note, else null. */
export function actionSubject(
  selectedText: string | undefined,
  note: string
): string | null {
  const subject = cutUnits(
    selectedText?.trim() || note.trim(),
    CHAT_LIMITS.message - PROMPT_OVERHEAD
  );

  return subject.length > 0 ? subject : null;
}

/** Pass server errors through; add messages for cancel and network failure. */
export function failureMessage(error: unknown): string {
  if (error instanceof ChatApiError) return error.message;

  if (error instanceof Error && error.name === "AbortError") {
    return "Stopped.";
  }

  if (error instanceof TRPCClientError) {
    // No `data` means the server never answered.
    return error.data ? error.message : UNREACHABLE;
  }

  return UNREACHABLE;
}
