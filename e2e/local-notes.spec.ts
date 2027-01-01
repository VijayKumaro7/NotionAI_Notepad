/** The local-first loop against the real build. */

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

  // The template already wrote a row, so wait for updatedAt to advance.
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
  // No plaintext in the store.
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

  // A note with a missing folder is invisible.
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

  // The folder must actually exist.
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

  // An empty search must not reload the workspace.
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

  // Blocked site storage must not blank the page.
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

  // sessionStorage alone can be refused.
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

  // Flexbox must not squash the tabs.
  const { height, scrollHeight } = await tab.evaluate(el => ({
    height: (el as HTMLElement).offsetHeight,
    scrollHeight: el.scrollHeight,
  }));
  // Layout sizes, not `getBoundingClientRect`: the dialog is still scaling in
  // from its open animation, which that would read.
  expect(height).toBeGreaterThanOrEqual(scrollHeight);
});

test("the shortcuts dialog lists the sidebar's reorder shortcut", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Control+?");
  const dialog = page.getByRole("dialog");

  await expect(dialog.getByText("Reorder Note or Folder")).toBeVisible();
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

  // Four characters become "?" with a warning.
  await expect(page.getByText(/4 characters a PDF cannot show/)).toBeVisible();
});

test("deleting a note offers an Undo that brings it back", async ({ page }) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);

  const row = page.locator('div[class*="cursor-pointer"]', {
    hasText: "Blank Note",
  });
  await row.hover();
  await row.getByRole("button", { name: /^Delete Blank Note/ }).click();
  await expect(row).toHaveCount(0);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row).toHaveCount(1);
});

test("clicking Undo twice does not crash the page", async ({ page }) => {
  // The toast's Undo button is not disabled after use, so a second click
  // (a double click, or the toast still showing) restores a note that is no
  // longer in the bin: restoreNote rejects with "Deleted note not found",
  // and nothing on this button caught that rejection.
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(String(error)));

  await openLocalWorkspace(page);
  await createBlankNote(page);

  const row = page.locator('div[class*="cursor-pointer"]', {
    hasText: "Blank Note",
  });
  await row.hover();
  await row.getByRole("button", { name: /^Delete Blank Note/ }).click();
  await expect(row).toHaveCount(0);

  // Two native clicks in one tick, before React can remove the toast in
  // response to the first.
  const undo = page.getByRole("button", { name: "Undo" });
  await undo.evaluate(el => {
    (el as HTMLElement).click();
    (el as HTMLElement).click();
  });

  await expect(row).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("a tag added to a note shows up in the sidebar, survives a reload and can be removed", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);

  const box = page.getByRole("combobox", { name: "Add a tag" });
  await box.fill("#ideas");
  await box.press("Enter");
  await expect(
    page.getByRole("button", { name: "Remove tag ideas" })
  ).toBeVisible();

  await page.getByRole("button", { name: "Tags" }).click();
  await expect(page.getByRole("button", { name: "#ideas" })).toBeVisible({
    timeout: 5000,
  });

  await page.reload({ waitUntil: "networkidle" });
  await noteRow(page, "Blank Note").first().click();
  await expect(
    page.getByRole("button", { name: "Remove tag ideas" })
  ).toBeVisible();

  await page.getByRole("button", { name: "Remove tag ideas" }).click();
  await expect(
    page.getByRole("button", { name: "Remove tag ideas" })
  ).toHaveCount(0);
});

