/**
 * The core local-first loop, in a real browser, against the real build.
 *
 * See `playwright.config.ts` for why this exists at all. Local mode is the
 * deliberate scope: it needs no database and no signed-in session, so nothing
 * here can flake on infrastructure this suite does not have, and it is also
 * the one path that runs identically whether a server is behind it or not —
 * proving it works here says something about the app, not about a server this
 * check does not set up.
 */

import { test, expect } from "@playwright/test";
import {
  openLocalWorkspace,
  createBlankNote,
  editorTextarea,
  readStoredNotes,
  readStoredFolders,
  noteRow,
} from "./helpers";

test("the workspace with no server behind it survives a session with no console errors", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", err => pageErrors.push(err.message));

  await openLocalWorkspace(page);
  await expect(
    page.getByText("Create a new note or select one from the sidebar")
  ).toBeVisible();

  await createBlankNote(page);
  await editorTextarea(page).fill("checking the workspace holds together");

  expect(pageErrors).toEqual([]);
});

test("a note is encrypted at rest and reads back correctly after a reload", async ({
  page,
}) => {
  const SECRET = `written in a real browser ${Date.now()}`;

  await openLocalWorkspace(page);
  await createBlankNote(page);

  // The template writes its own placeholder content the moment it is chosen,
  // before any of this test's typing — so the store is non-empty from here,
  // and "a row exists" is not a signal that the *typed* content was ever
  // saved. `updatedAt` moving past this baseline is: it only advances on a
  // real write, which is exactly what a still-pending debounce, cut off by
  // the reload below, would not have produced.
  const [before] = await readStoredNotes(page);

  const textarea = editorTextarea(page);
  await textarea.fill(SECRET);

  // The autosave debounce is two seconds; poll rather than sleep a fixed
  // amount, so this is exactly as slow as the app actually is and no slower.
  await expect
    .poll(async () => (await readStoredNotes(page))[0]?.updatedAt, {
      timeout: 5_000,
    })
    .toBeGreaterThan(before.updatedAt);
  const [saved] = await readStoredNotes(page);

  expect(saved.isEncrypted).toBe(true);
  // The one assertion that matters most: the plaintext must not be sitting in
  // the store under any name. `readVersionContent`'s tests make the same
  // check on a version snapshot in jsdom; this makes it on the note itself,
  // in IndexedDB, in Chromium.
  expect(saved.content).not.toContain(SECRET);
  expect(saved.content.length).toBeGreaterThan(0);

  await page.reload({ waitUntil: "networkidle" });
  await noteRow(page, "Blank Note").click();

  await expect(editorTextarea(page)).toHaveValue(SECRET);
});

