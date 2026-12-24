import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatApiError, isChatApiConfigured, sendChatViaApi } from "./chatApi";
import { failureMessage } from "./chatComposer";

const signal = new AbortController().signal;

const frame = (event: object) => `data: ${JSON.stringify(event)}\n\n`;

/** A streamed response whose chunks arrive exactly as given. */
function sse(chunks: string[], status = 200) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
    { status, headers: { "Content-Type": "text/event-stream" } }
  );
}
const turns = [{ role: "user" as const, content: "hi" }];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("chat API", () => {
  it("is off unless VITE_CHAT_API_URL is set", () => {
    expect(isChatApiConfigured()).toBe(false);
    vi.stubEnv("VITE_CHAT_API_URL", "  ");
    expect(isChatApiConfigured()).toBe(false);
    vi.stubEnv("VITE_CHAT_API_URL", "/");
    expect(isChatApiConfigured()).toBe(true);
  });

  it("posts the transcript with the cookie and reads the reply", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "http://localhost:8000/");
    const fetchMock = vi.fn(async () =>
      sse([frame({ delta: "1" }), frame({ delta: "2" }), frame({ done: true })])
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendChatViaApi(
      { messages: turns, action: "rewrite", noteContext: "note" },
      signal
    );

    expect(result).toEqual({ text: "12", conversationId: null });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("http://localhost:8000/api/chat");
    expect(init.credentials).toBe("include");
    expect(JSON.parse(init.body as string)).toEqual({
      messages: turns,
      action: "rewrite",
      note_context: "note",
      stream: true,
    });
  });

  it("asks to save, names the conversation, and reads which one it landed in", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "/");
    const fetchMock = vi.fn(async () =>
      sse([frame({ delta: "ok" }), frame({ done: true, conversation_id: 42 })])
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendChatViaApi(
      { messages: turns, action: "ask", save: true, conversationId: 7 },
      signal
    );
    expect(result).toEqual({ text: "ok", conversationId: 42 });
    const init = (
      fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    )[1];
    expect(JSON.parse(init.body as string)).toMatchObject({
      save: true,
      conversation_id: 7,
    });
  });

  it("reports no conversation when the service kept nothing", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "/");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sse([
          frame({ delta: "ok" }),
          frame({ done: true, conversation_id: null }),
        ])
      )
    );
    const result = await sendChatViaApi(
      { messages: turns, action: "ask", save: true },
      signal
    );
    expect(result.conversationId).toBeNull();
  });

  it("uses this origin for a base of /", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "/");
    const fetchMock = vi.fn(async () =>
      sse([frame({ delta: "x" }), frame({ done: true })])
    );
    vi.stubGlobal("fetch", fetchMock);
    await sendChatViaApi({ messages: turns, action: "ask" }, signal);
    expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe("/api/chat");
  });

  it.each([
    [
      401,
      { detail: "Sign in to use the chatbot." },
      "Sign in to use the chatbot.",
    ],
    [
      422,
      { detail: [{ loc: ["body"], msg: "nope" }] },
      "That message could not be sent. Try a shorter one.",
    ],
    [
      429,
      { detail: "Too many requests. Please slow down." },
      "Too many requests. Please slow down.",
    ],
    [
      504,
      { detail: "The AI service took too long to answer. Try again." },
      "The AI service took too long to answer. Try again.",
    ],
  ])("says something readable for a %i", async (status, body, expected) => {
    vi.stubEnv("VITE_CHAT_API_URL", "/");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(body, { status }))
    );
    const error = await sendChatViaApi(
      { messages: turns, action: "ask" },
      signal
    ).catch(e => e);
    expect(error).toBeInstanceOf(ChatApiError);
    expect(failureMessage(error)).toBe(expected);
  });

  it("treats an empty reply as a failed turn", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "/");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ reply: "  " }))
    );
    await expect(
      sendChatViaApi({ messages: turns, action: "ask" }, signal)
    ).rejects.toBeInstanceOf(ChatApiError);
  });

  it("hands over the reply so far, even when an event is split across chunks", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "/");
    const whole =
      frame({ delta: "Hello, " }) +
      frame({ delta: "wörld" }) +
      frame({ done: true });
    // Cut inside the first frame and inside the two-byte "ö" of the second.
    const bytes = new TextEncoder().encode(whole);
    const first = whole.indexOf("Hello") + 3;
    const inO =
      new TextEncoder().encode(whole.slice(0, whole.indexOf("ö"))).length + 1;
    const pieces = [
      bytes.slice(0, first),
      bytes.slice(first, inO),
      bytes.slice(inO),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            new ReadableStream({
              start(c) {
                pieces.forEach(p => c.enqueue(p));
                c.close();
              },
            })
          )
      )
    );
    const seen: string[] = [];
    const result = await sendChatViaApi(
      { messages: turns, action: "ask" },
      signal,
      t => seen.push(t)
    );
    expect(seen).toEqual(["Hello, ", "Hello, wörld"]);
    expect(result.text).toBe("Hello, wörld");
  });

  it("turns an error event into its message, keeping nothing half written", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "/");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sse([
          frame({ delta: "partial" }),
          frame({ error: "The AI service failed to answer." }),
        ])
      )
    );
    const error = await sendChatViaApi(
      { messages: turns, action: "ask" },
      signal
    ).catch(e => e);
    expect(error).toBeInstanceOf(ChatApiError);
    expect(failureMessage(error)).toBe("The AI service failed to answer.");
  });

  it("says so when the stream ends without finishing", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "/");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => sse([frame({ delta: "half" })]))
    );
    const error = await sendChatViaApi(
      { messages: turns, action: "ask" },
      signal
    ).catch(e => e);
    expect(failureMessage(error)).toBe("The reply was cut off. Try again.");
  });

  it("passes an abort through as an AbortError, not a ChatApiError", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "/");
    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        controller.abort();
        throw new DOMException("aborted", "AbortError");
      })
    );
    const error = await sendChatViaApi(
      { messages: turns, action: "ask" },
      controller.signal
    ).catch(e => e);
    expect(error.name).toBe("AbortError");
  });

  it("sends an effort only when one is asked for", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "/");
    const fetchMock = vi.fn(async () =>
      sse([frame({ delta: "x" }), frame({ done: true })])
    );
    vi.stubGlobal("fetch", fetchMock);
    const bodyOf = (n: number) =>
      JSON.parse(
        (fetchMock.mock.calls[n] as unknown as [string, RequestInit])[1]
          .body as string
      );

    await sendChatViaApi({ messages: turns, action: "ask" }, signal);
    await sendChatViaApi(
      { messages: turns, action: "ask", effort: "none" },
      signal
    );

    expect("effort" in bodyOf(0)).toBe(false);
    expect(bodyOf(1).effort).toBe("none");
  });
});