test("notes sharing a name are numbered, tags show counts, and a tag can be renamed", async ({
  page,
}) => {
  await openLocalWorkspace(page);

  const useTemplate = async (template: string) => {
    await page
      .getByRole("button", { name: "New note from a template" })
      .click();
    await page
      .locator(".card-premium", { hasText: template })
      .first()
      .getByRole("button", { name: "Use Template" })
      .click();
    await editorTextarea(page).waitFor({ state: "visible" });
  };
  await useTemplate("Meeting Notes");
  await useTemplate("Meeting Notes");

  await expect(noteRow(page, "Meeting Notes 2").first()).toBeVisible();

  await page.getByRole("button", { name: "Tags" }).click();
  await expect(page.getByRole("button", { name: "#work 2" })).toBeVisible({
    timeout: 5000,
  });

  await page.getByRole("button", { name: "#work 2" }).click();
  await page.getByRole("button", { name: "Rename" }).click();
  const box = page.getByRole("textbox", { name: "New name for tag work" });
  await box.fill("office");
  await box.press("Enter");

  await expect(page.getByRole("button", { name: "#office 2" })).toBeVisible({
    timeout: 5000,
  });
  await expect(page.getByRole("button", { name: /^#work/ })).toHaveCount(0);

  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Tags" }).click();
  await expect(page.getByRole("button", { name: "#office 2" })).toBeVisible();
});

test("clicking away mid-rename saves a tag's typed name, like a folder's", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);

  const tagBox = page.getByRole("combobox", { name: "Add a tag" });
  await tagBox.fill("#ideas");
  await tagBox.press("Enter");

  await page.getByRole("button", { name: "Tags" }).click();
  await page.getByRole("button", { name: "#ideas 1" }).click();
  await page.getByRole("button", { name: "Rename" }).click();
  const box = page.getByRole("textbox", { name: "New name for tag ideas" });
  await box.fill("plans");

  // Click elsewhere instead of pressing Enter.
  await editorTextarea(page).click();

  await expect(page.getByRole("button", { name: "#plans 1" })).toBeVisible({
    timeout: 5000,
  });
  await expect(page.getByRole("button", { name: /^#ideas/ })).toHaveCount(0);
});

test("a note dragged to another folder while open stays there after it is edited", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  const sidebar = page.locator(".w-64");

  for (const name of ["Alpha", "Beta"]) {
    await page.getByRole("button", { name: "New Folder" }).click();
    await page.getByPlaceholder("Folder name…").fill(name);
    await page.keyboard.press("Enter");
  }
  await sidebar.getByText("Alpha", { exact: true }).hover();
  await page.getByRole("button", { name: "New note in Alpha" }).click();
  await editorTextarea(page).waitFor({ state: "visible" });
  await page.locator('input[placeholder="Note title…"]').fill("Mover");
  await editorTextarea(page).fill("first");
  // Content is encrypted at rest; wait out the autosave instead.
  await expect.poll(async () => (await readStoredNotes(page)).length).toBe(1);
  await page.waitForTimeout(2500);

  await page
    .locator('div[draggable="true"]', { hasText: "Mover" })
    .first()
    .dragTo(page.locator('div[draggable="true"]', { hasText: "Beta" }).first());
  const betaId = (await readStoredFolders(page)).find(
    f => f.name === "Beta"
  )!.id;
  await expect
    .poll(async () => (await readStoredNotes(page))[0]?.folderId)
    .toBe(betaId);

  // The edit that used to carry the old folder back.
  const savedAt = (await readStoredNotes(page))[0].updatedAt;
  await editorTextarea(page).fill("edited after the move");
  await expect
    .poll(async () => (await readStoredNotes(page))[0]?.updatedAt)
    .toBeGreaterThan(savedAt);
  expect((await readStoredNotes(page))[0].folderId).toBe(betaId);
});

test("a note can be moved to another folder from its row, without dragging", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  const sidebar = page.locator(".w-64");

  for (const name of ["Alpha", "Beta"]) {
    await page.getByRole("button", { name: "New Folder" }).click();
    await page.getByPlaceholder("Folder name…").fill(name);
    await page.keyboard.press("Enter");
  }
  await sidebar.getByText("Alpha", { exact: true }).hover();
  await page.getByRole("button", { name: "New note in Alpha" }).click();
  await editorTextarea(page).waitFor({ state: "visible" });
  await page.locator('input[placeholder="Note title…"]').fill("Mover");
  await expect.poll(async () => (await readStoredNotes(page)).length).toBe(1);
  await page.waitForTimeout(2500);

  await noteRow(page, "Mover").first().hover();
  await page.getByRole("button", { name: "Move Mover to a folder" }).click();
  await page
    .getByRole("combobox", { name: "Move Mover to folder" })
    .selectOption({ label: "Beta" });

  const betaId = (await readStoredFolders(page)).find(
    f => f.name === "Beta"
  )!.id;
  await expect
    .poll(async () => (await readStoredNotes(page))[0]?.folderId)
    .toBe(betaId);

  // It is still the open note: the next edit must not file it back.
  const savedAt = (await readStoredNotes(page))[0].updatedAt;
  await editorTextarea(page).fill("typed after the move");
  await expect
    .poll(async () => (await readStoredNotes(page))[0]?.updatedAt)
    .toBeGreaterThan(savedAt);
  expect((await readStoredNotes(page))[0].folderId).toBe(betaId);
});

test("moving a note to a folder from a tag-filtered list still appends it after that folder's real notes", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  const sidebar = page.locator(".w-64");

  // Tagged, in the default folder, created first (nothing else open yet) so
  // its own title-fill cannot race a still-settling note switch.
  await createBlankNote(page);
  await page.locator('input[placeholder="Note title…"]').fill("Tagged Mover");
  await expect(page.locator('input[placeholder="Note title…"]')).toHaveValue(
    "Tagged Mover"
  );
  const tagBox = page.getByRole("combobox", { name: "Add a tag" });
  await tagBox.fill("#urgent");
  await tagBox.press("Enter");
  await expect.poll(async () => (await readStoredNotes(page)).length).toBe(1);
  await page.waitForTimeout(2500);

  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByPlaceholder("Folder name…").fill("Work");
  await page.keyboard.press("Enter");

  // Two untagged notes already in Work — the folder this note will move to.
  await sidebar.getByText("Work", { exact: true }).hover();
  const titleInput = page.locator('input[placeholder="Note title…"]');
  for (const title of ["Old A", "Old B"]) {
    await page.getByRole("button", { name: "New note in Work" }).click();
    // The title box is the same DOM node across notes; wait for the new,
    // empty note to actually be the one open before typing into it, or the
    // fill can land on the note still closing instead. Its default name may
    // be numbered ("Untitled Note 2") if the last rename has not autosaved
    // yet, so match the family rather than the exact text.
    await expect(titleInput).toHaveValue(/^Untitled Note( \d+)?$/);
    await titleInput.fill(title);
    await expect(titleInput).toHaveValue(title);
  }

  await expect.poll(async () => (await readStoredNotes(page)).length).toBe(3);
  await page.waitForTimeout(2500);

  const workId = (await readStoredFolders(page)).find(
    f => f.name === "Work"
  )!.id;
  const before = (await readStoredNotes(page)).filter(
    n => n.folderId === workId
  );
  expect(before).toHaveLength(2);

  await page.getByRole("button", { name: "Tags" }).click();
  await page.getByRole("button", { name: "#urgent 1" }).click();
  await noteRow(page, "Tagged Mover").first().hover();
  await page
    .getByRole("button", { name: "Move Tagged Mover to a folder" })
    .click();
  await page
    .getByRole("combobox", { name: "Move Tagged Mover to folder" })
    .selectOption({ label: "Work" });

  await expect
    .poll(
      async () =>
        (await readStoredNotes(page)).filter(n => n.folderId === workId).length
    )
    .toBe(3);

  const moved = (await readStoredNotes(page)).find(
    n => n.folderId === workId && !before.some(b => b.id === n.id)
  )!;
  for (const old of before) {
    expect(moved.order).toBeGreaterThan(old.order);
  }
});

test("a folder can be moved inside another from its row, and stays there after a reload", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  const sidebar = page.locator(".w-64");

  for (const name of ["Alpha", "Beta"]) {
    await page.getByRole("button", { name: "New Folder" }).click();
    await page.getByPlaceholder("Folder name…").fill(name);
    await page.keyboard.press("Enter");
  }

  await sidebar.getByText("Beta", { exact: true }).hover();
  await page.getByRole("button", { name: "Move folder Beta" }).click();
  const list = page.getByRole("combobox", { name: "Move folder Beta to" });
  // Everywhere but Beta itself.
  await expect(list.locator("optgroup[label='Move to'] option")).toHaveText([
    "Top level",
    "My Notes",
    "Alpha",
  ]);
  await list.selectOption({ label: "Alpha" });

  const parentOfBeta = async () => {
    const folders = await readStoredFolders(page);
    const alpha = folders.find(f => f.name === "Alpha")!;
    return folders.find(f => f.name === "Beta")!.parentId === alpha.id;
  };
  await expect.poll(parentOfBeta).toBe(true);

  await page.reload({ waitUntil: "networkidle" });
  expect(await parentOfBeta()).toBe(true);
});

