/**
 * The chat box against the Python chat service (`lib/chatApi.ts`).
 *
 * Needs a build made with `VITE_CHAT_API_URL=/` — that value is baked into the
 * bundle, so the suite's usual `pnpm build` cannot exercise it, and the test
 * skips itself (saying why) when the build is the default one. CI's build step
 * sets it.
 *
 * The page is signed in by answering `auth.me` in the browser, and the
 * service by answering `/api/chat`: this suite has no database and no Python
 * process, so what it proves is the page's wiring — which backend a turn goes
 * to, what it carries, what the box shows — not the service itself, whose own
 * tests are in `backend/tests`.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page, type Route } from "@playwright/test";
import { createBlankNote, openLocalWorkspace } from "./helpers";

const USER = {
  id: 1,
  name: "Test User",
  email: "e2e@example.com",
  loginMethod: "email",
};

/**
 * Answer every tRPC call in the browser: `auth.me` as a signed-in user, the rest
 * with a plain "not found". Letting the others reach the server would not help
 * (it has no database) and a 401 from one would send the page to the login page.
 */
async function signIn(page: Page) {
  await page.route("**/api/trpc/**", async (route: Route) => {
    const procedures = new URL(route.request().url()).pathname
      .replace("/api/trpc/", "")
      .split(",");
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        procedures.map(name =>
          name === "auth.me"
            ? { result: { data: { json: USER } } }
            : {
                error: {
                  json: {
                    message: "not stubbed",
                    code: -32004,
                    data: { code: "NOT_FOUND", httpStatus: 404 },
                  },
                },
              }
        )
      ),
    });
  });
}

async function openChat(page: Page) {
  await signIn(page);
  await openLocalWorkspace(page);
  await createBlankNote(page);
  await page.getByText("AI assistant", { exact: true }).first().click();
  test.skip(
    (await page.locator('[data-chat-backend="python"]').count()) === 0,
    "built without VITE_CHAT_API_URL=/ — rebuild with it set to run this"
  );
}

test("a chat turn goes to /api/chat with the note, and the reply shows", async ({
  page,
}) => {
  const bodies: unknown[] = [];
  await page.route("**/api/chat", async route => {
    bodies.push(route.request().postDataJSON());
    await route.fulfill({
      // The service answers with server-sent events; Playwright can only hand
      // the browser the whole body at once, which still goes through the real
      // reader and parser.
      contentType: "text/event-stream",
      body: [{ delta: "7 plus 5 " }, { delta: "is 12." }, { done: true }]
        .map(event => `data: ${JSON.stringify(event)}\n\n`)
        .join(""),
    });
  });

  await openChat(page);
  await page.getByPlaceholder("Ask the assistant…").fill("What is 7 plus 5?");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByText("7 plus 5 is 12.")).toBeVisible();
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({
    messages: [{ role: "user", content: "What is 7 plus 5?" }],
    action: "ask",
    stream: true,
    save: true,
  });
  expect((bodies[0] as { note_context: string }).note_context).toContain(
    "Note Title"
  );
  await expect(page.getByLabel("Save this chat")).toBeChecked();
});

test("a refusal puts the message back and says why", async ({ page }) => {
  await page.route("**/api/chat", route =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ detail: "Sign in to use the chatbot." }),
    })
  );

  await openChat(page);
  const box = page.getByPlaceholder("Ask the assistant…");
  await box.fill("hello there");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByText("Sign in to use the chatbot.")).toBeVisible();
  await expect(box).toHaveValue("hello there");
});

/**
 * The reply is on screen while it is still being written.
 *
 * `route.fulfill` can only hand the browser a whole body, so the two tests above
 * never see a reply arrive in pieces. This one stands up a real HTTP server that
 * sends the first piece, then holds the connection open until the test lets go,
 * and sends the browser there instead (`route.continue` with another URL): what
 * the page shows in between is what a person waiting on a slow model sees.
 */
test("a reply shows as it is written, and its buttons wait for the end", async ({
  page,
}) => {
  let release!: () => void;
  const released = new Promise<void>(resolve => (release = resolve));
  const frame = (event: object) => `data: ${JSON.stringify(event)}\n\n`;

  let requests = 0;
  const server: Server = createServer((_req, res) => {
    requests += 1;
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
    });
    res.write(frame({ delta: "The first half " }));
    void released.then(() => {
      res.write(frame({ delta: "and the second." }));
      res.end(frame({ done: true, conversation_id: null }));
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  try {
    await page.route("**/api/chat", route =>
      route.continue({ url: `http://127.0.0.1:${port}/api/chat` })
    );

    await openChat(page);
    await page
      .getByPlaceholder("Ask the assistant…")
      .fill("Say it in two parts.");
    await page.getByRole("button", { name: "Send" }).click();

    // Half the reply, while the connection is still open.
    await expect(page.getByText("The first half")).toBeVisible();
    await expect(page.getByText("The assistant is writing…")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Insert in note" })
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();

    release();

    await expect(
      page.getByText("The first half and the second.")
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Insert in note" })
    ).toBeVisible();
    await expect(page.getByText("The assistant is writing…")).toHaveCount(0);
    expect(requests).toBe(1); // it really went to the held-open server
  } finally {
    release();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
