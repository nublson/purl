import type { Page } from "@playwright/test";
import { expect, test, waitForHydration } from "./fixtures";

// The bottom bar on Home and folder pages: scrolling down shrinks it to a
// centred "Search" pill, scrolling up (or focusing it) brings it back, and
// it never shrinks while it's in use. Phones and tablets only: a touch
// screen (a desktop's bar stays full).

const bar = (page: Page) => page.locator('form[role="search"]');
const field = (page: Page) =>
  page.getByRole("searchbox", { name: "Search your links or paste a link to save" });
const folderButton = (page: Page) => page.locator('[data-cy="new-folder-button"]');
const rows = (page: Page) => page.locator('[data-cy="link-item"]');

async function seedLinks(
  seed: { link: (l: { url: string; title: string; createdAt?: Date }) => Promise<string> },
  count: number,
) {
  const now = Date.now();
  for (let i = 0; i < count; i++) {
    await seed.link({
      url: `https://pearl-${i}.example`,
      title: `Pearl ${i}`,
      // Distinct times, so rows never swap places between reloads.
      createdAt: new Date(now - i * 60_000),
    });
  }
}

async function openHome(page: Page) {
  await page.goto("/home");
  await waitForHydration(page, 'form[role="search"] input');
  await page.waitForLoadState("networkidle");
}

/** Scrolls the list (it scrolls inside `<main>`) in ~100px steps, a frame apart. */
async function scrollList(page: Page, dy: number) {
  const direction = Math.sign(dy);
  for (let left = Math.abs(dy); left > 0; left -= 100) {
    await page
      .locator("main")
      .evaluate((el, y) => el.scrollBy(0, y), direction * Math.min(100, left));
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  }
}

async function goCompact(page: Page) {
  await scrollList(page, 400);
  await expect(bar(page)).toHaveAttribute("data-compact", "");
}

// A touch screen at a tablet's width: where the bar shrinks.
test.use({ colorScheme: "dark", hasTouch: true });

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
});

