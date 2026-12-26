import type { Page } from "@playwright/test";
import { chooseView, expect, expectSolidHeader, headerViewButton, test, waitForHydration } from "./fixtures";
import { setAccountView } from "./support/db";

// The owner's grid: chosen in the user menu (View mode: List / Grid), saved on the
// account, and the shared folder's cards and masonry with the owner's
// actions (open marks read, select, the row menu).

const cards = (page: Page) => page.locator('[data-cy="link-card"]');
const card = (page: Page, title: string) => cards(page).filter({ hasText: title });

async function openHome(page: Page) {
  await page.goto("/home");
  await waitForHydration(page, '[data-cy="link-item"], [data-cy="link-card"]');
  await page.waitForLoadState("networkidle");
}

/** The header's List / Grid switch, waiting for the choice to be saved. */
test.describe("Owner grid view", () => {
  for (const view of ["LIST", "GRID"] as const) {
    test(`reaching the end loads one page, then waits for the next scroll (${view})`, async ({ page, seed, testUser }) => {
      const now = Date.now();
      for (let i = 0; i < 130; i++) {
        await seed.link({
          url: `https://pearl-${i}.example`,
          title: `Pearl ${i}`,
          createdAt: new Date(now - i * 60_000),
        });
      }
      await setAccountView(testUser.id, view);
      await openHome(page);
      const pearls = page.locator('[data-cy="link-item"], [data-cy="link-card"]');
      await expect(pearls).toHaveCount(30);
      const main = page.locator("main");
      const toEnd = () => main.evaluate((el) => el.scrollTo(0, el.scrollHeight));

      for (const count of [60, 90]) {
        await toEnd();
        await expect(pearls).toHaveCount(count);
        // Long enough for a runaway load to bring the next page.
        await page.waitForTimeout(1000);
        await expect(pearls).toHaveCount(count);
      }
      await setAccountView(testUser.id, "LIST");
    });
  }

  test("a folder search's grid loads one page at its end too", async ({ page, seed, testUser }) => {
    const folder = await seed.folder({ name: "Alpha", slug: "alpha" });
    const now = Date.now();
    for (let i = 0; i < 130; i++) {
      await seed.link({
        url: `https://pearl-${i}.example`,
        title: `Pearl ${i}`,
        folderId: folder,
        createdAt: new Date(now - i * 60_000),
      });
    }
    await setAccountView(testUser.id, "GRID");
    await page.goto("/folders/alpha");
    await waitForHydration(page, '[data-cy="link-card"]');
    await page.getByRole("searchbox").fill("Pearl");
    // The search's answer is in: "Search all" sits below the grid.
    await expect(page.locator('[data-flip="search-all"]')).toBeAttached();
    await expect(cards(page)).toHaveCount(30);

    await page.locator("main").evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(cards(page)).toHaveCount(60);
    await page.waitForTimeout(1000);
    await expect(cards(page)).toHaveCount(60);
    await setAccountView(testUser.id, "LIST");
  });

  test("the user menu switches Home to a grid, remembered on the account", async ({ page, seed }, testInfo) => {
    for (const title of ["Alpha", "Bravo", "Charlie"]) {
      await seed.link({ url: `https://${title.toLowerCase()}.example`, title });
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    await openHome(page);
    await expect(cards(page)).toHaveCount(0);

    await chooseView(page, "Grid");
    await expect(cards(page)).toHaveCount(3);
    await expect(page.locator('[data-cy="link-item"]')).toHaveCount(0);
    // The day heading stays.
    await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath("grid.png") });

    // Saved on the account: the server renders the grid after a reload.
    await page.reload();
    await waitForHydration(page, '[data-cy="link-card"]');
    await expect(cards(page)).toHaveCount(3);
    await expect(headerViewButton(page, "Grid")).toHaveAttribute("aria-pressed", "true");

    await chooseView(page, "List");
    await expect(page.locator('[data-cy="link-item"]')).toHaveCount(3);
    await expect(cards(page)).toHaveCount(0);
  });

  test("the header stays solid over the cards", async ({ page, seed }) => {
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await openHome(page);
    await expectSolidHeader(page);
  });

  test("tabbing back up the list never leaves the focus under the header", async ({ page, seed }) => {
    for (let i = 0; i < 20; i++) {
      await seed.link({ url: `https://site-${i}.example`, title: `Site ${i}` });
    }
    await page.setViewportSize({ width: 1100, height: 500 });
    await openHome(page);
    const rows = page.locator('[data-cy="link-item"] > a[href]');
    await rows.last().focus();
    const headerBottom = await page
      .locator("header")
      .evaluate((el) => el.getBoundingClientRect().bottom);
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Shift+Tab");
      const top = await page.evaluate(() => {
        const focused = document.activeElement;
        return focused?.closest("main") ? focused.getBoundingClientRect().top : null;
      });
      if (top === null) break;
      expect(top).toBeGreaterThanOrEqual(headerBottom);
    }
  });

  // 320px is also a 1280px window zoomed to 400%.
  test("a narrow window still shows part of the folder's name in the header", async ({ page, seed }) => {
    await seed.folder({ name: "Research for the spring workshop", slug: "research", isPublic: true });
    for (const width of [320, 399, 400, 640]) {
      await page.setViewportSize({ width, height: 568 });
      await page.goto("/folders/research");
      await waitForHydration(page, 'button[aria-label^="Public"]');
      const name = page
        .locator("header")
        .getByText("Research for the spring workshop", { exact: true });
      const box = await name.boundingBox();
      expect(box?.width ?? 0, `${width}px window`).toBeGreaterThanOrEqual(40);
      if (width >= 400) continue;
      // The hidden + leaves no gap: Share and the view button sit 8px apart,
      // like their placeholders.
      const share = await page.getByRole("button", { name: /^Public/ }).boundingBox();
      const view = await page.getByRole("button", { name: "Switch to grid view" }).boundingBox();
      expect(view!.x - (share!.x + share!.width)).toBe(8);
    }
  });

  test("the grid follows the window's width without a reload", async ({ page, seed }) => {
    for (const title of ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"]) {
      await seed.link({ url: `https://${title.toLowerCase()}.example`, title });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await openHome(page);
    await chooseView(page, "Grid");
    await expect(cards(page)).toHaveCount(6);
    const columns = async () =>
      new Set(
        await cards(page).evaluateAll((all) =>
          all.map((el) => Math.round(el.getBoundingClientRect().left)),
        ),
      ).size;
    await expect.poll(columns).toBe(4);

    // Narrower than md: two columns, every card on screen.
    await page.setViewportSize({ width: 500, height: 900 });
    await expect.poll(columns).toBe(2);
    const rights = await cards(page).evaluateAll((all) =>
      all.map((el) => el.getBoundingClientRect().right),
    );
    expect(Math.max(...rights)).toBeLessThanOrEqual(500);

    // Small tablets (an iPad mini's 744px portrait): three columns, on screen.
    await page.setViewportSize({ width: 744, height: 1000 });
    await expect.poll(columns).toBe(3);
    const tabletRights = await cards(page).evaluateAll((all) =>
      all.map((el) => el.getBoundingClientRect().right),
    );
    expect(Math.max(...tabletRights)).toBeLessThanOrEqual(744);

    // And back.
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(columns).toBe(4);
  });

  test("a card opens its link, selects, and has the row menu", async ({ page, seed }) => {
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await seed.link({ url: "https://bravo.example", title: "Bravo" });
    await openHome(page);
    await chooseView(page, "Grid");

    // Open: a new tab.
    await page.context().route("https://alpha.example/**", (route) => route.abort());
    const popup = page.waitForEvent("popup");
    await card(page, "Alpha").locator("a[href]").click();
    await (await popup).close();
    await expect(card(page, "Alpha").locator("a[href]")).toHaveAttribute(
      "aria-label",
      "Alpha (opens in new tab)",
    );

    // Select: the checkbox in the corner, then a click toggles a card.
    await card(page, "Bravo").hover();
    await page.getByRole("checkbox", { name: "Select Bravo" }).click();
    const bar = page.getByRole("toolbar", { name: "Selected links" });
    await expect(bar).toContainText("1 selected");
    const noPopup = page.waitForEvent("popup", { timeout: 800 }).catch(() => null);
    await card(page, "Alpha").click();
    expect(await noPopup).toBeNull();
    await expect(bar).toContainText("2 selected");
    await page.keyboard.press("Escape");
    await expect(bar).toHaveCount(0);

    // The row menu, from the corner: Delete fades the card out with Undo.
    await card(page, "Bravo").hover();
    await card(page, "Bravo").getByRole("button", { name: "Open link menu" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(card(page, "Bravo")).toHaveCount(0);
    await expect(page.getByText("Link deleted")).toBeVisible();
  });

  test("Folder tags show each link's folder on Home, saved on the account", async ({ page, seed }, testInfo) => {
    const reading = await seed.folder({ name: "Reading", slug: "reading", emoji: "📚" });
    await seed.link({ url: "https://alpha.example", title: "Alpha", folderId: reading });
    await seed.link({ url: "https://bravo.example", title: "Bravo" });
    await openHome(page);
    // A row: the folder's emoji as a badge on the favicon's corner.
    const badges = page.locator('[data-cy="folder-badge"]:visible');
    await expect(badges).toHaveCount(0);
    // Tags off: the filed row still has its Go to folder button on hover.
    const alphaRow = page.locator('[data-cy="link-item"]').filter({ hasText: "Alpha" });
    await alphaRow.hover();
    await expect(alphaRow.getByRole("link", { name: "Go to Reading" })).toBeVisible();
    const bravoRow = page.locator('[data-cy="link-item"]').filter({ hasText: "Bravo" });
    await bravoRow.hover();
    await expect(bravoRow.getByRole("link", { name: /^Go to/ })).toHaveCount(0);

    // On: the menu stays open, and the filed link gets its folder's tag.
    await page.getByRole("button", { name: "Account menu" }).click();
    const toggle = page.getByRole("menuitemcheckbox", { name: "Folder tags" });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    const saved = page.waitForResponse(
      (res) => res.url().endsWith("/api/user/layout") && res.request().method() === "PATCH",
    );
    await toggle.click();
    expect((await saved).ok()).toBe(true);
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(badges).toHaveCount(1);
    // No chip in the row; the name is the link's description.
    const alpha = page.locator('[data-cy="link-item"]').filter({ hasText: "Alpha" });
    await expect(alpha.locator('[data-cy="folder-tag"]')).toHaveCount(0);
    await expect(alpha.getByRole("link", { name: /^Alpha/ })).toHaveAccessibleDescription(/In Reading/);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: testInfo.outputPath("tags-list.png") });

    // Saved: still on after a reload, in the grid too.
    await page.reload();
    await waitForHydration(page, '[data-cy="link-item"]');
    await expect(badges).toHaveCount(1);
    await chooseView(page, "Grid");
    await expect(card(page, "Alpha").locator('[data-cy="folder-badge"]:visible')).toHaveCount(1);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath("tags-grid.png") });

    // Beside the card's ⋯, on hover: a link straight to its folder.
    await card(page, "Alpha").hover();
    await card(page, "Alpha").getByRole("link", { name: "Go to Reading" }).click();
    await expect(page).toHaveURL(/\/folders\/reading$/);

    // A folder page shows no tags: every link there is in that folder.
    await waitForHydration(page, '[data-cy="link-card"]');
    await expect(page.locator('[data-cy="folder-tag"]:visible, [data-cy="folder-badge"]:visible')).toHaveCount(0);
  });
});