test("deleting a folder does not strand the note filed directly on it", async ({
  page,
}) => {
  await openLocalWorkspace(page);

  const sidebar = page.locator(".w-64");

  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByPlaceholder("Folder name…").fill("Keep");
  await page.keyboard.press("Enter");

  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByPlaceholder("Folder name…").fill("Delete Me");
  await page.keyboard.press("Enter");

  // A note filed directly on the folder about to be deleted — not in a
  // subfolder, which already had its own coverage before this test existed.
  await sidebar.getByText("Delete Me", { exact: true }).hover();
  await page.getByRole("button", { name: "New note in Delete Me" }).click();
  await editorTextarea(page).waitFor({ state: "visible" });

  const title = "Do not lose me";
  await page.locator('input[placeholder="Note title…"]').fill(title);
  await editorTextarea(page).fill(
    "filed directly on the folder, not a child of it"
  );

  await sidebar.getByText("Delete Me", { exact: true }).hover();
  await page.getByRole("button", { name: "Delete folder Delete Me" }).click();

  // This is the failure this test exists to catch: the folder is gone and
  // the note it held keeps a folderId that names nothing, present on disk
  // but rendered by no folder in the tree — which reads, from the sidebar,
  // as the note having vanished.
  await expect(sidebar.getByText("Delete Me", { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText(title, { exact: true })).toBeVisible();

  const [stored, folders] = await Promise.all([
    readStoredNotes(page),
    readStoredFolders(page),
  ]);
  // The only note in the workspace. Not found by title: the store holds the
  // title encrypted, like the body, so it cannot be matched on here.
  expect(stored).toHaveLength(1);
  const [moved] = stored;

  // Not just "some string" — a folder with that exact id, still in the
  // store. Anything less would pass just as happily for the id of the
  // folder that was just deleted.
  expect(folders.map(f => f.id)).toContain(moved?.folderId);
});

test("a search with no matches shows no notes, not the whole workspace", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);
  await expect(noteRow(page, "Blank Note").first()).toBeVisible();

  const search = page.getByPlaceholder("Search notes…");

  // A term the note does match keeps it in the list: the guard that the fix
  // does not simply hide everything while a search is on.
  await search.fill("blank");
  await search.press("Enter");
  await expect(noteRow(page, "Blank Note").first()).toBeVisible();

  // A term nothing matches empties the list. The workspace reloading itself
  // behind that — because an empty list looks like an unloaded one — would put
  // the note straight back and make the search look like it did nothing.
  await search.fill("zzz-matches-nothing");
  await search.press("Enter");
  await expect(noteRow(page, "Blank Note")).toHaveCount(0);
  // `toHaveCount(0)` is satisfied the instant the list empties, which is
  // before a reload behind it would land. Give that reload time to happen.
  await page.waitForTimeout(1000);
  await expect(noteRow(page, "Blank Note")).toHaveCount(0);

  // Clearing the box and searching again brings the workspace back.
  await search.fill("");
  await search.press("Enter");
  await expect(noteRow(page, "Blank Note").first()).toBeVisible();
});

test("emptying the search box brings the whole workspace back without pressing Enter", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);

  const search = page.getByPlaceholder("Search notes…");
  await search.fill("zzz-matches-nothing");
  await search.press("Enter");
  await expect(noteRow(page, "Blank Note")).toHaveCount(0);

  // The box is empty, so the list should not still be answering a question
  // nobody is asking any more. Playwright retries this until it is true.
  await search.fill("");
  await expect(noteRow(page, "Blank Note").first()).toBeVisible();
});

test("Ctrl+S pressed inside the editor saves at once and says so", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);
  const [before] = await readStoredNotes(page);

  // `fill` leaves focus in the textarea, where the shortcut is pressed from.
  await editorTextarea(page).fill("typed, then saved before the autosave");
  await page.keyboard.press("Control+s");

  // The toast is shown once the write has landed, which is well inside the
  // two-second autosave window; an autosave alone would not produce it.
  await expect(page.getByText("Note saved")).toBeVisible({ timeout: 1500 });

  const [after] = await readStoredNotes(page);
  expect(after.updatedAt).toBeGreaterThan(before.updatedAt);
});

test("the sidebar shows the title as it is typed, not once the autosave lands", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);

  await page.getByPlaceholder("Note title…").fill("Typed just now");

  // Well inside the two-second autosave window: the sidebar row used to keep
  // the old title (or "Untitled" for an empty one) until the write landed.
  await expect(noteRow(page, "Typed just now").first()).toBeVisible({
    timeout: 1000,
  });
});

test("a title of only spaces shows as Untitled in the sidebar", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);

  await page.getByPlaceholder("Note title…").fill("   ");

  // `"   " || "Untitled"` is the spaces, so the row drew with no name at all.
  await expect(noteRow(page, "Untitled").first()).toBeVisible({
    timeout: 1000,
  });
});

