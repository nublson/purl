import type { Page } from "@playwright/test";
import { expect, test, waitForHydration } from "./fixtures";

// On touch, a link row swipes right to the first folders and left to Delete
// (a long swipe deletes on release). Playwright can only tap, so a swipe is
// touch pointer events sent to the row; the taps are real.

test.use({
  colorScheme: "dark",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});

const item = (page: Page, title: string) =>
  page.getByRole("listitem").filter({ hasText: title });
const row = (page: Page, title: string) =>
  item(page, title).locator('[data-cy="link-item"]');

/** Drags a row by `dx` (right is positive), then lifts, with the click a release would send. */
async function swipe(
  page: Page,
  title: string,
  dx: number,
  { dy = 0, pointerType = "touch", back = 0, onMenu = false, quick = false } = {},
) {
  await row(page, title).evaluate(
    async (el, { dx, dy, pointerType, back, onMenu, quick }) => {
      const box = (
        onMenu ? el.querySelector('[aria-label="Open link menu"]')! : el
      ).getBoundingClientRect();
      const x0 = box.left + box.width * (onMenu ? 0.5 : dx > 0 ? 0.2 : 0.8);
      const y0 = box.top + box.height / 2;
      // What a finger would land on.
      const target = document.elementFromPoint(x0, y0)!;
      const fire = (type: string, x: number, y: number) =>
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId: 41,
            pointerType,
            isPrimary: true,
            button: type === "pointermove" ? -1 : 0,
            clientX: x,
            clientY: y,
          }),
        );
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      fire("pointerdown", x0, y0);
      for (let step = 1; step <= 10; step++) {
        await wait(20);
        fire("pointermove", x0 + (dx * step) / 10, y0 + (dy * step) / 10);
      }
      if (quick) {
        // Back and lifted within one frame, and no click after it.
        fire("pointermove", x0 + dx + back, y0 + dy);
        fire("pointerup", x0 + dx + back, y0 + dy);
        return;
      }
      if (back) {
        await wait(20);
        fire("pointermove", x0 + dx + back, y0 + dy);
      }
      // Held still, so the release has no speed.
      await wait(150);
      fire("pointermove", x0 + dx + back, y0 + dy);
      await wait(50);
      fire("pointerup", x0 + dx + back, y0 + dy);
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    },
    { dx, dy, pointerType, back, onMenu, quick },
  );
}

/** How far the row is from its place. */
const offset = (page: Page, title: string) =>
  item(page, title).evaluate((el) =>
    Math.round(
      el.querySelector('[data-cy="link-item"]')!.getBoundingClientRect().left -
        el.getBoundingClientRect().left,
    ),
  );

async function openHome(page: Page, { idle = true } = {}) {
  await page.goto("/home");
  await waitForHydration(page, '[data-cy="link-item"]');
  // The swipe's code loads after hydration.
  if (idle) await page.waitForLoadState("networkidle");
}