test("a folder moved beside one with the same name is numbered", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  const sidebar = page.locator(".w-64");

  await page.getByRole("button", { name: "New Folder", exact: true }).click();
  await page.getByPlaceholder("Folder name…").fill("Alpha");
  await page.keyboard.press("Enter");

  // Alpha already has a "Projects" inside it, collapsed so it is not the
  // one the move button below would find.
  await sidebar.getByText("Alpha", { exact: true }).hover();
  await page.getByRole("button", { name: "New folder inside Alpha" }).click();
  await page.getByPlaceholder("Folder name…").fill("Projects");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Collapse Alpha" }).click();

  // A second, unrelated "Projects" at the top level.
  await page.getByRole("button", { name: "New Folder", exact: true }).click();
  await page.getByPlaceholder("Folder name…").fill("Projects");
  await page.keyboard.press("Enter");

  await sidebar.getByText("Projects", { exact: true }).hover();
  await page.getByRole("button", { name: "Move folder Projects" }).click();
  await page
    .getByRole("combobox", { name: "Move folder Projects to" })
    .selectOption({ label: "Alpha" });

  await expect
    .poll(async () => {
      const folders = await readStoredFolders(page);
      const alpha = folders.find(f => f.name === "Alpha")!;
      return folders
        .filter(f => f.parentId === alpha.id)
        .map(f => f.name)
        .sort();
    })
    .toEqual(["Projects", "Projects 2"]);
});

