/** Shared e2e setup for local mode. */

import type { Page } from "@playwright/test";

/** addInitScript keeps local mode across reloads. */
export async function openLocalWorkspace(page: Page): Promise<void> {
  await page.context().addInitScript(() => {
    localStorage.setItem("local-only-mode", "1");
  });
  await page.goto("/app", { waitUntil: "networkidle" });

  const cookieNotice = page.getByRole("button", { name: "Got it" });
  if (await cookieNotice.isVisible().catch(() => false)) {
    await cookieNotice.click();
  }
}

/** The editor's textarea. One locator, named, rather than repeating the class. */
export function editorTextarea(page: Page) {
  return page.locator("textarea.editor-textarea");
}

/** Uses the real template picker. */
export async function createBlankNote(page: Page): Promise<void> {
  await page.getByRole("button", { name: "New note from a template" }).click();
  await page
    .locator(".card-premium", { hasText: "Blank Note" })
    .getByRole("button", { name: "Use Template" })
    .click();
  await editorTextarea(page).waitFor({ state: "visible" });
}

/** Scope to the clickable row; titles appear elsewhere too. */
export function noteRow(page: Page, title: string) {
  return page.locator('div[class*="cursor-pointer"]', { hasText: title });
}

/** One row from the real `notes` object store, read straight out of IndexedDB. */
export interface StoredNote {
  id: string;
  title: string;
  content: string;
  folderId: string;
  isEncrypted: boolean;
  updatedAt: number;
  order: number;
}

/** Read IndexedDB directly to see what is on disk. */
export async function readStoredNotes(page: Page): Promise<StoredNote[]> {
  return page.evaluate(
    () =>
      new Promise<StoredNote[]>((resolve, reject) => {
        const request = indexedDB.open("NotionAINotepad");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const getAll = db
            .transaction(["notes"], "readonly")
            .objectStore("notes")
            .getAll();
          getAll.onsuccess = () => resolve(getAll.result as StoredNote[]);
          getAll.onerror = () => reject(getAll.error);
        };
      })
  );
}

export interface StoredFolder {
  id: string;
  name: string;
  parentId: string | null;
}

/** Read folders directly to check the id exists. */
export async function readStoredFolders(page: Page): Promise<StoredFolder[]> {
  return page.evaluate(
    () =>
      new Promise<StoredFolder[]>((resolve, reject) => {
        const request = indexedDB.open("NotionAINotepad");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const getAll = db
            .transaction(["folders"], "readonly")
            .objectStore("folders")
            .getAll();
          getAll.onsuccess = () => resolve(getAll.result as StoredFolder[]);
          getAll.onerror = () => reject(getAll.error);
        };
      })
  );
}