test.describe("Bottom bar compact state", () => {
  test("scrolling down shrinks the bar to the Search pill; scrolling up brings it back", async ({ page, seed }, testInfo) => {
    await seedLinks(seed, 40);
    await openHome(page);
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);

    await goCompact(page);
    await expect(field(page)).toHaveAttribute("placeholder", "Search");
    await expect(folderButton(page)).toHaveAttribute("data-compact", "");
    // 36px tall and centred, once the transition has settled.
    const viewport = page.viewportSize()!;
    await expect
      .poll(async () => {
        const box = (await bar(page).boundingBox())!;
        return {
          height: Math.round(box.height),
          centred: Math.abs(box.x + box.width / 2 - viewport.width / 2) <= 1,
        };
      })
      .toEqual({ height: 36, centred: true });
    await page.screenshot({ path: testInfo.outputPath("bottom-bar-compact.png") });

    await scrollList(page, -50);
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);
    await expect(field(page)).toHaveAttribute("placeholder", "Search or paste a link");
    await expect(folderButton(page)).not.toHaveAttribute("data-compact", /.*/);
  });

  test("a short scroll moves it part way, either way, then it settles on the nearer end", async ({ page, seed }) => {
    await seedLinks(seed, 40);
    await openHome(page);
    const progress = () =>
      bar(page).evaluate((el) => Number(getComputedStyle(el).getPropertyValue("--bar-p")));

    // 64px from the top before it starts, then 64px takes it all the way:
    // 16px past the top zone is a quarter, drawn in the same frame.
    const quarter = await page.locator("main").evaluate(async (main) => {
      main.scrollBy(0, 80);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return Number(
        getComputedStyle(document.querySelector('form[role="search"]')!).getPropertyValue("--bar-p"),
      );
    });
    expect(quarter).toBeCloseTo(0.25, 2);
    await expect(bar(page)).toHaveAttribute("data-shrinking", "");
    // Left there, it goes back to full.
    await expect.poll(progress).toBe(0);
    await expect(bar(page)).not.toHaveAttribute("data-shrinking", /.*/);
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);

    // Three quarters of the way: it finishes collapsing.
    await page.locator("main").evaluate((main) => main.scrollBy(0, 48));
    await expect(bar(page)).toHaveAttribute("data-compact", "");
    await expect.poll(progress).toBe(1);

    // Scrolling back up expands it in step too: 16px is a quarter of the way
    // back, drawn in the same frame.
    const back = await page.locator("main").evaluate(async (main) => {
      main.scrollBy(0, -16);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return Number(
        getComputedStyle(document.querySelector('form[role="search"]')!).getPropertyValue("--bar-p"),
      );
    });
    expect(back).toBeCloseTo(0.75, 2);
    // Left there, it goes back to the pill.
    await expect.poll(progress).toBe(1);
    await expect(bar(page)).toHaveAttribute("data-compact", "");
  });

  test("the bar floats without a band", async ({ page, seed }) => {
    await seedLinks(seed, 3);
    await openHome(page);
    await expect(bar(page)).toBeVisible();
    await expect(page.locator("div[aria-hidden].fixed.inset-x-0.bottom-0")).toHaveCount(0);
  });

  test("tapping the pill focuses the field and expands it", async ({ page, seed }) => {
    await seedLinks(seed, 40);
    await openHome(page);
    await goCompact(page);

    await bar(page).click();
    await expect(field(page)).toBeFocused();
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);
  });

  test("tapping the pill's magnifier also focuses the field", async ({ page, seed }) => {
    await seedLinks(seed, 40);
    await openHome(page);
    await goCompact(page);
    // Wait for the pill to settle, so the click lands where it's drawn.
    await expect.poll(async () => Math.round((await bar(page).boundingBox())!.height)).toBe(36);

    // The magnifier sits 12–28px in from the pill's start.
    await bar(page).click({ position: { x: 20, y: 18 } });
    await expect(field(page)).toBeFocused();
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);
  });

  test("focusing New folder from the keyboard while compact expands the bar", async ({ page, seed }) => {
    await seedLinks(seed, 40);
    await openHome(page);
    // Only with Ideas on.
    await goCompact(page);

    // Still in the Tab order while compact (no inert), so focus can reach it.
    await expect(folderButton(page)).not.toHaveAttribute("inert", /.*/);
    await folderButton(page).focus();
    await expect(folderButton(page)).toBeFocused();
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);
    await expect(folderButton(page)).not.toHaveAttribute("data-compact", /.*/);
  });

  test("/ expands at once", async ({ page, seed }) => {
    await seedLinks(seed, 40);
    await openHome(page);
    await goCompact(page);

    // Records data-instant appearing on the way (it's gone two frames later).
    await bar(page).evaluate((form) => {
      const w = window as unknown as { __sawInstant: boolean };
      w.__sawInstant = false;
      new MutationObserver(() => {
        if (form.hasAttribute("data-instant")) w.__sawInstant = true;
      }).observe(form, { attributes: true, attributeFilter: ["data-instant"] });
    });
    await page.keyboard.press("/");
    await expect(field(page)).toBeFocused();
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);
    expect(
      await page.evaluate(() => (window as unknown as { __sawInstant: boolean }).__sawInstant),
    ).toBe(true);
  });

  test("focusing the full bar from the keyboard changes nothing", async ({ page, seed }) => {
    await seedLinks(seed, 3);
    await openHome(page);

    await bar(page).evaluate((form) => {
      const w = window as unknown as { __sawInstant: boolean };
      w.__sawInstant = false;
      new MutationObserver(() => {
        if (form.hasAttribute("data-instant")) w.__sawInstant = true;
      }).observe(form, { attributes: true, attributeFilter: ["data-instant"] });
    });
    await page.keyboard.press("/");
    await expect(field(page)).toBeFocused();
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    expect(
      await page.evaluate(() => (window as unknown as { __sawInstant: boolean }).__sawInstant),
    ).toBe(false);
  });

  test("text in the field keeps it full; clearing the field doesn't shrink the bar until the next scroll down", async ({ page, seed }) => {
    await seedLinks(seed, 40);
    await openHome(page);

    await field(page).fill("a");
    await field(page).blur();
    await scrollList(page, 400);
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);

    await field(page).fill("");
    await field(page).blur();
    // The whole list's first page is back, so the list scrolls again.
    await expect(rows(page)).toHaveCount(30);
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);

    await scrollList(page, 200);
    await expect(bar(page)).toHaveAttribute("data-compact", "");
  });

  test("selecting brings the bar back", async ({ page, seed }) => {
    await seedLinks(seed, 40);
    await openHome(page);
    await goCompact(page);

    // A row on screen, so selecting it doesn't scroll the list. On touch its
    // checkbox shows after a long-press; the click stands in for that.
    const row = rows(page).nth(10);
    await expect(row).toBeInViewport();
    await row.getByRole("checkbox").evaluate((el) => (el as HTMLElement).click());
    await expect(page.getByRole("toolbar", { name: "Selected links" })).toBeVisible();
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);
  });

  test("the end of a page keeps the pill while more links load; the end of the list expands it", async ({ page, seed }) => {
    await seedLinks(seed, 40);
    // Hold the second page until the test lets it go.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === "/api/links" && url.searchParams.has("cursor"),
      async (route) => {
        await held;
        await route.continue();
      },
    );
    await openHome(page);
    await expect(rows(page)).toHaveCount(30);
    const fromEnd = () =>
      page
        .locator("main")
        .evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop));
    /** The least collapsed the bar gets over the next `ms` (1 is the pill). */
    const leastProgress = (ms: number) =>
      bar(page).evaluate(async (el, ms) => {
        let least = 1;
        const start = performance.now();
        while (performance.now() - start < ms) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          least = Math.min(least, Number(getComputedStyle(el).getPropertyValue("--bar-p")));
        }
        return least;
      }, ms);

    // Down to the end of the first page, with the second on its way.
    await goCompact(page);
    await scrollList(page, 4000);
    await expect(page.getByText("Loading more links")).toBeAttached();
    expect(await fromEnd()).toBeLessThanOrEqual(1);
    expect(await leastProgress(500)).toBe(1);
    await expect(bar(page)).toHaveAttribute("data-compact", "");

    // The page lands and the scroll carries on: still the pill.
    release();
    await expect(rows(page)).toHaveCount(40);
    await scrollList(page, 100);
    expect(await fromEnd()).toBeGreaterThan(8);
    expect(await leastProgress(500)).toBe(1);

    // The end of the whole list brings it back.
    await scrollList(page, 4000);
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);
    await expect(bar(page)).not.toHaveAttribute("data-shrinking", /.*/);
  });

  test("a last page with nothing new expands the bar where it stands", async ({ page, seed }) => {
    await seedLinks(seed, 40);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === "/api/links" && url.searchParams.has("cursor"),
      async (route) => {
        await held;
        const response = await route.fetch();
        await route.fulfill({
          response,
          json: { ...(await response.json()), groups: [], nextCursor: null },
        });
      },
    );
    await openHome(page);
    await goCompact(page);
    await scrollList(page, 4000);
    await expect(bar(page)).toHaveAttribute("data-compact", "");

    // No new rows, so no scroll follows: the end simply became the real one.
    release();
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);
    await expect(rows(page)).toHaveCount(30);
  });

  test("a short list never shrinks", async ({ page, seed }) => {
    await seedLinks(seed, 2);
    await openHome(page);
    await scrollList(page, 400);
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);
  });

  test("reduced motion never shrinks", async ({ page, seed }) => {
    await seedLinks(seed, 40);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openHome(page);
    await scrollList(page, 400);
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);
  });
});