test("a long folder name leaves every folder action inside the sidebar", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  const sidebar = page.locator(".w-64");
  const name = "Quarterly planning and review";

  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByPlaceholder("Folder name…").fill(name);
  await page.keyboard.press("Enter");
  await sidebar.getByText(name, { exact: true }).hover();

  const edge = (await sidebar.first().boundingBox())!;
  for (const label of [
    `Rename folder ${name}`,
    `Move folder ${name}`,
    `Delete folder ${name}`,
    `New folder inside ${name}`,
    `New note in ${name}`,
  ]) {
    const box = (await page
      .getByRole("button", { name: label })
      .boundingBox())!;
    expect(box.x + box.width, label).toBeLessThanOrEqual(edge.x + edge.width);
  }
});

test("a second folder with the same name is numbered, and a rename onto a name is too", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  const sidebar = page.locator(".w-64");

  for (const name of ["Projects", "Projects", "Ideas"]) {
    await page.getByRole("button", { name: "New Folder" }).click();
    await page.getByPlaceholder("Folder name…").fill(name);
    await page.keyboard.press("Enter");
  }
  await expect(sidebar.getByText("Projects 2", { exact: true })).toBeVisible();

  await sidebar.getByText("Ideas", { exact: true }).hover();
  await page.getByRole("button", { name: "Rename folder Ideas" }).click();
  const box = page.getByRole("textbox", { name: "Folder name for Ideas" });
  await box.fill("Projects");
  await box.press("Enter");

  await expect(sidebar.getByText("Projects 3", { exact: true })).toBeVisible();
  await expect(sidebar.getByText("Ideas", { exact: true })).toHaveCount(0);
});