test("the app still renders when the browser refuses site storage", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(String(error)));

  // What a browser that blocks site data does: every read and write throws.
  // The theme provider read `localStorage` inside its initial state, so there
  // the throw ended the render and the page was blank.
  await page.context().addInitScript(() => {
    const refuse = () => {
      throw new DOMException("denied", "SecurityError");
    };
    Storage.prototype.getItem = refuse;
    Storage.prototype.setItem = refuse;
    Storage.prototype.removeItem = refuse;
  });

  await page.goto("/", { waitUntil: "networkidle" });

  await expect(page.locator("h1").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("the workspace still opens when sessionStorage is refused", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(String(error)));

  // `localStorage` works (local mode is on), `sessionStorage` throws on access.
  // The workspace reads the landing page's template hand-off from it in an
  // effect on mount, and that throw left the workspace blank.
  await page.context().addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      get() {
        throw new DOMException("denied", "SecurityError");
      },
    });
  });

  await openLocalWorkspace(page);

  await expect(
    page.getByRole("button", { name: "New note from a template" })
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("deleting the last note with a tag ends the filter on that tag", async ({
  page,
}) => {
  await openLocalWorkspace(page);

  const useTemplate = async (template: string, title: string) => {
    await page
      .getByRole("button", { name: "New note from a template" })
      .click();
    await page
      .locator(".card-premium", { hasText: template })
      .first()
      .getByRole("button", { name: "Use Template" })
      .click();
    await editorTextarea(page).waitFor({ state: "visible" });
    await page.getByPlaceholder("Note title…").fill(title);
  };
  await useTemplate("Blank Note", "Plain one");
  await useTemplate("Meeting Notes", "Standup");

  // The tags only exist once the notes are written down.
  await page.getByRole("button", { name: "Tags" }).click();
  await expect(page.getByRole("button", { name: "#work" })).toBeVisible({
    timeout: 5000,
  });
  await page.getByRole("button", { name: "#work" }).click();
  await expect(noteRow(page, "Plain one")).toHaveCount(0);

  await noteRow(page, "Standup").first().hover();
  await page.getByRole("button", { name: "Delete Standup" }).click();

  // The tag is gone with its last note, so there is nothing left to filter by:
  // no leftover chip, no "Clear", and the rest of the workspace is back.
  await expect(page.getByRole("button", { name: "#work" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Clear" })).toHaveCount(0);
  await expect(noteRow(page, "Plain one").first()).toBeVisible();
});

test("a search and a tag filter do not both claim the list", async ({
  page,
}) => {
  await openLocalWorkspace(page);

  const useTemplate = async (template: string, title: string) => {
    await page
      .getByRole("button", { name: "New note from a template" })
      .click();
    await page
      .locator(".card-premium", { hasText: template })
      .first()
      .getByRole("button", { name: "Use Template" })
      .click();
    await editorTextarea(page).waitFor({ state: "visible" });
    await page.getByPlaceholder("Note title…").fill(title);
  };
  await useTemplate("Blank Note", "Plain one");
  await useTemplate("Meeting Notes", "Standup");

  await page.getByRole("button", { name: "Tags" }).click();
  await expect(page.getByRole("button", { name: "#work" })).toBeVisible({
    timeout: 5000,
  });
  await page.getByRole("button", { name: "#work" }).click();
  await expect(noteRow(page, "Plain one")).toHaveCount(0);

  // Searching looks through every note, so the filter is over: no chip for a
  // tag the results do not honour.
  const box = page.getByPlaceholder(/search/i).first();
  await box.fill("Plain");
  await box.press("Enter");
  await expect(noteRow(page, "Plain one").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Clear" })).toHaveCount(0);

  // And choosing a tag ends the search, rather than leaving its text in a box
  // that no longer describes the list.
  await page.getByRole("button", { name: "#work" }).click();
  await expect(noteRow(page, "Plain one")).toHaveCount(0);
  await expect(box).toHaveValue("");
});

test("a save that fails is reported and leaves the editor, and the typed text, in place", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);

  // What a full disk looks like to the app: the write is refused.
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = function () {
      throw new DOMException(
        "The quota has been exceeded.",
        "QuotaExceededError"
      );
    };
  });

  await editorTextarea(page).fill("typed after the disk filled");

  // Said once, as a message...
  await expect(page.getByText(/quota has been exceeded/i)).toBeVisible({
    timeout: 5000,
  });
  // ...and the workspace is still there. It used to be replaced by the message.
  await expect(editorTextarea(page)).toHaveValue("typed after the disk filled");
});

test("closing a dialog opened by a shortcut puts the cursor back in the note", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);
  await editorTextarea(page).fill("one");

  // Opened from the keyboard, so there is no trigger for Radix to return to.
  await page.keyboard.press("Control+/");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The next keystroke goes into the note, with no click in between.
  await page.keyboard.type(" two");
  await expect(editorTextarea(page)).toHaveValue("one two");
});

