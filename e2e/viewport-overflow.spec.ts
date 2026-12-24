/**
 * Guards the layouts a viewport audit fixed: nothing the person needs sits
 * past the edge of a narrow screen, and nothing grows without a cap on a tablet.
 */
import { expect, test } from "@playwright/test";
import { createBlankNote, openLocalWorkspace } from "./helpers";

const sideways = (page: import("@playwright/test").Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth
  );

for (const width of [320, 390]) {
  test.describe(`workspace at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 } });

    test("every editor toolbar button is inside the toolbar", async ({
      page,
    }) => {
      await openLocalWorkspace(page);
      await createBlankNote(page);
      const toolbar = page.locator(".editor-toolbar");
      const { clipped, overflow } = await toolbar.evaluate(el => {
        const box = el.getBoundingClientRect();
        return {
          overflow: el.scrollWidth - el.clientWidth,
          clipped: [...el.querySelectorAll("button")].filter(b => {
            const r = b.getBoundingClientRect();
            return r.left < box.left - 0.5 || r.right > box.right + 0.5;
          }).length,
        };
      });
      expect(overflow).toBe(0);
      expect(clipped).toBe(0);
      expect(await sideways(page)).toBe(0);
    });

    test("version history stacks its list above the preview", async ({
      page,
    }) => {
      await openLocalWorkspace(page);
      await createBlankNote(page);
      await page
        .getByRole("button", { name: /version history/i })
        .first()
        .click();
      const dialog = page.locator("[data-slot=dialog-content]");
      await expect(dialog).toBeVisible();
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(15);
      expect(box.x + box.width).toBeLessThanOrEqual(width - 15);
      expect(await sideways(page)).toBe(0);
    });
  });
}

for (const width of [767, 1023]) {
  test(`landing hero preview is capped at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1024 });
    await page.goto("/", { waitUntil: "networkidle" });
    const preview = page
      .locator("svg[aria-label]")
      .filter({ visible: true })
      .first();
    const box = (await preview.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(672);
    expect(await sideways(page)).toBe(0);
  });
}
