/**
 * With VITE_CHAT_API_URL set the chat box sends turns to the Python service and
 * not to tRPC. Saving still works: the service reports which saved conversation
 * an exchange landed in, and the box names it on the next turn.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

const trpcChat = vi.hoisted(() => vi.fn());
const chatQuery = vi.hoisted(() =>
  vi.fn(() => ({ data: [], refetch: vi.fn() }))
);

vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: any) => <div>{children}</div>,
  SelectTrigger: ({ children }: any) => <div>{children}</div>,
  SelectValue: () => null,
  SelectContent: ({ children }: any) => <div>{children}</div>,
  SelectItem: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ isAuthenticated: true }),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      ai: {
        chatHistory: { fetch: vi.fn() },
        chatConversations: { invalidate: vi.fn() },
      },
      client: { ai: { chat: { mutate: trpcChat } } },
    }),
    ai: {
      chatConversations: { useQuery: chatQuery },
      renameChat: { useMutation: () => ({ mutateAsync: vi.fn() }) },
      deleteChat: { useMutation: () => ({ mutateAsync: vi.fn() }) },
    },
  },
}));

beforeEach(() => {
  vi.stubEnv("VITE_CHAT_API_URL", "/");
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  localStorage.clear(); // the quick-answers choice is remembered per device
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("AIChatBox against the chat API", () => {
  it("sends the turn to /api/chat and shows the reply as it is written, never calling tRPC", async () => {
    const encoder = new TextEncoder();
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        stream = controller;
      },
    });
    const send = (event: object) =>
      stream.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
    const fetchMock = vi.fn(async () => new Response(body));
    vi.stubGlobal("fetch", fetchMock);
    const { AIChatBox } = await import("./AIChatBox");

    render(<AIChatBox noteContent="my note" onInsert={() => {}} />);
    fireEvent.click(screen.getByText("AI assistant"));

    expect(screen.getByText("Save this chat")).toBeTruthy();
    expect(chatQuery).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ enabled: true })
    );

    fireEvent.change(screen.getByPlaceholderText("Ask the assistant…"), {
      target: { value: "What is 7 plus 5?" },
    });
    fireEvent.click(screen.getByText("Send"));

    // Nothing has arrived: it is thinking, not writing.
    expect(screen.getByText("The assistant is thinking…")).toBeTruthy();
    expect(screen.queryByText("The assistant is writing…")).toBeNull();

    // Half the reply is on screen while the rest is still coming, without
    // the buttons that would act on it.
    await act(async () => send({ delta: "7 plus 5 " }));
    await waitFor(() => expect(screen.getByText("7 plus 5")).toBeTruthy());
    expect(screen.queryByText("Insert in note")).toBeNull();
    expect(screen.getByText("The assistant is writing…")).toBeTruthy();
    expect(screen.queryByText("The assistant is thinking…")).toBeNull();

    await act(async () => {
      send({ delta: "is 12." });
      send({ done: true });
      stream.close();
    });
    await waitFor(() =>
      expect(screen.getByText("7 plus 5 is 12.")).toBeTruthy()
    );
    await waitFor(() =>
      expect(screen.getByText("Insert in note")).toBeTruthy()
    );
    expect(screen.queryByText("The assistant is writing…")).toBeNull();

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/chat");
    expect(JSON.parse(init.body as string)).toEqual({
      messages: [{ role: "user", content: "What is 7 plus 5?" }],
      action: "ask",
      note_context: "my note",
      stream: true,
      save: true,
    });
    expect(trpcChat).not.toHaveBeenCalled();
  });

  it("carries the saved conversation's id into the next turn, and sends nothing when saving is off", async () => {
    const encoder = new TextEncoder();
    const reply = (event: object) =>
      new Response(
        new ReadableStream({
          start(c) {
            for (const e of [{ delta: "ok" }, event]) {
              c.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
            }
            c.close();
          },
        })
      );
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () =>
        reply({ done: true, conversation_id: 42 })
      )
      .mockImplementationOnce(async () =>
        reply({ done: true, conversation_id: 42 })
      )
      .mockImplementationOnce(async () =>
        reply({ done: true, conversation_id: null })
      );
    vi.stubGlobal("fetch", fetchMock);
    const { AIChatBox } = await import("./AIChatBox");

    render(<AIChatBox noteContent="" onInsert={() => {}} />);
    fireEvent.click(screen.getByText("AI assistant"));
    const box = screen.getByPlaceholderText("Ask the assistant…");
    const ask = async (text: string, replies: number) => {
      fireEvent.change(box, { target: { value: text } });
      fireEvent.click(screen.getByText("Send"));
      await waitFor(() =>
        expect(screen.getAllByText("ok")).toHaveLength(replies)
      );
    };
    const body = (n: number) =>
      JSON.parse(
        (fetchMock.mock.calls[n] as unknown as [string, RequestInit])[1]
          .body as string
      );

    await ask("first", 1);
    await ask("second", 2);

    expect(body(0).conversation_id).toBeUndefined();
    expect(body(1)).toMatchObject({ save: true, conversation_id: 42 });
    expect(body(1).messages).toHaveLength(3); // the whole transcript, not only the new turn

    // Turning saving off detaches from the stored conversation, as it always has.
    fireEvent.click(screen.getByLabelText("Save this chat"));
    await ask("third", 3);
    expect(body(2).save).toBeUndefined();
    expect(body(2).conversation_id).toBeUndefined();
  });

  it("takes a half-written reply back out when the stream fails", async () => {
    const encoder = new TextEncoder();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            new ReadableStream({
              start(c) {
                c.enqueue(
                  encoder.encode(
                    `data: ${JSON.stringify({ delta: "half a rep" })}\n\n`
                  )
                );
                c.enqueue(
                  encoder.encode(
                    `data: ${JSON.stringify({ error: "The AI service failed to answer." })}\n\n`
                  )
                );
                c.close();
              },
            })
          )
      )
    );
    const { AIChatBox } = await import("./AIChatBox");

    render(<AIChatBox noteContent="" onInsert={() => {}} />);
    fireEvent.click(screen.getByText("AI assistant"));
    const box = screen.getByPlaceholderText(
      "Ask the assistant…"
    ) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "ask me" } });
    fireEvent.click(screen.getByText("Send"));

    await waitFor(() => expect(box.value).toBe("ask me"));
    expect(screen.queryByText(/half a rep/)).toBeNull();
  });

  it("puts the message back and says why when the service refuses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { detail: "Sign in to use the chatbot." },
          { status: 401 }
        )
      )
    );
    const { AIChatBox } = await import("./AIChatBox");

    render(<AIChatBox noteContent="" onInsert={() => {}} />);
    fireEvent.click(screen.getByText("AI assistant"));
    const box = screen.getByPlaceholderText(
      "Ask the assistant…"
    ) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "hello" } });
    fireEvent.click(screen.getByText("Send"));

    await waitFor(() => expect(box.value).toBe("hello"));
    expect(trpcChat).not.toHaveBeenCalled();
  });

  it("offers quick answers, sends them as no thinking, and remembers the choice", async () => {
    const encoder = new TextEncoder();
    const fetchMock = vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            start(c) {
              for (const e of [{ delta: "ok" }, { done: true }]) {
                c.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
              }
              c.close();
            },
          })
        )
    );
    vi.stubGlobal("fetch", fetchMock);
    const { AIChatBox } = await import("./AIChatBox");
    const bodyOf = (n: number) =>
      JSON.parse(
        (fetchMock.mock.calls[n] as unknown as [string, RequestInit])[1]
          .body as string
      );

    const first = render(<AIChatBox noteContent="" onInsert={() => {}} />);
    fireEvent.click(screen.getByText("AI assistant"));
    const box = screen.getByPlaceholderText("Ask the assistant…");
    const quick = screen.getByLabelText("Quick answers") as HTMLInputElement;
    expect(quick.checked).toBe(false); // thinking is the default

    fireEvent.change(box, { target: { value: "careful" } });
    fireEvent.click(screen.getByText("Send"));
    await waitFor(() => expect(screen.getByText("ok")).toBeTruthy());
    expect("effort" in bodyOf(0)).toBe(false);

    fireEvent.click(quick);
    fireEvent.change(box, { target: { value: "fast" } });
    fireEvent.click(screen.getByText("Send"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(bodyOf(1).effort).toBe("none");

    // Remembered on this device: a new box starts with it on.
    first.unmount();
    render(<AIChatBox noteContent="" onInsert={() => {}} />);
    fireEvent.click(screen.getByText("AI assistant"));
    expect(
      (screen.getByLabelText("Quick answers") as HTMLInputElement).checked
    ).toBe(true);
  });
});