test("closing a note's move list with Escape leaves keyboard focus on that note", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);
  await page.getByPlaceholder("Note title…").fill("Keeper");
  await expect.poll(async () => (await readStoredNotes(page)).length).toBe(1);
  await page.waitForTimeout(2500);

  await page.locator("[data-note-row]", { hasText: "Keeper" }).first().focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("combobox", { name: "Move Keeper to folder" })
  ).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(
    page.locator("[data-note-row]", { hasText: "Keeper" }).first()
  ).toBeFocused();
});

test("Alt+ArrowDown on a focused note moves it down a place, and the order survives a reload", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  for (const title of ["Alpha note", "Bravo note"]) {
    await createBlankNote(page);
    await page.getByPlaceholder("Note title…").fill(title);
    await expect(noteRow(page, title).first()).toBeVisible();
  }
  await expect
    .poll(async () => (await readStoredNotes(page)).length)
    .toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(2500);

  const order = async () =>
    (await page.locator("[data-note-row]").allInnerTexts()).filter(t =>
      /(Alpha|Bravo) note/.test(t)
    );
  const before = await order();
  expect(before).toHaveLength(2);

  await page.locator("[data-note-row]", { hasText: before[0] }).first().focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(order).toEqual([before[1], before[0]]);
  // Focus stays on the note that moved.
  await expect(
    page.locator("[data-note-row]", { hasText: before[0] }).first()
  ).toBeFocused();

  await page.waitForTimeout(500);
  await page.reload({ waitUntil: "networkidle" });
  await expect(noteRow(page, before[0]).first()).toBeVisible();
  expect(await order()).toEqual([before[1], before[0]]);
});

test("Alt+ArrowDown refuses to reorder while a search is hiding a sibling", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  // Two visible matches give the nudge somewhere to go; the third, hidden one
  // is what a renumber limited to the visible two would scramble.
  for (const title of ["Findable A", "Findable B", "Hidden C"]) {
    await createBlankNote(page);
    await page.getByPlaceholder("Note title…").fill(title);
    await expect(noteRow(page, title).first()).toBeVisible();
  }
  await expect
    .poll(async () => (await readStoredNotes(page)).length)
    .toBeGreaterThanOrEqual(3);
  const before = await readStoredNotes(page);

  await page.getByPlaceholder("Search notes…").fill("Findable");
  await page.getByPlaceholder("Search notes…").press("Enter");
  await expect(
    page.locator("[data-note-row]", { hasText: "Hidden C" })
  ).toHaveCount(0);
  await expect(
    page.locator("[data-note-row]", { hasText: "Findable B" }).first()
  ).toBeVisible();

  await page
    .locator("[data-note-row]", { hasText: "Findable A" })
    .first()
    .focus();
  await page.keyboard.press("Alt+ArrowDown");

  await expect(page.getByText(/clear the search or tag filter/i)).toBeVisible();
  expect(await readStoredNotes(page)).toEqual(
    expect.arrayContaining(
      before.map(n => expect.objectContaining({ id: n.id, order: n.order }))
    )
  );
});

test.describe("on a touch screen", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("a folder's actions are on its row without hovering, and stay inside the drawer", async ({
    page,
  }) => {
    await openLocalWorkspace(page);
    await page.getByRole("button", { name: "Show notes list" }).tap();
    await page.getByRole("button", { name: "New Folder", exact: true }).tap();
    await page.getByPlaceholder("Folder name…").fill("Work");
    await page.keyboard.press("Enter");

    const drawer = (await page.locator(".w-64").first().boundingBox())!;
    for (const label of [
      "Rename folder Work",
      "Move folder Work",
      "Delete folder Work",
      "New folder inside Work",
      "New note in Work",
    ]) {
      const box = (await page
        .getByRole("button", { name: label })
        .boundingBox())!;
      expect(box, label).not.toBeNull();
      expect(box.x + box.width, label).toBeLessThanOrEqual(
        drawer.x + drawer.width
      );
    }
    // The name stays readable: the actions wrap under it instead of eating it.
    await expect(
      page.locator(".w-64").getByText("Work", { exact: true })
    ).toBeVisible();
  });

  test("a folder's action buttons are big enough for a finger", async ({
    page,
  }) => {
    await openLocalWorkspace(page);
    await page.getByRole("button", { name: "Show notes list" }).tap();
    await page.getByRole("button", { name: "New Folder", exact: true }).tap();
    await page.getByPlaceholder("Folder name…").fill("Work");
    await page.keyboard.press("Enter");

    for (const label of [
      "Rename folder Work",
      "Move folder Work",
      "Delete folder Work",
      "New folder inside Work",
      "New note in Work",
    ]) {
      const box = (await page
        .getByRole("button", { name: label })
        .boundingBox())!;
      expect(box.width, label).toBeGreaterThanOrEqual(32);
      expect(box.height, label).toBeGreaterThanOrEqual(32);
    }
  });
});