test.describe("Layout saves", () => {
  test("a quick on-then-off saves in order, so the account ends on off", async ({ page, seed }) => {
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await openHome(page);
    // The first save is slow: it would land after the second if both were
    // sent at once.
    const sent: unknown[] = [];
    let first = true;
    await page.route("**/api/user/layout", async (route) => {
      sent.push(route.request().postDataJSON().folderTags);
      if (first) {
        first = false;
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
      await route.continue();
    });

    // Wait for the last save's own response before reloading: "networkidle"
    // can come while it's still in flight (WebKit, under load), and the
    // reload would abort it, leaving the account on the first save.
    const lastSaved = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/user/layout") &&
        res.request().postDataJSON()?.folderTags === false,
    );
    await page.getByRole("button", { name: "Account menu" }).click();
    const toggle = page.getByRole("menuitemcheckbox", { name: "Folder tags" });
    await toggle.click();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    // One at a time: the second waits for the first.
    await expect.poll(() => sent).toEqual([true, false]);
    expect((await lastSaved).ok()).toBe(true);
    await page.unroute("**/api/user/layout");

    await page.reload();
    await waitForHydration(page, '[data-cy="link-item"]');
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(
      page.getByRole("menuitemcheckbox", { name: "Folder tags" }),
    ).toHaveAttribute("aria-checked", "false");
  });

  test("deleting a card from the keyboard moves focus to the next card", async ({ page, seed }) => {
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await new Promise((resolve) => setTimeout(resolve, 15));
    await seed.link({ url: "https://bravo.example", title: "Bravo" });
    await openHome(page);
    await chooseView(page, "Grid");

    // Bravo (newest) first: delete it, by keyboard, from its menu.
    await card(page, "Bravo").hover();
    await card(page, "Bravo").getByRole("button", { name: "Open link menu" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Delete" }).focus();
    await page.keyboard.press("Enter");
    await expect(card(page, "Bravo")).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label")))
      .toBe("Alpha (opens in new tab)");
  });
});

test.describe("Folder tags on phones", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a row and a card show the folder's emoji on their favicon", async ({ page, seed }, testInfo) => {
    const folder = await seed.folder({ name: "Design Engineer", slug: "design", emoji: "🧑‍🎨" });
    await seed.link({ url: "https://alpha.example", title: "Alpha", folderId: folder });
    await page.goto("/home");
    await waitForHydration(page, '[data-cy="link-item"]');
    await page.getByRole("button", { name: "Account menu" }).tap();
    await page.getByRole("menuitemcheckbox", { name: "Folder tags" }).tap();
    await page.keyboard.press("Escape");

    // A row: the emoji on the favicon's corner, nothing beside the title;
    // the name is the link's description.
    const row = page.locator('[data-cy="link-item"]').filter({ hasText: "Alpha" });
    await expect(row.locator('[data-cy="folder-badge"]')).toBeVisible();
    await expect(row.locator('[data-cy="folder-tag"]')).toHaveCount(0);
    await expect(row.getByRole("link", { name: /^Alpha/ })).toHaveAccessibleDescription(/In Design Engineer/);
    // No "Go to" button on touch: the ⋯ is always shown there.
    await expect(row.getByRole("link", { name: "Go to Design Engineer" })).toBeHidden();
    // The menu has it instead, first.
    await row.getByRole("button", { name: "Open link menu" }).tap();
    const goTo = page.getByRole("menuitem", { name: "Go to Design Engineer" });
    await expect(goTo).toHaveAttribute("href", "/folders/design");
    await expect(page.getByRole("menuitem").first()).toHaveText(/Go to Design Engineer/);
    await page.keyboard.press("Escape");
    await page.screenshot({ path: testInfo.outputPath("tag-list.png") });

    // A card: the same badge on its favicon, no tag line; the name is the
    // link's description.
    await chooseView(page, "Grid", { tap: true });
    await waitForHydration(page, '[data-cy="link-card"]');
    const alphaCard = card(page, "Alpha");
    await expect(alphaCard.locator('[data-cy="folder-badge"]')).toBeVisible();
    await expect(alphaCard.locator('[data-cy="folder-tag"]')).toHaveCount(0);
    await expect(alphaCard.getByRole("link", { name: /^Alpha/ })).toHaveAccessibleDescription(/In Design Engineer/);
    await page.screenshot({ path: testInfo.outputPath("tag-grid.png") });
  });

  test("the server's HTML already shows the badge, before any script runs", async ({ page, seed }) => {
    const folder = await seed.folder({ name: "Design Engineer", slug: "design", emoji: "🧑‍🎨" });
    await seed.link({ url: "https://alpha.example", title: "Alpha", folderId: folder });
    const saved = await page.request.patch("/api/user/layout", { data: { folderTags: true } });
    expect(saved.ok()).toBe(true);
    // No app scripts: what shows is the server's HTML and the CSS alone (the
    // row's tag must never depend on hydration).
    await page.route("**/*", (route) =>
      route.request().resourceType() === "script" ? route.abort() : route.continue(),
    );
    await page.goto("/home");
    const row = page.locator('[data-cy="link-item"]').filter({ hasText: "Alpha" });
    await expect(row.locator('[data-cy="folder-badge"]')).toBeVisible();
    await expect(row.locator('[data-cy="folder-tag"]')).toHaveCount(0);
  });

  test("a card's menu closes on one tap outside, with Move to folder open", async ({ page, seed }) => {
    const folder = await seed.folder({ name: "Design Engineer", slug: "design", emoji: "🧑‍🎨" });
    await seed.link({ url: "https://alpha.example", title: "Alpha", folderId: folder });
    await page.goto("/home");
    await waitForHydration(page, '[data-cy="link-item"]');
    await chooseView(page, "Grid", { tap: true });
    await waitForHydration(page, '[data-cy="link-card"]');

    await card(page, "Alpha").getByRole("button", { name: "Open link menu" }).tap();
    await page.getByRole("menuitem", { name: "Move to folder" }).tap();
    await expect(page.getByRole("menuitem", { name: /Design Engineer/ }).first()).toBeVisible();
    // The press inside the menu used to be stopped on its way up, so
    // Radix took the next outside tap for an inside one.
    await page.touchscreen.tap(195, 780);
    await expect(page.getByRole("menu")).toHaveCount(0);
  });
});

