import type { Page } from "@playwright/test";
import { chooseView, expect, test, waitForHydration } from "./fixtures";

// Home's list is a feed: links by when they were saved, ideas by when they
// were last edited, in one list (rows) or one grid (cards).

const DAY_MS = 24 * 60 * 60 * 1000;

/** Every row on the page, links and ideas, in display order. */
const rows = (page: Page) =>
  page.locator('[data-cy="link-item"], [data-cy="idea-row"]');

async function openHome(page: Page) {
  await page.goto("/home");
  await waitForHydration(page, '[data-cy="link-item"], [data-cy="idea-row"]');
}

test.describe("Ideas in the feed", () => {
  test("Home lists links and ideas by last edit", async ({ page, seed }) => {
    const now = Date.now();
    await seed.link({
      url: "https://example.com/yesterday",
      title: "Yesterday's link",
      createdAt: new Date(now - DAY_MS),
    });
    const fresh = await seed.idea({
      text: "Fresh idea\nWritten just now, about the feed.",
      updatedAt: new Date(now - 60_000),
    });
    const old = await seed.idea({
      text: "Older idea\nFrom a couple of days ago.",
      updatedAt: new Date(now - 2 * DAY_MS),
    });

    await openHome(page);
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).nth(0)).toContainText("Fresh idea");
    await expect(rows(page).nth(1)).toContainText("Yesterday's link");
    await expect(rows(page).nth(2)).toContainText("Older idea");

    // An idea's row: its kind and last edit where a link shows its domain,
    // and it opens the idea in this tab.
    const freshRow = rows(page).nth(0);
    await expect(freshRow).toHaveAttribute("data-cy", "idea-row");
    await expect(freshRow).toContainText("Idea · edited");
    const opener = freshRow.locator(`a[href="/ideas/${fresh}"]`);
    await expect(opener).toHaveCount(1);
    await expect(opener).not.toHaveAttribute("target", "_blank");
    await expect(rows(page).nth(2).locator(`a[href="/ideas/${old}"]`)).toHaveCount(1);

    // The grid: an idea is a text card with its title and snippet.
    await chooseView(page, "Grid");
    const card = page.locator('[data-cy="idea-card"]').filter({ hasText: "Fresh idea" });
    await expect(card).toBeVisible();
    await expect(card).toContainText("Written just now, about the feed.");
    await expect(card).toContainText("Idea · edited");
    await expect(page.locator('[data-cy="idea-card"]')).toHaveCount(2);
    await expect(page.locator('[data-cy="link-card"]')).toHaveCount(1);
  });

  test("an empty account says nothing is here yet", async ({ page }) => {
    await page.goto("/home");
    await expect(page.getByText("Nothing here yet")).toBeVisible();
  });

  test("an idea row selects like a link row", async ({ page, seed }) => {
    await seed.link({ url: "https://example.com/a", title: "A link" });
    await seed.idea({ text: "An idea\nwith a body" });

    await openHome(page);
    const ideaRow = page.locator('[data-cy="idea-row"]');
    await ideaRow.hover();
    await page.getByRole("checkbox", { name: "Select An idea" }).click();
    await expect(ideaRow).toHaveAttribute("data-selected", "true");
    // While selecting, a click on a row toggles it instead of opening it.
    await page.locator('[data-cy="link-item"]').click();
    await expect(page.locator('[data-cy="link-item"]')).toHaveAttribute(
      "data-selected",
      "true",
    );
    await expect(page).toHaveURL(/\/home$/);
    await ideaRow.click();
    await expect(ideaRow).not.toHaveAttribute("data-selected", "true");
    await expect(page).toHaveURL(/\/home$/);
  });
});
