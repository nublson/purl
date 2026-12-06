import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { chooseView, expect, test, waitForHydration } from "./fixtures";

// Home's list is a feed: links by when they were saved, ideas by when they
// were last edited, in one list (rows) or one grid (cards).

const DAY_MS = 24 * 60 * 60 * 1000;

/** Every row on the page, links and ideas, in display order. */
const rows = (page: Page) =>
  page.locator('[data-cy="link-item"], [data-cy="idea-row"]');

const searchField = (page: Page) =>
  page.getByRole("searchbox", { name: "Search your links or paste a link to save" });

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

  test("select a link and an idea, move them to a folder, Undo puts both back", async ({
    page,
    seed,
  }) => {
    await seed.folder({ name: "Reading", slug: "reading", emoji: "📚" });
    await seed.link({ url: "https://example.com/moved", title: "Moved link" });
    await seed.idea({ text: "Moved idea\nabout moving" });

    await openHome(page);
    await rows(page).first().hover();
    await page.getByRole("checkbox", { name: "Select Moved idea" }).click();
    await page.locator('[data-cy="link-item"]').click();
    const bar = page.getByRole("toolbar", { name: /^Selected (links|ideas|items)$/ });
    await expect(bar).toContainText("2 selected");
    // A link and an idea: the bar calls them items.
    await expect(bar).toHaveAttribute("aria-label", "Selected items");
    await expect(bar.getByRole("button", { name: "Delete 2 items" })).toBeVisible();

    await bar.getByRole("button", { name: "Move" }).click();
    await page.getByRole("menuitem", { name: "Reading" }).click();
    await expect(page.getByText("Moved 2 items to 📚 Reading")).toBeVisible();
    await expect(bar).toHaveCount(0);

    // Undo puts both back where they were: unfiled, so the folder is empty.
    const undone = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/links/bulk") && res.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Undo" }).click();
    await undone;
    await page.goto("/folders/reading");
    await expect(page.getByText("Nothing in this folder yet")).toBeVisible();
    await expect(rows(page)).toHaveCount(0);

    // Without Undo, both land in the folder.
    await openHome(page);
    await rows(page).first().hover();
    await page.getByRole("checkbox", { name: "Select Moved idea" }).click();
    await page.locator('[data-cy="link-item"]').click();
    await bar.getByRole("button", { name: "Move" }).click();
    await page.getByRole("menuitem", { name: "Reading" }).click();
    await expect(page.getByText("Moved 2 items to 📚 Reading")).toBeVisible();
    await page.goto("/folders/reading");
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator('[data-cy="idea-row"]')).toContainText("Moved idea");
  });

  test("an idea's menu moves it to a folder, with Undo", async ({ page, seed }) => {
    await seed.folder({ name: "Reading", slug: "reading", emoji: "📚" });
    await seed.idea({ text: "Filed idea" });

    await openHome(page);
    const ideaRow = page.locator('[data-cy="idea-row"]');
    await waitForHydration(page, 'button[aria-label="Open idea menu"]');
    await ideaRow.hover();
    await ideaRow.getByRole("button", { name: "Open idea menu" }).click();
    // Only what applies to an idea: no Copy link, Open in new tab or Show live.
    await expect(page.getByRole("menuitem", { name: "Copy link" })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: /Open in new tab/ })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Move to folder" }).click();
    await page.getByRole("menuitem", { name: "Reading" }).click();
    await expect(page.getByText("Moved 1 idea to 📚 Reading")).toBeVisible();
    const undone = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/links/bulk") && res.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Undo" }).click();
    await undone;
    await page.goto("/folders/reading");
    await expect(page.getByText("Nothing in this folder yet")).toBeVisible();

    // Moved again (no Undo): on Home, its menu now leads to its folder.
    await openHome(page);
    await waitForHydration(page, 'button[aria-label="Open idea menu"]');
    await ideaRow.hover();
    await ideaRow.getByRole("button", { name: "Open idea menu" }).click();
    await page.getByRole("menuitem", { name: "Move to folder" }).click();
    await page.getByRole("menuitem", { name: "Reading" }).click();
    await expect(page.getByText("Moved 1 idea to 📚 Reading")).toBeVisible();
    await ideaRow.hover();
    await ideaRow.getByRole("button", { name: "Open idea menu" }).click();
    await expect(page.getByRole("menuitem", { name: "Go to Reading" })).toBeVisible();
  });

  test("delete an idea from its menu, Undo restores it; without Undo it is gone after reload", async ({
    page,
    seed,
  }) => {
    await seed.link({ url: "https://example.com/stays", title: "Staying link" });
    await seed.idea({ text: "Doomed idea" });

    await openHome(page);
    const ideaRow = page.locator('[data-cy="idea-row"]');
    await waitForHydration(page, 'button[aria-label="Open idea menu"]');

    await ideaRow.hover();
    await ideaRow.getByRole("button", { name: "Open idea menu" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(page.getByText("Idea deleted")).toBeVisible();
    await expect(ideaRow).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(ideaRow).toHaveCount(1);

    await ideaRow.hover();
    await ideaRow.getByRole("button", { name: "Open idea menu" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(ideaRow).toHaveCount(0);
    // The delete goes out when the toast closes (5s).
    await page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/links/bulk") && res.request().method() === "DELETE",
      { timeout: 10_000 },
    );
    await page.reload();
    await expect(page.locator('[data-cy="link-item"]')).toHaveCount(1);
    await expect(ideaRow).toHaveCount(0);
  });

  test("Shift-click selects a range across links and ideas", async ({ page, seed }) => {
    const now = Date.now();
    await seed.link({
      url: "https://example.com/oldest",
      title: "Oldest link",
      createdAt: new Date(now - 4 * 60_000),
    });
    await seed.idea({ text: "Middle idea", updatedAt: new Date(now - 3 * 60_000) });
    await seed.link({
      url: "https://example.com/middle",
      title: "Middle link",
      createdAt: new Date(now - 2 * 60_000),
    });
    await seed.idea({ text: "Newest idea", updatedAt: new Date(now - 60_000) });

    await openHome(page);
    await expect(rows(page)).toHaveCount(4);
    await rows(page).first().hover();
    await page.getByRole("checkbox", { name: "Select Newest idea" }).click();
    await rows(page).nth(3).click({ modifiers: ["Shift"] });
    const bar = page.getByRole("toolbar", { name: /^Selected (links|ideas|items)$/ });
    await expect(bar).toContainText("4 selected");
    for (let i = 0; i < 4; i++) {
      await expect(rows(page).nth(i)).toHaveAttribute("data-selected", "true");
    }
  });

  test("/ideas redirects to /home", async ({ page }) => {
    await page.goto("/ideas");
    await expect(page).toHaveURL(/\/home$/);
  });

  test("search on Home finds an idea by a word in its body", async ({ page, seed }) => {
    await seed.link({ url: "https://example.com/unrelated", title: "Unrelated link" });
    await seed.idea({ text: "Weekend plan\nBuy a kayak paddle before Saturday." });
    await seed.idea({ text: "Other thought\nNothing about boats." });

    await openHome(page);
    await expect(rows(page)).toHaveCount(3);
    await searchField(page).fill("kayak");
    // Only the idea whose body has the word, not its title.
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toHaveAttribute("data-cy", "idea-row");
    await expect(rows(page).first()).toContainText("Weekend plan");
  });

  test("a folder page lists its ideas, and its Add section adds an idea from elsewhere", async ({
    page,
    seed,
  }) => {
    const reading = await seed.folder({ name: "Reading", slug: "reading", emoji: "📚" });
    await seed.idea({ text: "Filed idea\nabout books", folderId: reading });
    await seed.link({ url: "https://example.com/filed", title: "Filed link", folderId: reading });
    await seed.idea({ text: "Loose idea\nabout books too" });

    await page.goto("/folders/reading");
    await waitForHydration(page, '[data-cy="idea-row"]');
    // Its own links and ideas, not the unfiled idea.
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator('[data-cy="idea-row"]')).toContainText("Filed idea");

    // A search lists the unfiled idea under "Add to 📚 Reading".
    await searchField(page).fill("books");
    const section = page.locator('[data-cy="omnibox-add-section"]');
    await expect(section.getByRole("heading")).toHaveText(/Add to\s*.*Reading/);
    const addRows = page.locator('[data-cy="omnibox-add-row"]');
    await expect(addRows).toHaveCount(1);
    await expect(addRows).toContainText("Loose idea");
    await expect(addRows).toContainText("Idea · edited");

    // Adding it moves it in at once, with Undo; without Undo it stays.
    await page.getByRole("button", { name: "Add Loose idea to Reading" }).click();
    await expect(addRows).toHaveCount(0);
    await expect(page.locator('[data-cy="idea-row"]')).toHaveCount(2);
    await expect(page.getByText("Moved 1 idea to 📚 Reading")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(addRows).toHaveCount(1);
    await expect(page.locator('[data-cy="idea-row"]')).toHaveCount(1);

    const moved = page.waitForResponse(
      // The move into Reading, not the Undo's revert answering late.
      (res) =>
        res.url().endsWith("/api/links/bulk") &&
        res.request().method() === "PATCH" &&
        res.request().postDataJSON()?.folderId === reading,
    );
    await page.getByRole("button", { name: "Add Loose idea to Reading" }).click();
    await moved;
    await page.goto("/folders/reading");
    await expect(page.locator('[data-cy="idea-row"]')).toHaveCount(2);
    await expect(page.locator('[data-cy="idea-row"]').filter({ hasText: "Loose idea" })).toHaveCount(1);
  });

  test("an idea page's folder menu reads its folder", async ({ page, seed }) => {
    const reading = await seed.folder({ name: "Reading", slug: "reading", emoji: "📚" });
    const filed = await seed.idea({ text: "Filed idea", folderId: reading });
    const loose = await seed.idea({ text: "Loose idea" });

    await page.goto(`/ideas/${filed}`);
    await expect(page.getByRole("button", { name: "Folder: Reading" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Folder: Ideas" })).toHaveCount(0);

    await page.goto(`/ideas/${loose}`);
    await expect(page.getByRole("button", { name: "Folder: Home" })).toBeVisible();

    // A new idea started from a folder reads as that folder too.
    await page.goto(`/ideas/new?folder=${reading}`);
    await expect(page.getByRole("button", { name: "Folder: Reading" })).toBeVisible();
  });
});

test.describe("Ideas in the feed, on a phone", () => {
  // Phones start ideas from the New idea button (the header's + is for
  // pointers that hover).
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("New idea from the button on a folder page files the idea there", async ({ page, seed }) => {
    const reading = await seed.folder({ name: "Reading", slug: "reading", emoji: "📚" });

    await page.goto("/folders/reading");
    const button = page.locator('[data-cy="new-idea-button"]');
    await waitForHydration(page, '[data-cy="new-idea-button"]');
    await expect(button).toHaveAttribute("href", `/ideas/new?folder=${reading}`);
    await button.tap();
    await expect(page).toHaveURL(new RegExp(`/ideas/new\\?folder=${reading}$`));
    const editor = page.locator('[role="textbox"][aria-label="Idea"]');
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.type("Started in Reading");
    await expect(page).toHaveURL(/\/ideas\/(?!new)[^/?#]+$/);
    const id = new URL(page.url()).pathname.split("/").pop()!;
    const res = await page.request.get(`/api/ideas/${id}`);
    expect(((await res.json()) as { idea: { folderId: string | null } }).idea.folderId).toBe(
      reading,
    );

    // Typed into the text, not the title: the row reads "New idea".
    await page.goto("/folders/reading");
    await expect(page.locator('[data-cy="idea-row"]')).toContainText("New idea");
  });

  test("a ?folder= that isn't one of yours starts the idea unfiled", async ({ page }) => {
    await page.goto("/ideas/new?folder=not-a-folder");
    await expect(page.getByRole("button", { name: "Folder: Home" })).toBeVisible();
    const editor = page.locator('[role="textbox"][aria-label="Idea"]');
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.type("Unfiled after all");
    await expect(page).toHaveURL(/\/ideas\/(?!new)[^/?#]+$/);
    const id = new URL(page.url()).pathname.split("/").pop()!;
    const res = await page.request.get(`/api/ideas/${id}`);
    expect(((await res.json()) as { idea: { folderId: string | null } }).idea.folderId).toBeNull();
  });
});

const PIXEL = fs.readFileSync(path.join(__dirname, "fixtures", "uploads", "pixel.png"));
const COVER = "https://example.test/cover.png";

/** Serves the cover image (or a 404 with `broken`). */
async function serveCover(page: Page, { broken = false } = {}) {
  await page.route(COVER, (route) =>
    broken
      ? route.fulfill({ status: 404 })
      : route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

test.describe("Idea covers", () => {
  test("an image-first idea shows its image as the card cover", async ({ page, seed }) => {
    await serveCover(page);
    await seed.idea({ text: "Caption", title: "Holiday", cover: { url: COVER, width: 800, height: 600 } });
    await openHome(page);
    await chooseView(page, "Grid");
    const card = page.locator('[data-cy="idea-card"]');
    const cover = card.locator("img[data-idea-cover]");
    await expect(cover).toHaveAttribute("src", COVER);
    await expect(cover).toBeVisible();
    const ratio = await card
      .locator("[data-idea-cover-box]")
      .evaluate((el) => getComputedStyle(el).aspectRatio);
    expect(ratio).toBe("800 / 600");
    await expect(card).toContainText("Holiday");
    await expect(card.locator("[data-idea-preview]")).toHaveCount(0);
  });

  test("a text idea's card shows its text, then its title", async ({ page, seed }) => {
    await seed.idea({ text: "The body of the note", title: "Groceries" });
    await openHome(page);
    await chooseView(page, "Grid");
    const card = page.locator('[data-cy="idea-card"]');
    const preview = card.locator("[data-idea-preview]");
    await expect(preview).toHaveText("The body of the note");
    const previewFirst = await card.evaluate((el) => {
      const p = el.querySelector("[data-idea-preview]");
      const title = [...el.querySelectorAll("span")].find((s) => s.textContent === "Groceries");
      return !!p && !!title && !!(p.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(previewFirst).toBe(true);
  });

  test("a broken cover falls back to the text preview", async ({ page, seed }) => {
    await serveCover(page, { broken: true });
    await seed.idea({ text: "Still readable", title: "Lost photo", cover: { url: COVER } });
    await openHome(page);
    await chooseView(page, "Grid");
    const card = page.locator('[data-cy="idea-card"]');
    await expect(card.locator("[data-idea-preview]")).toHaveText("Still readable");
    await expect(card.locator("img[data-idea-cover]")).toHaveCount(0);
  });

  test("an untitled idea reads New idea", async ({ page, seed }) => {
    await seed.idea({ text: "Only a body", title: null });
    await openHome(page);
    await expect(rows(page).first()).toContainText("New idea");
    await chooseView(page, "Grid");
    await expect(page.locator('[data-cy="idea-card"]')).toContainText("New idea");
  });

  test("a row shows the cover in the icon slot", async ({ page, seed }) => {
    await serveCover(page);
    await seed.idea({ text: "Caption", title: "Holiday", cover: { url: COVER, width: 800, height: 600 } });
    await openHome(page);
    const row = rows(page).first();
    const icon = row.locator(`img[src="${COVER}"]`);
    await expect(icon).toBeVisible();
    expect(await icon.evaluate((el) => getComputedStyle(el).objectFit)).toBe("cover");
  });
});