test("the link in the password-changed email goes to a page, not a 404", async ({
  page,
}) => {
  // `server/routers.ts` writes `appUrl("/forgot-password")` into that email.
  await page.goto("/forgot-password", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { name: "Sign in to Notepad AI" })
  ).toBeVisible();
  await expect(page.getByText("Page Not Found")).toHaveCount(0);
});

test("each page names itself in the tab", async ({ page }) => {
  const cases: Array<[string, string]> = [
    ["/", "Notepad AI"],
    ["/login", "Sign in · Notepad AI"],
    ["/forgot-password", "Reset your password · Notepad AI"],
    ["/privacy", "Privacy · Notepad AI"],
    ["/no-such-page", "Page not found · Notepad AI"],
  ];
  for (const [path, title] of cases) {
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(page).toHaveTitle(title);
  }

  // And the workspace says "Notes", not the title of the note that is open.
  await openLocalWorkspace(page);
  await expect(page).toHaveTitle("Notes · Notepad AI");
});

test("a note link with an id that is not a number says so, not a blank page", async ({
  page,
}) => {
  await page.goto("/note/not-a-number", { waitUntil: "networkidle" });
  await expect(page.getByText("That note link is not valid.")).toBeVisible();
});

test("a note dragged to the end of the list lands there, and stays there after a reload", async ({
  page,
}) => {
  await openLocalWorkspace(page);

  for (const title of ["Alpha note", "Bravo note", "Charlie note"]) {
    await createBlankNote(page);
    await page.getByPlaceholder("Note title…").fill(title);
    await expect(noteRow(page, title).first()).toBeVisible();
  }
  // The list only learns of a title once the autosave writes it.
  await expect
    .poll(async () => (await readStoredNotes(page)).length)
    .toBeGreaterThanOrEqual(3);
  await page.waitForTimeout(2500);

  const order = async () => {
    const rows = await page.locator('div[draggable="true"]').allInnerTexts();
    return rows
      .map(text => /(Alpha|Bravo|Charlie) note/.exec(text)?.[1])
      .filter(Boolean);
  };
  const before = await order();
  expect(before).toHaveLength(3);

  // Drag the top row onto the lower half of the last one: "after the last", a
  // move to the very end. The old arithmetic put it second (B, A, C).
  const rows = page.locator('div[draggable="true"]', {
    hasText: /(Alpha|Bravo|Charlie) note/,
  });
  const source = rows.nth(0);
  const target = rows.nth(2);
  const box = (await target.boundingBox())!;
  await source.dragTo(target, {
    targetPosition: { x: box.width / 2, y: box.height * 0.85 },
  });

  const expected = [before[1], before[2], before[0]];
  await expect.poll(order).toEqual(expected);

  await page.waitForTimeout(500);
  await page.reload({ waitUntil: "networkidle" });
  await expect(noteRow(page, "Alpha note").first()).toBeVisible();
  expect(await order()).toEqual(expected);
});