test.describe("Bottom bar with the New folder button", () => {
  /** A finger down on (or lifted from) the button, where it's drawn. */
  async function finger(page: Page, type: "pointerdown" | "pointerup") {
    const box = (await folderButton(page).boundingBox())!;
    await folderButton(page).dispatchEvent(type, {
      pointerType: "touch",
      bubbles: true,
      clientX: box.x + box.width / 2,
      clientY: box.y + box.height / 2,
    });
  }

  test.beforeEach(async ({ page, seed }) => {
    await seedLinks(seed, 40);
    await openHome(page);
  });

  test("holding the button while the list glides keeps it in place", async ({ page }) => {
    await finger(page, "pointerdown");
    await scrollList(page, 400);
    await expect(bar(page)).not.toHaveAttribute("data-compact", /.*/);
    await expect(folderButton(page)).toHaveCSS("opacity", "1");
    await finger(page, "pointerup");
  });

  test("the bar still shrinks after New folder is opened by touch and closed", async ({ page }) => {
    await folderButton(page).tap();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await goCompact(page);
  });

  test("the button stays beside the field's start edge as the bar collapses", async ({ page }) => {
    /** Px between the button's end and the field's start, drawn in this frame. */
    const gapAfter = (scroll: number) =>
      page.evaluate(async (y) => {
        document.querySelector("main")!.scrollBy(0, y);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const field = document.querySelector('form[role="search"]')!.getBoundingClientRect();
        const button = document
          .querySelector('[data-cy="new-folder-button"]')!
          .getBoundingClientRect();
        return {
          gap: field.left - button.right,
          left: field.left,
          // How far the button's middle sits from the field's.
          offCentre: button.top + button.height / 2 - (field.top + field.height / 2),
        };
      }, scroll);

    const full = await gapAfter(0);
    expect(full.gap).toBeCloseTo(8, 0);
    expect(Math.abs(full.offCentre)).toBeLessThan(0.5);
    // A quarter of the way, then (before it settles) three quarters.
    const quarter = await gapAfter(80);
    expect(quarter.left).toBeGreaterThan(full.left + 20);
    expect(quarter.gap).toBeCloseTo(8, 0);
    expect(Math.abs(quarter.offCentre)).toBeLessThan(0.5);
    const most = await gapAfter(32);
    expect(most.left).toBeGreaterThan(quarter.left + 20);
    expect(most.gap).toBeCloseTo(8, 0);
    expect(Math.abs(most.offCentre)).toBeLessThan(0.5);
  });

  test("the button takes taps until it has faded, then none", async ({ page }) => {
    // Every frame of the fade: what a tap on the button's spot would hit.
    const frames = await page.evaluate(async () => {
      const button = document.querySelector<HTMLElement>('[data-cy="new-folder-button"]')!;
      const box = button.getBoundingClientRect();
      const seen: { opacity: number; hit: boolean }[] = [];
      document.querySelector("main")!.scrollBy(0, 400);
      const start = performance.now();
      while (performance.now() - start < 600) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        seen.push({
          opacity: Number(getComputedStyle(button).opacity),
          hit: button.contains(at),
        });
      }
      return seen;
    });
    expect(frames.filter((f) => f.opacity > 0.2 && !f.hit)).toEqual([]);
    expect(frames.at(-1)).toEqual({ opacity: 0, hit: false });
  });

  test("expanding never squeezes the text below the pill's", async ({ page }) => {
    await goCompact(page);
    await expect.poll(async () => Math.round((await bar(page).boundingBox())!.width)).toBe(104);
    const { before, frames } = await page.evaluate(async () => {
      const form = document.querySelector('form[role="search"]')!;
      const input = form.querySelector("input")!;
      const before = input.getBoundingClientRect().width;
      const frames: { width: number; overflow: string }[] = [];
      // Most of the way back, tracked; then it waits (120ms) and settles (280ms).
      document.querySelector("main")!.scrollBy(0, -50);
      const start = performance.now();
      while (performance.now() - start < 800) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (form.hasAttribute("data-compact")) continue;
        frames.push({
          width: input.getBoundingClientRect().width,
          overflow: getComputedStyle(input).textOverflow,
        });
      }
      return { before, frames };
    });
    expect(Math.min(...frames.map((f) => f.width))).toBeGreaterThanOrEqual(before - 1);
    // A plain cut on the way, an ellipsis at rest.
    expect(frames[0].overflow).toBe("clip");
    expect(frames.at(-1)!.overflow).toBe("ellipsis");
  });
});

test.describe("Bottom bar on a desktop", () => {
  test.use({ hasTouch: false });

  test("a mouse and keyboard screen never shrinks the bar", async ({ page, seed }) => {
    await seedLinks(seed, 40);
    await openHome(page);
    await scrollList(page, 600);
    await expect(bar(page)).not.toHaveAttribute("data-compact", "");
  });
});