test("a note can be moved down a place from its move list, and the order survives a reload", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  for (const title of ["Alpha note", "Bravo note"]) {
    await createBlankNote(page);
    await page.getByPlaceholder("Note title…").fill(title);
    await expect(noteRow(page, title).first()).toBeVisible();
  }
  await expect
    .poll(async () => (await readStoredNotes(page)).length)
    .toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(2500);

  const order = async () =>
    (await page.locator("[data-note-row]").allInnerTexts()).filter(t =>
      /(Alpha|Bravo) note/.test(t)
    );
  const before = await order();
  expect(before).toHaveLength(2);

  await noteRow(page, before[0]).first().hover();
  await page
    .getByRole("button", { name: `Move ${before[0]} to a folder` })
    .click();
  await page
    .getByRole("combobox", { name: `Move ${before[0]} to folder` })
    .selectOption({ label: "Down one place" });
  await expect.poll(order).toEqual([before[1], before[0]]);

  await page.waitForTimeout(500);
  await page.reload({ waitUntil: "networkidle" });
  await expect(noteRow(page, before[0]).first()).toBeVisible();
  expect(await order()).toEqual([before[1], before[0]]);
});

test("a folder moved next to one with its name is numbered", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  const sidebar = page.locator(".w-64");

  for (const name of ["Work", "Alpha"]) {
    await page.getByRole("button", { name: "New Folder", exact: true }).click();
    await page.getByPlaceholder("Folder name…").fill(name);
    await page.keyboard.press("Enter");
  }
  // A second "Work", inside Alpha, so creating it is allowed.
  await sidebar.getByText("Alpha", { exact: true }).hover();
  await page.getByRole("button", { name: "New folder inside Alpha" }).click();
  await page.getByPlaceholder("Folder name…").fill("Work");
  await page.keyboard.press("Enter");

  // Lift it to the top level, where another "Work" already is. Focus reveals
  // only that row's actions, so the button below is unambiguous.
  const inner = (await readStoredFolders(page)).find(
    f => f.name === "Work" && f.parentId !== null
  )!;
  await page.locator(`[data-folder-toggle="${inner.id}"]`).focus();
  await page.getByRole("button", { name: "Move folder Work" }).click();
  await page
    .getByRole("combobox", { name: "Move folder Work to" })
    .selectOption({ label: "Top level" });

  await expect(sidebar.getByText("Work 2", { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await readStoredFolders(page)).map(f => f.name).sort())
    .toContain("Work 2");
});

test("a tag's remove button is a real touch target, not just its icon", async ({
  page,
}) => {
  await openLocalWorkspace(page);
  await createBlankNote(page);

  const combo = page.getByRole("combobox", { name: "Add a tag" });
  await combo.fill("urgent");
  await combo.press("Enter");

  const box = await page
    .getByRole("button", { name: "Remove tag urgent" })
    .boundingBox();

  // WCAG 2.2's minimum target size, not the 12px glyph alone.
  expect(box?.width).toBeGreaterThanOrEqual(24);
  expect(box?.height).toBeGreaterThanOrEqual(24);
});