test.describe("Per-folder view", () => {
  async function openFolder(page: Page, slug: string) {
    await page.goto(`/folders/${slug}`);
    await waitForHydration(page, '[data-cy="link-item"], [data-cy="link-card"]');
    await page.waitForLoadState("networkidle");
  }

  type Seed = {
    folder: (folder: { name: string; slug: string }) => Promise<string>;
    link: (link: { url: string; title: string; folderId?: string }) => Promise<string>;
  };

  async function seedTwoFolders(seed: Seed) {
    const a = await seed.folder({ name: "Alpha", slug: "alpha" });
    const b = await seed.folder({ name: "Bravo", slug: "bravo" });
    await seed.link({ url: "https://a.example", title: "In Alpha", folderId: a });
    await seed.link({ url: "https://b.example", title: "In Bravo", folderId: b });
    await seed.link({ url: "https://home.example", title: "Unfiled" });
    return { a, b };
  }

  test("a folder keeps its own view; Home and other folders don't change", async ({ page, seed }) => {
    await seedTwoFolders(seed);
    await openFolder(page, "alpha");
    await chooseView(page, "Grid");
    await expect(cards(page)).toHaveCount(1);

    await openFolder(page, "bravo");
    await expect(cards(page)).toHaveCount(0);
    await openHome(page);
    await expect(cards(page)).toHaveCount(0);

    // Saved on the folder: the server renders it as a grid after a reload.
    await openFolder(page, "alpha");
    await expect(cards(page)).toHaveCount(1);
    await page.reload();
    await waitForHydration(page, '[data-cy="link-card"]');
    await expect(cards(page)).toHaveCount(1);
  });

  test("switching folders with digit keys follows each folder's view", async ({ page, seed }) => {
    await seedTwoFolders(seed);
    await openFolder(page, "alpha");
    await chooseView(page, "Grid");
    await page.keyboard.press("3");
    await expect(page).toHaveURL(/\/folders\/bravo$/);
    await expect(page.locator('[data-cy="link-item"]')).toHaveCount(1);
    await page.keyboard.press("2");
    await expect(page).toHaveURL(/\/folders\/alpha$/);
    await expect(cards(page)).toHaveCount(1);
    await expect(headerViewButton(page, "Grid")).toHaveAttribute("aria-pressed", "true");
  });

  test("a folder without its own view follows Home's; one with its own doesn't", async ({ page, seed, testUser }) => {
    await seedTwoFolders(seed);
    // Bravo gets its own list (via grid, since it already shows Home's list).
    await openFolder(page, "bravo");
    await chooseView(page, "Grid");
    await chooseView(page, "List");

    await openHome(page);
    await chooseView(page, "Grid");
    await openFolder(page, "alpha");
    await expect(cards(page)).toHaveCount(1);
    await openFolder(page, "bravo");
    await expect(cards(page)).toHaveCount(0);
    await setAccountView(testUser.id, "LIST");
  });
});
