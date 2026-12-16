import type { Page } from "@playwright/test";
import { expect, test, waitForHydration } from "./fixtures";

// The round button beside the search field: creates a folder, on every
// pointer. Where Ideas pages were, the app goes Home.

const button = (page: Page) => page.locator('[data-cy="new-folder-button"]');
const dialog = (page: Page) => page.getByRole("dialog", { name: "New folder" });

async function openHome(page: Page) {
  await page.goto("/home");
  await waitForHydration(page, '[data-cy="new-folder-button"]');
}

async function createFolder(page: Page, name: string) {
  await dialog(page).getByLabel("Folder name").fill(name);
  await dialog(page).getByRole("button", { name: "Create folder" }).click();
}

test("a click opens the folder dialog, and creating opens the folder", async ({ page }) => {
  await openHome(page);
  await button(page).click();
  await createFolder(page, "Recipes");
  await expect(page).toHaveURL(/\/folders\/recipes$/);
});

test("from a keyboard, closing the dialog puts focus back on the button", async ({ page }) => {
  await openHome(page);
  await button(page).focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(button(page)).toBeFocused();
});

test("at the folder limit it says so instead of opening", async ({ page, seed }) => {
  for (let i = 1; i <= 100; i++) await seed.folder({ name: `F${i}`, slug: `f${i}` });
  await openHome(page);
  await expect(button(page)).toHaveAttribute("aria-disabled", "true");
  // `force`: Playwright waits for an aria-disabled button to be enabled.
  await button(page).click({ force: true });
  await expect(page.getByText(/You’ve reached 100 folders/)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
});

test("old Ideas addresses go Home", async ({ page }) => {
  for (const path of ["/ideas", "/ideas/new", "/ideas/some-id"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/home$/);
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test("a tap opens the folder dialog", async ({ page }) => {
    await openHome(page);
    await button(page).tap();
    await createFolder(page, "Trips");
    await expect(page).toHaveURL(/\/folders\/trips$/);
  });

  test("the dialog stays above the on-screen keyboard", async ({ page }) => {
    await openHome(page);
    await button(page).tap();
    await expect(dialog(page)).toBeVisible();
    // Playwright has no on-screen keyboard: set what KeyboardInset sets.
    const keyboard = 340;
    await page.evaluate(
      (px) => document.documentElement.style.setProperty("--keyboard-inset", `${px}px`),
      keyboard,
    );
    for (const control of [
      dialog(page).getByLabel("Folder name"),
      dialog(page).getByLabel("Folder description"),
      dialog(page).getByRole("button", { name: "Create folder" }),
    ]) {
      await expect
        .poll(async () => {
          const box = (await control.boundingBox())!;
          return box.y > 0 && box.y + box.height < 812 - keyboard;
        })
        .toBe(true);
    }
    // Centred in what's left, once it has slid there.
    await expect
      .poll(async () => {
        const box = (await dialog(page).boundingBox())!;
        return Math.abs(box.y + box.height / 2 - (812 - keyboard) / 2);
      })
      .toBeLessThan(2);
  });
});
