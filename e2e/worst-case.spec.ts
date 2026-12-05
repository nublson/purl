import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chooseView, expect, test, waitForHydration } from "./fixtures";
import { pool } from "./support/db";
import {
  LONG_ACCOUNT_NAME,
  LONG_FOLDER_DESCRIPTION,
  LONG_FOLDER_NAME,
  LONG_USERNAME,
  WORST_IDEAS,
  WORST_LINKS,
} from "./support/worst-case";

/**
 * A visual stress test, not a regression gate: seeds the worst-case data
 * (`support/worst-case.ts`) and screenshots each surface at phone, tablet
 * and desktop widths into `E2E_WORST_CASE_DIR` (default
 * `test-results/worst-case`) for a person to look at. Run on demand:
 * `E2E_WORST_CASE=1 pnpm test:e2e worst-case --project chromium`.
 */
test.skip(!process.env.E2E_WORST_CASE, "Visual audit; set E2E_WORST_CASE=1 to run.");

const OUT = resolve(process.env.E2E_WORST_CASE_DIR ?? "test-results/worst-case");
const WIDTHS = [
  { name: "320", width: 320, height: 700 },
  { name: "390", width: 390, height: 844 },
  { name: "768", width: 768, height: 1000 },
  { name: "1280", width: 1280, height: 860 },
];

async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: resolve(OUT, `${name}.png`) });
}

test.describe("worst case", () => {
  // One browser: the audit gives the worker's user the one LONG_USERNAME
  // (usernames are unique) and writes fixed screenshot names.
  test.skip(({ browserName }) => browserName !== "chromium", "Chromium only");
  // `page` first: its context resets the account, so seed after it.
  test.beforeEach(async ({ page, seed, testUser }) => {
    void page;
    test.setTimeout(180_000);
    await pool.query(`UPDATE "users" SET "name" = $2, "username" = $3 WHERE "id" = $1`, [
      testUser.id,
      LONG_ACCOUNT_NAME,
      LONG_USERNAME,
    ]);
    const folderId = await seed.folder({
      name: LONG_FOLDER_NAME,
      slug: "research",
      emoji: "🧑‍🔬",
      description: LONG_FOLDER_DESCRIPTION,
      isPublic: true,
    });
    await seed.folder({ name: "A", slug: "a" });
    const now = Date.now();
    for (const [i, link] of [...WORST_LINKS].reverse().entries()) {
      await seed.link({
        ...link,
        folderId: i % 2 ? folderId : undefined,
        createdAt: new Date(now - (WORST_LINKS.length - i) * 60_000),
      });
    }
    for (const [i, idea] of WORST_IDEAS.entries()) {
      await seed.idea({ ...idea, updatedAt: new Date(now - i * 3_600_000) });
    }
  });

  test.afterEach(async ({ testUser }) => {
    await pool.query(`UPDATE "users" SET "username" = $2 WHERE "id" = $1`, [
      testUser.id,
      `e2e-${testUser.id.slice(0, 8)}`,
    ]);
  });

  for (const size of WIDTHS) {
    test(`home and folder at ${size.name}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto("/home");
      await waitForHydration(page, 'button[aria-label="Account menu"]');
      await shot(page, `home-list-${size.name}`);

      await page.getByRole("button", { name: "Account menu" }).click();
      await shot(page, `user-menu-${size.name}`);
      await page.keyboard.press("Escape");

      await chooseView(page, "Grid");
      await shot(page, `home-grid-${size.name}`);
      await chooseView(page, "List");

      await page.goto("/folders/research");
      await waitForHydration(page, 'button[aria-label="Account menu"]');
      await shot(page, `folder-${size.name}`);

      await page.getByRole("button", { name: /Share|Public/ }).first().click();
      await shot(page, `share-${size.name}`);
      await page.keyboard.press("Escape");

      const omnibox = page.getByRole("combobox").or(page.getByPlaceholder(/Search/)).first();
      await omnibox.fill("e");
      await page.waitForTimeout(1200);
      await shot(page, `folder-search-${size.name}`);
      await omnibox.fill("");

      await page.goto(`/@${LONG_USERNAME}/research`);
      await shot(page, `shared-list-${size.name}`);
    });
  }

  test("menus and dialogs at 390 and 1280", async ({ page }) => {
    for (const size of [WIDTHS[1], WIDTHS[3]]) {
      await page.setViewportSize(size);
      await page.goto("/folders/research");
      await waitForHydration(page, 'button[aria-label="Account menu"]');
      await page.getByRole("button", { name: /^Folder:/ }).click();
      await shot(page, `folder-menu-${size.name}`);
      await page.keyboard.press("Escape");

      await page.goto("/home?settings=account");
      await page.getByRole("dialog").getByRole("tabpanel").waitFor();
      await page.waitForTimeout(1500);
      await shot(page, `settings-account-${size.name}`);
      await page.goto("/home?settings=usage");
      await page.getByRole("dialog").getByRole("tabpanel").waitFor();
      await page.waitForTimeout(1500);
      await shot(page, `settings-usage-${size.name}`);
      await page.goto("/home?settings=import");
      await page.getByRole("dialog").getByRole("tabpanel").waitFor();
      await page.waitForTimeout(1500);
      await shot(page, `settings-import-${size.name}`);
      await page.keyboard.press("Escape");

      await page.goto("/home");
      await waitForHydration(page, '[data-cy="link-row"], [data-cy="idea-row"]');
      const row = page.locator('[data-cy="idea-row"]').first();
      await row.hover();
      await row.getByRole("checkbox").first().click({ force: true });
      await shot(page, `selection-${size.name}`);
      await page.keyboard.press("Escape");

      const ideas = page.locator('[data-cy="idea-row"] a');
      await ideas.first().click();
      await page.waitForURL(/\/ideas\//);
      await shot(page, `idea-page-${size.name}`);
    }
    expect(true).toBe(true);
  });

  test("empty home at 390", async ({ page, testUser }) => {
    await pool.query(`DELETE FROM "links" WHERE "userId" = $1`, [testUser.id]);
    await pool.query(`DELETE FROM "ideas" WHERE "userId" = $1`, [testUser.id]);
    await page.setViewportSize(WIDTHS[1]);
    await page.goto("/home");
    await shot(page, "home-empty-390");
    await page.goto("/folders/research");
    await shot(page, "folder-empty-390");
  });
});
