import type { Page } from "@playwright/test";
import { expect, test, waitForHydration } from "./fixtures";

// On touch screens a long-press on the New idea button fans out New idea and
// New folder above it: slide onto one and lift to pick it, or lift anywhere
// else and tap one. Playwright can only tap, so the press and slide are
// touch pointer events sent to the button (what it listens to); taps are real.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const BUTTON = '[data-cy="new-idea-button"]';

/** Holds the button past the long-press, then optionally slides onto `toCy` and lifts. */
async function longPress(page: Page, { slideTo }: { slideTo?: string } = {}) {
  await page.locator(BUTTON).evaluate(async (el, slideTo) => {
    const box = el.getBoundingClientRect();
    const fire = (type: string, x: number, y: number) =>
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 51,
          pointerType: "touch",
          isPrimary: true,
          clientX: x,
          clientY: y,
        }),
      );
    let x = box.left + box.width / 2;
    let y = box.top + box.height / 2;
    fire("pointerdown", x, y);
    await new Promise((resolve) => setTimeout(resolve, 650));
    if (slideTo) {
      const target = document.querySelector(`[data-cy="${slideTo}"]`);
      const to = target!.getBoundingClientRect();
      x = to.left + to.width / 2;
      y = to.top + to.height / 2;
      fire("pointermove", x, y);
    }
    fire("pointerup", x, y);
    // The click a real release would send: the button must swallow it.
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  }, slideTo);
}

async function openHome(page: Page) {
  await page.goto("/home");
  await waitForHydration(page, BUTTON);
}

test("a tap starts an idea", async ({ page }) => {
  await openHome(page);
  await page.locator(BUTTON).tap();
  await expect(page).toHaveURL(/\/ideas\/new$/);
});

test("long-press, slide onto New folder and lift opens the folder dialog", async ({ page }) => {
  await openHome(page);
  await longPress(page, { slideTo: "fan-folder" });
  await expect(page.getByRole("dialog", { name: "New folder" })).toBeVisible();
  await expect(page).toHaveURL(/\/home$/);
});

test("long-press and lift keeps the fan open to tap", async ({ page }) => {
  await openHome(page);
  await longPress(page);
  const fan = page.getByRole("menu", { name: "Start something new" });
  await expect(fan).toBeVisible();
  await expect(page).toHaveURL(/\/home$/);
  await fan.getByRole("menuitem", { name: "New idea" }).tap();
  await expect(page).toHaveURL(/\/ideas\/new$/);
});

test("a tap outside closes the fan", async ({ page }) => {
  await openHome(page);
  await longPress(page);
  const fan = page.getByRole("menu", { name: "Start something new" });
  await expect(fan).toBeVisible();
  await page.mouse.click(200, 200);
  await expect(fan).toBeHidden();
});