test("dragging the open note to a new folder survives typing in it afterwards", async ({
  page,
}) => {
  await openLocalWorkspace(page);

  // A second folder to drag into — the default workspace starts with one.
  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByPlaceholder("Folder name…").fill("Archive");
  await page.getByPlaceholder("Folder name…").press("Enter");
  await expect(page.getByText("Archive", { exact: true })).toBeVisible();

  await createBlankNote(page);
  await expect(noteRow(page, "Blank Note").first()).toBeVisible();
  await expect
    .poll(async () => (await readStoredNotes(page)).length)
    .toBeGreaterThanOrEqual(1);

  const before = (await readStoredNotes(page))[0];
  const archive = (await readStoredFolders(page)).find(
    f => f.name === "Archive"
  )!;
  expect(before.folderId).not.toBe(archive.id);

  // Drag the still-open note onto the new folder's row.
  await noteRow(page, "Blank Note")
    .first()
    .dragTo(page.locator('div[draggable="true"]', { hasText: "Archive" }));
  await expect
    .poll(
      async () =>
        (await readStoredNotes(page)).find(n => n.id === before.id)?.folderId
    )
    .toBe(archive.id);

  // The move landed. Now type in the note that just moved, and give the
  // autosave its full debounce window plus margin.
  await editorTextarea(page).fill("Filed, and still being edited.");
  await page.waitForTimeout(2500);

  // The edit must not have carried the note's old folderId back with it —
  // the autosave writes the whole note object, and currentNote only agreed
  // with the drag once NotesApp reconciled the two. Content is encrypted at
  // rest, so what actually typed is checked through the editor, not the store.
  const after = (await readStoredNotes(page)).find(n => n.id === before.id);
  expect(after?.folderId).toBe(archive.id);
  await expect(editorTextarea(page)).toHaveValue(
    "Filed, and still being edited."
  );
});

test("Share and Version History pressed with no note open do not appear over the next note", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await page.locator("body").click({ position: { x: 600, y: 400 } });
  await page.keyboard.press("Control+Shift+S");
  await page.keyboard.press("Control+h");

  await createBlankNote(page);

  await page.waitForTimeout(500);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a note created during a search ends the search and joins the whole list", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);
  await expect(noteRow(page, "Blank Note").first()).toBeVisible();

  const search = page.getByPlaceholder("Search notes…");
  await search.fill("blank");
  await search.press("Enter");
  await expect(noteRow(page, "Blank Note").first()).toBeVisible();

  await createBlankNote(page);

  // The box stops naming a query the list no longer answers, and both notes
  // are there; the new one was a non-match appended under the search.
  await expect(search).toHaveValue("");
  await expect(noteRow(page, "Blank Note")).toHaveCount(2);
});

test("the share dialog fits a phone-width screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await openLocalWorkspace(page);
  await createBlankNote(page);
  await page.getByTitle("Share").click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Share Note" })
  ).toBeVisible();

  // A grid column sizes to its widest unshrinkable content, so one row that
  // cannot wrap cuts off the right edge of every card.
  const { scrollWidth, clientWidth } = await dialog.evaluate(el => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});

test("the shortcuts dialog's category tabs keep their full height", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Control+?");
  const dialog = page.getByRole("dialog");
  const tab = dialog.getByRole("button", { name: "All", exact: true });
  await expect(tab).toBeVisible();

  // The tab row is a flex child that scrolls sideways, which lets flexbox
  // shrink it below its content: the buttons were squashed to 16px with their
  // labels cut off. A button whose box is shorter than its content is clipped.
  const { height, scrollHeight } = await tab.evaluate(el => ({
    height: (el as HTMLElement).offsetHeight,
    scrollHeight: el.scrollHeight,
  }));
  // Layout sizes, not `getBoundingClientRect`: the dialog is still scaling in
  // from its open animation, which that would read.
  expect(height).toBeGreaterThanOrEqual(scrollHeight);
});

test("a PDF export says when it had to replace characters", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);
  await editorTextarea(page).fill("café 日本語 😀");

  await page.getByRole("button", { name: "Export note" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").click();
  await page.getByRole("option", { name: "PDF (.pdf)" }).click();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("Blank Note.pdf");

  // A PDF font draws Windows-1252 only, so the CJK and the emoji (4
  // characters) become "?". The old build said "Note exported as pdf" and
  // nothing else, over a file whose line was unreadable.
  await expect(page.getByText(/4 characters a PDF cannot show/)).toBeVisible();
});
