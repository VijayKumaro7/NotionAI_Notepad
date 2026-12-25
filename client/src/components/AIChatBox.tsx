import { getStored, setStored } from "@/lib/safeStorage";
import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CornerDownLeft,
  Lightbulb,
  MessageSquare,
  Pencil,
  PenLine,
  Plus,
  ScrollText,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from "lucide-react";
import { CHAT_LIMITS, cutUnits, type ChatTurn } from "@shared/chat";
import {
  actionSubject,
  composerState,
  failureMessage,
  fits,
} from "@/lib/chatComposer";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { createInFlight } from "@/lib/inFlight";
import { isChatApiConfigured, sendChatViaApi } from "@/lib/chatApi";
import { copyToClipboard } from "@/lib/clipboard";
import { toast } from "sonner";

const SAVE_CHATS_KEY = "ai-chat-save";
const QUICK_ANSWERS_KEY = "ai-chat-quick";

/** Chat turns go to the Python service when it is configured; it saves through the Node app. */
const viaChatApi = isChatApiConfigured();

/**
 * `action` names a prompt held by the server (server/chat.ts ACTIONS), so a
 * button cannot write instructions. `needsText` actions work on the
 * selection, else the note.
 */
const QUICK_ACTIONS = [
  {
    action: "summarize" as const,
    label: "Summarise chat",
    icon: ScrollText,
    needsText: false,
    prompt: () => "Summarise this conversation.",
  },
  {
    action: "rewrite" as const,
    label: "Rewrite",
    icon: Wand2,
    needsText: true,
    prompt: (text: string) => `Rewrite this:\n\n${text}`,
  },
  {
    action: "explain" as const,
    label: "Explain",
    icon: Sparkles,
    needsText: true,
    prompt: (text: string) => `Explain this:\n\n${text}`,
  },
  {
    action: "analyse" as const,
    label: "Analyse",
    icon: BarChart3,
    needsText: true,
    prompt: (text: string) => `Analyse this:\n\n${text}`,
  },
  {
    action: "brainstorm" as const,
    label: "Brainstorm",
    icon: Lightbulb,
    needsText: true,
    prompt: (text: string) => `Brainstorm ideas about this:\n\n${text}`,
  },
];

interface AIChatBoxProps {
  /** The open note, offered to the assistant as context. */
  noteContent: string;
  /** What the person has highlighted in the editor, if anything. */
  selectedText?: string;
  onInsert: (text: string) => void;
}