test.describe("Link swipe (touch)", () => {
  test("right shows the first folders: a tap files the link, another takes it out", async ({
    page,
    context,
    seed,
  }, testInfo) => {
    for (const name of ["One", "Two", "Three", "Four", "Five"]) {
      await seed.folder({ name, slug: name.toLowerCase() });
    }
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await openHome(page);

    await swipe(page, "Alpha", 220);
    const alpha = item(page, "Alpha");
    const buttons = alpha.getByRole("button", { name: /^Move to|^Remove from|^All folders/ });
    await expect(buttons).toHaveCount(5);
    await expect.poll(() => offset(page, "Alpha")).toBe(232);
    await page.screenshot({ path: testInfo.outputPath("folders.png") });
    // The release didn't open the link.
    expect(context.pages()).toHaveLength(1);

    const first = (await buttons.first().getAttribute("aria-label"))!.replace("Move to ", "");
    await buttons.first().tap();
    await expect(page.getByText(new RegExp(`Moved to .*${first}`))).toBeVisible();
    await expect.poll(() => offset(page, "Alpha")).toBe(0);
    await expect(buttons).toHaveCount(0);

    await expect(async () => {
      await swipe(page, "Alpha", 220);
      await expect(alpha.getByRole("button", { name: `Remove from ${first}` })).toBeVisible({
        timeout: 1000,
      });
    }).toPass();
    await alpha.getByRole("button", { name: `Remove from ${first}` }).tap();
    await expect(page.getByText(/^Removed from/)).toBeVisible();
  });

  test("⋯ lists every folder", async ({ page, seed }) => {
    for (const name of ["One", "Two", "Three", "Four", "Five"]) {
      await seed.folder({ name, slug: name.toLowerCase() });
    }
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await openHome(page);
    await swipe(page, "Alpha", 220);
    await item(page, "Alpha").getByRole("button", { name: "All folders" }).tap();
    await expect(page.getByRole("menuitem")).toHaveCount(5);
    await page.getByRole("menuitem", { name: "Five" }).tap();
    await expect(page.getByText(/Moved to .*Five/)).toBeVisible();
    await expect.poll(() => offset(page, "Alpha")).toBe(0);
  });

  test("a short swipe left rests on Delete; a tap on the row shuts it", async ({
    page,
    context,
    seed,
  }, testInfo) => {
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await seed.link({ url: "https://beta.example", title: "Beta" });
    await openHome(page);

    await swipe(page, "Alpha", -100);
    await expect.poll(() => offset(page, "Alpha")).toBe(-80);
    await page.screenshot({ path: testInfo.outputPath("delete.png") });
    await row(page, "Alpha").tap({ position: { x: 150, y: 28 } });
    await expect.poll(() => offset(page, "Alpha")).toBe(0);
    expect(context.pages()).toHaveLength(1);

    // One open at a time.
    await swipe(page, "Alpha", -100);
    await expect.poll(() => offset(page, "Alpha")).toBe(-80);
    await swipe(page, "Beta", -100);
    await expect.poll(() => offset(page, "Beta")).toBe(-80);
    await expect.poll(() => offset(page, "Alpha")).toBe(0);

    // On its uncovered end: the row covers the rest.
    await item(page, "Beta")
      .getByRole("button", { name: "Delete Beta" })
      .tap({ position: { x: 320, y: 28 } });
    await expect(page.getByText("Link deleted")).toBeVisible();
    await expect(row(page, "Beta")).toHaveCount(0);
  });

  test("a long swipe left deletes on release, and Undo brings the row back in place", async ({
    page,
    seed,
  }) => {
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await seed.link({ url: "https://beta.example", title: "Beta" });
    await openHome(page);

    // Dragged back first: nothing happens.
    await swipe(page, "Alpha", -280, { back: 260 });
    await expect.poll(() => offset(page, "Alpha")).toBe(0);
    await expect(page.getByText("Link deleted")).toHaveCount(0);

    await swipe(page, "Alpha", -280);
    await expect(page.getByText("Link deleted")).toBeVisible();
    await expect(row(page, "Alpha")).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).tap();
    await expect(row(page, "Alpha")).toBeVisible();
    await expect.poll(() => offset(page, "Alpha")).toBe(0);
  });

  test("a swipe can start on the row's ⋯ without opening its menu", async ({ page, seed }) => {
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await openHome(page);
    const menuButton = item(page, "Alpha").getByRole("button", { name: "Open link menu" });
    await expect(menuButton).toBeVisible();
    await swipe(page, "Alpha", -100, { onMenu: true });
    await expect.poll(() => offset(page, "Alpha")).toBe(-80);
    await expect(page.getByRole("menu")).toHaveCount(0);
    await row(page, "Alpha").tap({ position: { x: 150, y: 28 } });
    await expect.poll(() => offset(page, "Alpha")).toBe(0);
    await menuButton.tap();
    await expect(page.getByRole("menu")).toBeVisible();
  });

  test("pulling back in the last frame doesn't delete, and the link still opens by keyboard", async ({
    page,
    seed,
  }) => {
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await openHome(page);
    await swipe(page, "Alpha", -280, { back: 270, quick: true });
    await expect.poll(() => offset(page, "Alpha")).toBe(0);
    await page.waitForTimeout(400);
    await expect(page.getByText("Link deleted")).toHaveCount(0);

    // The swipe sent no click: the next activation is the user's own.
    await page.evaluate(() =>
      window.addEventListener("click", (event) => {
        event.preventDefault();
        document.body.dataset.activated = "";
      }),
    );
    await row(page, "Alpha").getByRole("link").first().focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("body")).toHaveAttribute("data-activated");
  });

  test("rows can be pinch-zoomed", async ({ page, seed }) => {
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await openHome(page);
    const touchAction = () =>
      row(page, "Alpha").evaluate((el) => getComputedStyle(el.parentElement!).touchAction);
    expect(await touchAction()).toBe("pan-y pinch-zoom");
    await row(page, "Alpha").getByRole("checkbox").dispatchEvent("click");
    await expect(row(page, "Alpha")).toHaveAttribute("data-selected");
    expect(await touchAction()).toBe("auto");
  });

  test("no folders, a mouse, a vertical drag and selecting don't swipe", async ({ page, seed }) => {
    await seed.link({ url: "https://alpha.example", title: "Alpha" });
    await openHome(page);

    await swipe(page, "Alpha", 220);
    await expect.poll(() => offset(page, "Alpha")).toBe(0);
    await swipe(page, "Alpha", -30, { dy: 150 });
    expect(await offset(page, "Alpha")).toBe(0);

    await page.evaluate(() =>
      document.addEventListener("click", (e) => e.preventDefault(), true),
    );
    await swipe(page, "Alpha", -100, { pointerType: "mouse" });
    expect(await offset(page, "Alpha")).toBe(0);

    await row(page, "Alpha").getByRole("checkbox").dispatchEvent("click");
    await expect(row(page, "Alpha")).toHaveAttribute("data-selected");
    await swipe(page, "Alpha", -100);
    expect(await offset(page, "Alpha")).toBe(0);
  });

  test("a finger scrolls the list without moving a row", async ({ page, seed, browserName }) => {
    test.skip(browserName !== "chromium", "Real touches need CDP.");
    for (let i = 0; i < 25; i++) {
      await seed.link({ url: `https://site${i}.example`, title: `Site ${i}!` });
    }
    await openHome(page, { idle: false });
    const cdp = await page.context().newCDPSession(page);
    const send = (type: string, points: { x: number; y: number }[]) =>
      cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points });
    await send("touchStart", [{ x: 200, y: 600 }]);
    for (let i = 1; i <= 15; i++) {
      await send("touchMove", [{ x: 200 - i * 2, y: 600 - i * 20 }]);
      await page.waitForTimeout(16);
    }
    await send("touchEnd", []);
    await expect
      .poll(() => page.locator("main").evaluate((el) => el.scrollTop))
      .toBeGreaterThan(100);
    await expect(page.locator("[data-swiping]")).toHaveCount(0);
  });
});