export function AIChatBox({
  noteContent,
  selectedText,
  onInsert,
}: AIChatBoxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [useNote, setUseNote] = useState(true);
  /**
   * The saved conversation for this transcript; null until the server
   * stores it.
   */
  const [conversationId, setConversationId] = useState<number | null>(null);
  /**
   * Saved chats are readable by the server, unlike notes, so saving is
   * opt-out.
   */
  const [saving, setSaving] = useState(
    () => getStored(SAVE_CHATS_KEY) !== "off"
  );
  /** Skips model reasoning. Only the Python service supports it. */
  const [quick, setQuick] = useState(
    () => viaChatApi && getStored(QUICK_ANSWERS_KEY) === "on"
  );
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  /**
   * Not `mutation.isPending`: cancelling needs a per-request AbortSignal,
   * which only the vanilla client accepts.
   */
  const [generating, setGenerating] = useState(false);
  const inFlight = useMemo(createInFlight, []);
  /**
   * Restores transcript and composer on Stop. The request's catch is not
   * enough: a reply already on its way makes nothing reject.
   */
  const restoreTurn = useRef<(() => void) | null>(null);
  const transcriptEnd = useRef<HTMLDivElement>(null);
  /**
   * The conversation being fetched. The fetch cannot be aborted, so check
   * this before writing, or the last to resolve wins.
   */
  const openingConversationId = useRef<number | null>(null);

  const utils = trpc.useUtils();
  // A protected query, and a 401 from one trips the global unauthorized
  // handler, which would send a demo visitor to the login page.
  const { isAuthenticated } = useAuth();

  const conversations = trpc.ai.chatConversations.useQuery(undefined, {
    retry: false,
    enabled: isAuthenticated,
  });
  const rename = trpc.ai.renameChat.useMutation();
  const remove = trpc.ai.deleteChat.useMutation();

  const saved = conversations.data ?? [];
  const current = saved.find(c => c.id === conversationId);

  const note = cutUnits(noteContent.trim(), CHAT_LIMITS.noteContext);

  // Worked out before sending and shown, rather than discovered as an error
  // afterwards — see client/src/lib/chatComposer.ts.
  const { noteFits, isFull, draftFits } = composerState({
    draft,
    messages,
    note,
  });
  const attachesNote = useNote && noteFits;
  // The Python service shows nothing while the model reasons, so say
  // "thinking".
  const replyStarted = messages[messages.length - 1]?.role === "assistant";
  const progressLabel =
    viaChatApi && !replyStarted
      ? "The assistant is thinking…"
      : "The assistant is writing…";

  useEffect(() => {
    transcriptEnd.current?.scrollIntoView({ block: "end" });
  }, [messages, generating]);

  useEffect(() => {
    setStored(SAVE_CHATS_KEY, saving ? "on" : "off");
  }, [saving]);

  useEffect(() => {
    if (viaChatApi) setStored(QUICK_ANSWERS_KEY, quick ? "on" : "off");
  }, [quick]);

  // Closing the note, or the panel, should not leave a request running against
  // a component that is gone — React would warn, and nobody is waiting for it.
  useEffect(
    () => () => {
      inFlight.abandon();
    },
    [inFlight]
  );

  /**
   * Turning saving off detaches from the stored conversation; it does not
   * delete it.
   */
  /**
   * Drop the handle as well as aborting, or the rejected request restores
   * the abandoned transcript.
   */
  const abandonTurn = useCallback(() => {
    inFlight.abandon();
    // Dropped, not run: the caller is leaving the conversation on purpose.
    restoreTurn.current = null;
    setGenerating(false);
    // A conversation still loading must not write over what comes next.
    openingConversationId.current = null;
  }, [inFlight]);

  const setSavingChoice = useCallback(
    (next: boolean) => {
      setSaving(next);
      if (!next) {
        // Otherwise the reply re-attaches the detached chat and later turns
        // fail.
        abandonTurn();
        setConversationId(null);
      }
    },
    [abandonTurn]
  );

  const startNewChat = useCallback(() => {
    // A turn still running belongs to the conversation being left behind.
    abandonTurn();
    setMessages([]);
    setDraft("");
    setConversationId(null);
    setRenaming(null);
    setConfirmingDelete(false);
  }, [abandonTurn]);

  const openConversation = useCallback(
    async (id: number) => {
      // Whatever was being written belongs to the conversation being left.
      abandonTurn();
      setRenaming(null);
      setConfirmingDelete(false);
      openingConversationId.current = id;
      try {
        const stored = await utils.ai.chatHistory.fetch({ conversationId: id });
        // A later click, or leaving the box altogether, has since asked for
        // something else — this reply is nobody's.
        if (openingConversationId.current !== id) return;
        setMessages(stored.map(({ role, content }) => ({ role, content })));
        setConversationId(id);
        setDraft("");
        // Continuing a saved conversation is asking for it to be kept.
        setSaving(true);
      } catch (error) {
        if (openingConversationId.current !== id) return;
        toast.error(
          error instanceof Error ? error.message : "Could not open that chat"
        );
        void conversations.refetch();
      }
    },
    [utils, conversations, abandonTurn]
  );

  /** Stop keeps the message and draft. The model call is already paid for. */
  const stop = useCallback(() => {
    // Let go too: the reply may already be on its way.
    if (!inFlight.abandon()) return;
    restoreTurn.current?.();
    restoreTurn.current = null;
    setGenerating(false);
    // Said here rather than left to the request's catch, which never runs when
    // the reply wins the race.
    toast("Stopped.");
  }, [inFlight]);

  /**
   * Send one turn. `action` shapes the reply on the server; `text` is what
   * the transcript shows.
   */
  const send = useCallback(
    async (
      text: string,
      action: (typeof QUICK_ACTIONS)[number]["action"] | "ask" = "ask"
    ) => {
      const message = text.trim();
      if (!message || generating || isFull) return;

      // Asked with the message about to be sent. An action builds its own from
      // the selection, so whether the draft fitted says nothing about it.
      if (!fits({ message, messages, note: attachesNote ? note : "" })) {
        toast.error(
          "That is too much for one turn. Select a shorter passage, or start a new chat."
        );
        return;
      }

      // The turn goes up before the reply comes back, so the transcript reads
      // as a conversation rather than jumping two messages at a time.
      const history = messages;
      setMessages([...history, { role: "user", content: message }]);
      setDraft("");

      const attempt = inFlight.start();
      // The turn did not happen: restore the transcript and the message.
      const restore = () => {
        setMessages(history);
        setDraft(message);
      };
      restoreTurn.current = restore;
      setGenerating(true);

      try {
        const result = viaChatApi
          ? {
              ...(await sendChatViaApi(
                {
                  messages: [...history, { role: "user", content: message }],
                  action,
                  noteContext: attachesNote ? note : undefined,
                  save: saving,
                  conversationId,
                  effort: quick ? "none" : undefined,
                },
                attempt.signal,
                // The reply is shown as it is written, by the turn still being
                // waited on and nobody else (the same rule as the final write).
                reply => {
                  if (!inFlight.owns(attempt)) return;
                  setMessages([
                    ...history,
                    { role: "user", content: message },
                    { role: "assistant", content: reply },
                  ]);
                }
              )),
            }
          : await utils.client.ai.chat.mutate(
              {
                message,
                action,
                // A saved conversation carries its own past; the server reads it
                // and refuses a request that sends both.
                history: conversationId ? [] : history,
                noteContext: attachesNote ? note : undefined,
                conversationId: conversationId ?? undefined,
                save: saving,
              },
              { signal: attempt.signal }
            );

        // Only the turn still awaited may write; a late reply belongs to a
        // conversation that has moved on.
        if (!inFlight.owns(attempt)) return;

        // Streamed replies are already in the transcript, written as they came.
        if (!viaChatApi) {
          setMessages(transcript => [
            ...transcript,
            { role: "assistant", content: result.text },
          ]);
        }
        if (result.conversationId !== null) {
          setConversationId(result.conversationId);
          void utils.ai.chatConversations.invalidate();
        }
      } catch (error) {
        // A stop has already put the box back and said so; an unmount has no
        // box left to put anything into.
        if (attempt.signal.aborted) return;

        // Same for failures: do not restore into a box that has moved on.
        if (!inFlight.owns(attempt)) return;

        restore();
        toast.error(failureMessage(error));
      } finally {
        // Only the turn still being waited on: a stop followed quickly by a
        // new send must not have the old request switch the new one off.
        if (inFlight.settle(attempt)) {
          restoreTurn.current = null;
          setGenerating(false);
        }
      }
    },
    [
      messages,
      generating,
      isFull,
      attachesNote,
      note,
      conversationId,
      saving,
      quick,
      utils,
      inFlight,
    ]
  );

  /**
   * Run a bar action on the selection, else the note; say so if both are
   * empty.
   */
  const runAction = useCallback(
    (quick: (typeof QUICK_ACTIONS)[number]) => {
      if (!quick.needsText) {
        if (messages.length === 0) {
          toast.error("There is no conversation to summarise yet");
          return;
        }
        void send(quick.prompt(""), quick.action);
        return;
      }

      const subject = actionSubject(selectedText, note);
      if (!subject) {
        toast.error("Select some text, or write something in the note first");
        return;
      }

      void send(quick.prompt(subject), quick.action);
    },
    [messages, note, selectedText, send]
  );

  const saveTitle = useCallback(async () => {
    const title = renaming?.trim();
    setRenaming(null);
    if (!conversationId || !title || title === current?.title) return;

    try {
      await rename.mutateAsync({ conversationId, title });
      await utils.ai.chatConversations.invalidate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Rename failed");
    }
  }, [renaming, conversationId, current, rename, utils]);

  const deleteConversation = useCallback(async () => {
    if (!conversationId) return;

    try {
      await remove.mutateAsync({ conversationId });
      await utils.ai.chatConversations.invalidate();
      startNewChat();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delete failed");
    }
  }, [conversationId, remove, utils, startNewChat]);

  const copy = useCallback(async (text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) toast.success("Copied to clipboard");
    else toast.error("Could not copy — select the text and copy it manually.");
  }, []);

  return (
    // No `h-full`: flexbox would compress the card and cut off the composer.
    <div
      data-chat-backend={viaChatApi ? "python" : "trpc"}
      className="bg-card border border-border rounded-lg flex flex-col shrink-0 overflow-hidden"
    >
      {/* Header */}
      <div
        className="p-4 border-b border-border cursor-pointer hover:bg-muted/30 flex items-center justify-between gap-2 transition-colors duration-200"
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-5 h-5 text-accent shrink-0" />
          <h3 className="text-base font-semibold text-foreground truncate">
            {current?.title ?? "AI assistant"}
          </h3>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {messages.length > 0 && (
            <button
              className="btn-notion-secondary btn-notion-sm"
              aria-label="New chat"
              onClick={event => {
                event.stopPropagation();
                startNewChat();
              }}
            >
              <Plus className="w-4 h-4" />
            </button>
          )}
          {isOpen ? (
            <ChevronUp className="w-4 h-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          )}
        </div>
      </div>

      {isOpen && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Saved conversations */}
          {saved.length > 0 && (
            <div className="p-4 border-b border-border space-y-2">
              <Select
                value={conversationId ? String(conversationId) : ""}
                disabled={generating}
                onValueChange={value => void openConversation(Number(value))}
              >
                <SelectTrigger variant="notion" className="w-full">
                  <SelectValue placeholder="Saved chats" />
                </SelectTrigger>
                <SelectContent>
                  {saved.map(conversation => (
                    <SelectItem
                      key={conversation.id}
                      value={String(conversation.id)}
                    >
                      {conversation.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {current &&
                (renaming !== null ? (
                  <div className="flex gap-2">
                    <Input
                      value={renaming}
                      autoFocus
                      maxLength={200}
                      onChange={e => setRenaming(e.target.value)}
                      onKeyDown={event => {
                        if (event.key === "Enter") void saveTitle();
                        if (event.key === "Escape") setRenaming(null);
                      }}
                      variant="notion"
                      className="text-sm"
                    />
                    <button
                      className="btn-notion btn-notion-sm"
                      aria-label="Save title"
                      onClick={() => void saveTitle()}
                    >
                      <Check className="w-4 h-4" />
                    </button>
                  </div>
                ) : confirmingDelete ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">
                      Delete this chat for good?
                    </span>
                    <div className="flex gap-2">
                      <button
                        className="btn-notion btn-notion-sm"
                        onClick={() => void deleteConversation()}
                      >
                        Delete
                      </button>
                      <button
                        className="btn-notion-secondary btn-notion-sm"
                        onClick={() => setConfirmingDelete(false)}
                      >
                        Keep
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button
                      className="btn-notion-secondary btn-notion-sm"
                      onClick={() => setRenaming(current.title)}
                    >
                      <Pencil className="w-4 h-4 mr-2" />
                      Rename
                    </button>
                    <button
                      className="btn-notion-secondary btn-notion-sm"
                      onClick={() => setConfirmingDelete(true)}
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      Delete
                    </button>
                  </div>
                ))}
            </div>
          )}

          {/* Transcript */}
          <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3 min-h-40 max-h-96">
            {messages.length === 0 && !generating && (
              <p className="text-sm text-muted-foreground">
                Ask about this note, or anything you are trying to write.
              </p>
            )}

            {messages.map((message, index) => (
              <div
                key={index}
                // Indent, background and border all differ, and the label
                // covers those who cannot see colour.
                className={
                  message.role === "user"
                    ? "ml-6 bg-accent/10 border border-accent/20 rounded-lg p-3"
                    : "mr-2 bg-muted/20 border-l-2 border-l-accent border-y border-r border-border/50 rounded-lg p-3"
                }
              >
                {message.role === "assistant" && (
                  <div className="flex items-center gap-1.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-accent">
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                    AI assistant
                  </div>
                )}
                <p
                  className="text-sm whitespace-pre-wrap break-words text-foreground"
                  aria-label={
                    message.role === "assistant"
                      ? "AI-generated reply"
                      : undefined
                  }
                >
                  {message.content}
                </p>
                {message.role === "assistant" &&
                  // Not while it is still being written: Insert would take half a reply.
                  !(generating && index === messages.length - 1) && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      <button
                        className="btn-notion-secondary btn-notion-sm"
                        onClick={() => onInsert(message.content)}
                      >
                        Insert in note
                      </button>
                      {/* Or put the reply in the composer to edit before
                          asking again. */}
                      <button
                        className="btn-notion-secondary btn-notion-sm"
                        onClick={() => setDraft(message.content)}
                      >
                        <PenLine className="w-4 h-4 mr-2" />
                        Edit as draft
                      </button>
                      <button
                        className="btn-notion-secondary btn-notion-sm"
                        aria-label="Copy reply"
                        onClick={() => copy(message.content)}
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                    </div>
                  )}
              </div>
            ))}

            {generating && (
              <div
                className="flex items-center justify-between gap-3"
                role="status"
                aria-live="polite"
              >
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span className="flex gap-1" aria-hidden="true">
                    {[0, 1, 2].map(dot => (
                      <span
                        key={dot}
                        className="w-1.5 h-1.5 rounded-full bg-accent motion-safe:animate-bounce"
                        style={{ animationDelay: `${dot * 150}ms` }}
                      />
                    ))}
                  </span>
                  {progressLabel}
                </span>
                <button
                  className="btn-notion-secondary btn-notion-sm"
                  onClick={stop}
                >
                  <Square className="w-3 h-3 mr-2" />
                  Stop
                </button>
              </div>
            )}

            <div ref={transcriptEnd} />
          </div>

          {/* Composer */}
          <div className="p-4 border-t border-border space-y-2">
            {isFull ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  This conversation is as long as the assistant can hold. Start
                  a new one to carry on — this one stays saved.
                </p>
                <button
                  onClick={startNewChat}
                  className="btn-notion btn-notion-sm"
                >
                  <Plus className="w-4 h-4 mr-2" />
                  New chat
                </button>
              </div>
            ) : (
              <>
                {/* Actions sit in the chat and wrap to fit narrow columns. */}
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_ACTIONS.map(quick => (
                    <button
                      key={quick.action}
                      type="button"
                      disabled={generating}
                      onClick={() => runAction(quick)}
                      title={
                        quick.needsText
                          ? selectedText?.trim()
                            ? "Runs on the selected text"
                            : "Runs on this note"
                          : "Runs on this conversation"
                      }
                      className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/30 px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-accent/10 hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <quick.icon className="w-3.5 h-3.5 text-accent" />
                      {quick.label}
                    </button>
                  ))}
                </div>

                {selectedText?.trim() && (
                  <p className="text-xs text-muted-foreground">
                    Actions will use your selection (
                    {selectedText.trim().length}{" "}
                    {selectedText.trim().length === 1
                      ? "character"
                      : "characters"}
                    ).
                  </p>
                )}

                <Textarea
                  placeholder="Ask the assistant…"
                  value={draft}
                  maxLength={CHAT_LIMITS.message}
                  onChange={e => setDraft(e.target.value)}
                  onKeyDown={event => {
                    // Enter sends, shift+Enter breaks the line. The reverse
                    // makes a chat box feel like a form.
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void send(draft);
                    }
                  }}
                  variant="notion"
                  className="text-sm"
                  rows={3}
                />

                <div className="flex items-end justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    {note.length === 0 ? (
                      <span className="block text-xs text-muted-foreground">
                        This note is empty
                      </span>
                    ) : noteFits ? (
                      <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useNote}
                          onChange={e => setUseNote(e.target.checked)}
                          className="accent-accent"
                        />
                        Use this note as context
                      </label>
                    ) : (
                      // Say so, or the answer looks like a bad model rather
                      // than a size limit.
                      <span className="block text-xs text-muted-foreground">
                        Note too long to include — select a section and paste it
                      </span>
                    )}

                    <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saving}
                        onChange={e => setSavingChoice(e.target.checked)}
                        className="accent-accent"
                      />
                      Save this chat
                    </label>
                    {viaChatApi && (
                      <label
                        className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer"
                        title="Skips the model's thinking before it answers: faster and cheaper, but less careful on hard questions."
                      >
                        <input
                          type="checkbox"
                          checked={quick}
                          onChange={e => setQuick(e.target.checked)}
                          className="accent-accent"
                        />
                        Quick answers
                      </label>
                    )}
                  </div>

                  <button
                    onClick={() => void send(draft)}
                    disabled={generating || !draft.trim() || !draftFits}
                    className="btn-notion btn-notion-sm"
                  >
                    {generating ? (
                      <Spinner />
                    ) : (
                      <>
                        <CornerDownLeft className="w-4 h-4 mr-2" />
                        Send
                      </>
                    )}
                  </button>
                </div>

                {!saving && (
                  // Saved chats are not encrypted, so say what off means.
                  <p className="text-xs text-muted-foreground">
                    Not saved — this chat stays on this device and is gone when
                    you reload.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
