import type { Locator, Page } from "@playwright/test";
import { expect, test, waitForHydration } from "./fixtures";
import { pool, type seedLink } from "./support/db";
import { silentWav } from "./support/media";

// The owner's grid draws only the cards near the screen in full. A far one
// goes light (`data-light`): its frame at the same height, its opener, and
// its text for Find on Page. Nothing a person can do may tell them apart.

const COUNT = 60;

test.use({ viewport: { width: 390, height: 844 } });
// Each test loads 60 cards; every worker has its own user.
test.describe.configure({ mode: "parallel" });

const cards = (page: Page) => page.locator('[data-cy="link-card"]');
/** The nth card, from 1: "Link 1" is the newest, so the first. */
const nth = (page: Page, n: number) => cards(page).nth(n - 1);
const opener = (card: Locator) =>
  card.locator("> a, > [data-pearl-button], > [data-audio-open]");
const expectLight = (card: Locator) => expect(card).toHaveAttribute("data-light", "");
const expectFull = (card: Locator) => expect(card).not.toHaveAttribute("data-light", /.*/);

type Seed = { link: (link: Parameters<typeof seedLink>[1]) => Promise<string> };
type Extra = Partial<Parameters<typeof seedLink>[1]>;

/** "Link 1" (newest) to "Link 60", web pages unless `special` says otherwise. */
async function seedGrid(seed: Seed, special: Record<number, Extra> = {}) {
  const now = Date.now();
  return Promise.all(
    Array.from({ length: COUNT }, (_, index) => {
      const n = index + 1;
      return seed.link({
        url: `https://site-${n}.example/page`,
        title: `Link ${n}`,
        createdAt: new Date(now - n * 1000),
        ...special[n],
      });
    }),
  );
}

const scrollTo = (page: Page, where: "top" | "end") =>
  page.evaluate((to) => {
    const main = document.querySelector("main")!;
    main.scrollTop = to === "top" ? 0 : main.scrollHeight;
  }, where);

/** Opens Home and scrolls until every card is loaded: the first are far. */
async function openAtEnd(page: Page) {
  const saved = await page.request.patch("/api/user/layout", { data: { view: "grid" } });
  expect(saved.ok()).toBe(true);
  await page.goto("/home");
  await waitForHydration(page, '[data-cy="link-card"]');
  // The first visit may reload once to store the browser's time zone.
  await page.waitForLoadState("networkidle");
  await expect(async () => {
    await scrollTo(page, "end");
    expect(await cards(page).count()).toBe(COUNT);
  }).toPass();
  await scrollTo(page, "end");
  await expectLight(nth(page, 1));
}

/** Chromium focuses a clicked button, and focus inside keeps a card full. */
const dropFocus = (page: Page) =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

/** Where every card is, and how tall the page. */
const layout = (page: Page) =>
  page.evaluate(() => ({
    scrollHeight: document.querySelector("main")!.scrollHeight,
    cards: [...document.querySelectorAll<HTMLElement>('main li:has([data-cy="link-card"])')].map(
      (cell) => [cell.offsetLeft, cell.offsetTop, cell.offsetHeight],
    ),
  }));

/** Leaves the tab for 31s and comes back, which reloads the list. */
async function reloadList(page: Page) {
  const setVisibility = (state: string) =>
    page.evaluate((next) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => next });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await setVisibility("hidden");
  await page.clock.fastForward(31_000);
  const reloaded = page.waitForResponse((r) => r.url().includes("/api/links?"));
  await setVisibility("visible");
  expect((await reloaded).ok()).toBe(true);
}

/** Counts how often the first card goes light or full from now on. */
async function watchFirstCard(page: Page) {
  await page.evaluate(() => {
    const seen = window as unknown as { __flips: number };
    seen.__flips = 0;
    new MutationObserver((records) => {
      seen.__flips += records.length;
    }).observe(document.querySelector('[data-cy="link-card"]')!, {
      attributeFilter: ["data-light"],
    });
  });
  return () => page.evaluate(() => (window as unknown as { __flips: number }).__flips);
}

test.describe("Light grid cards", () => {
  test("only cards near the screen are full, and nothing moves", async ({ page, seed }) => {
    await seedGrid(seed);
    await openAtEnd(page);
    const first = nth(page, 1);
    await expect(first.locator("img, [role=checkbox], [data-card-menu]")).toHaveCount(0);
    await expectFull(nth(page, COUNT));
    const atEnd = await layout(page);
    expect(atEnd.cards).toHaveLength(COUNT);

    await scrollTo(page, "top");
    await expectFull(first);
    await expect(first.getByRole("checkbox")).toHaveCount(1);
    await expectLight(nth(page, COUNT));
    expect(await layout(page)).toEqual(atEnd);
  });

  test("nothing in a light card is positioned, clipped or animated", async ({
    page,
    seed,
    testUser,
  }) => {
    // iOS Safari pays for each such box on every scrolled frame: 850 light
    // cards with a few each scrolled at 17 fps, without any at 59.
    const folderId = await seed.folder({ name: "Design", slug: "design", emoji: "🎨" });
    await pool.query(`UPDATE "users" SET "showFolderTags" = true WHERE "id" = $1`, [testUser.id]);
    await seedGrid(seed, { 1: { folderId } });
    await openAtEnd(page);
    const costly = await nth(page, 1).evaluate((card) =>
      [card, ...card.querySelectorAll("*")]
        .map((el) => ({ el, style: getComputedStyle(el) }))
        .filter(
          ({ el, style }) =>
            style.display !== "none" &&
            (style.position !== "static" ||
              style.zIndex !== "auto" ||
              (el === card && style.overflow !== "visible") ||
              (style.transitionProperty !== "all" && style.transitionProperty !== "none")),
        )
        .map(({ el }) => el.outerHTML.slice(0, 80)),
    );
    expect(costly).toEqual([]);
    // Its folder still describes it, and its opener still has a size.
    await expect(opener(nth(page, 1))).toHaveAccessibleDescription(/In Design/);
    expect((await opener(nth(page, 1)).boundingBox())!.height).toBeGreaterThan(40);
  });

  test("a light card keeps its text and its link", async ({ page, seed, baseURL }) => {
    await seedGrid(seed, {
      2: { url: `${baseURL}/icon.png?n=2`, contentType: "IMAGE", width: 32, height: 32 },
    });
    await openAtEnd(page);
    await expect(nth(page, 1)).toContainText("Link 1");
    await expect(nth(page, 1)).toContainText("site-1.example");
    const link = page.getByRole("link", { name: "Link 1 (opens in new tab)", exact: true });
    await expect(link).toHaveAttribute("href", "https://site-1.example/page");
    // An image card shows no words, so there's nothing for Find to land on.
    await expectLight(nth(page, 2));
    expect(await nth(page, 2).textContent()).toBe("");
    await expect(page.getByRole("button", { name: "Link 2", exact: true })).toHaveCount(1);
  });

  test("focus stays on the opener while its card fills in", async ({ page, seed }) => {
    await seedGrid(seed);
    await openAtEnd(page);
    const link = (await opener(nth(page, 1)).elementHandle())!;
    // No scrolling: focus alone has to fill it in.
    await link.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
    await expectFull(nth(page, 1));
    expect(await link.evaluate((el) => el === document.activeElement)).toBe(true);
    await link.evaluate((el) => (el as HTMLElement).blur());
    await expectLight(nth(page, 1));
  });

  test("Tab moves on inside a card that's far away", async ({ page, seed, browserName }) => {
    await seedGrid(seed);
    await openAtEnd(page);
    const first = nth(page, 1);
    await opener(first).evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
    await expectFull(first);
    // Safari's Tab skips buttons unless Option is held.
    await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
    await expect(first.getByRole("checkbox")).toBeFocused();
    await expectFull(first);
  });

  test("audio plays on, and a paused one keeps its place", async ({ page, seed }) => {
    await page.context().route("https://sounds.example/**", (route) =>
      route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav(60) }),
    );
    await seedGrid(seed, {
      1: { url: "https://sounds.example/song.wav", contentType: "AUDIO", duration: 60 },
    });
    await openAtEnd(page);
    await scrollTo(page, "top");
    const song = nth(page, 1);
    // Not by role: on a card this narrow the seek control is hidden.
    const seek = song.locator('input[type="range"]');
    const position = async () => Number(await seek.inputValue());
    await song.getByRole("button", { name: "Play Link 1" }).click();
    await expect.poll(position).toBeGreaterThan(0);
    const before = await position();
    await dropFocus(page);

    await scrollTo(page, "end");
    await expectLight(song);
    await expect(opener(song)).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(500);
    await scrollTo(page, "top");
    await expect(song.getByRole("button", { name: "Pause Link 1" })).toBeVisible();
    await expect.poll(position).toBeGreaterThan(before);

    await song.getByRole("button", { name: "Pause Link 1" }).click();
    await expect(opener(song)).toHaveAttribute("aria-pressed", "false");
    const paused = await position();
    await dropFocus(page);
    expect(paused).toBeGreaterThan(0);
    await scrollTo(page, "end");
    await expectLight(song);
    await scrollTo(page, "top");
    await expect(seek).toHaveCount(1);
    expect(await position()).toBe(paused);
  });

  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`the viewer closes onto a far pearl (motion: ${reducedMotion})`, async ({
      page,
      seed,
      baseURL,
    }) => {
      await page.emulateMedia({ reducedMotion });
      const image = (n: number): Extra => ({
        url: `${baseURL}/icon.png?n=${n}`,
        contentType: "IMAGE",
        width: 32,
        height: 32,
      });
      await seedGrid(seed, { 1: image(1), [COUNT]: image(COUNT) });
      await openAtEnd(page);
      await scrollTo(page, "top");
      const far = nth(page, COUNT);
      await expectLight(far);

      await opener(nth(page, 1)).click();
      await expect(page.getByRole("dialog", { name: "Link 1", exact: true })).toBeVisible();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("dialog", { name: `Link ${COUNT}`, exact: true })).toBeVisible();
      // Before focus gets there: the viewer needs its face to morph back to.
      await expectFull(far);
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-media-viewer]")).toHaveCount(0);

      await expect(opener(far)).toBeFocused();
      await expectFull(far);
      await expect(far.locator('[data-face="image"]')).toBeVisible();
      await expect(far.locator("img")).toBeVisible();
    });
  }

  test("a selection covers light cards", async ({ page, seed }) => {
    await seedGrid(seed);
    await openAtEnd(page);
    await scrollTo(page, "top");
    const selected = page.locator('[data-cy="link-card"][data-selected]');
    const first = nth(page, 1);
    await first.hover();
    await first.getByRole("checkbox").click();
    await dropFocus(page);
    await scrollTo(page, "end");
    await expectLight(first);
    await expect(selected).toHaveCount(1);

    // A screen reader still reaches the light card: its opener toggles it.
    await expect(opener(first)).not.toHaveAttribute("aria-hidden", /.*/);
    await page.getByRole("checkbox", { name: "Select all" }).click();
    await expect(selected).toHaveCount(COUNT);
    await opener(first).dispatchEvent("click");
    await expect(selected).toHaveCount(COUNT - 1);
    expect(page.context().pages()).toHaveLength(1);

    await opener(first).dispatchEvent("click");
    await scrollTo(page, "top");
    await expect(first.getByRole("checkbox")).toHaveAttribute("aria-checked", "true");
  });

  test("a new width places every card again", async ({ page, seed }) => {
    // Titles that wrap differently at each width.
    await seedGrid(
      seed,
      Object.fromEntries(
        Array.from({ length: COUNT }, (_, i) => [
          i + 1,
          { title: `Link ${i + 1} ${"with a longer title ".repeat(i % 3)}`.trim() },
        ]),
      ),
    );
    await openAtEnd(page);
    await page.evaluate(() => {
      const main = document.querySelector("main")!;
      main.scrollTop = main.scrollHeight / 2;
    });
    await page.setViewportSize({ width: 844, height: 390 });
    await expect
      .poll(async () => new Set((await layout(page)).cards.map(([left]) => left)).size)
      .toBeGreaterThan(2);
    await expectLight(nth(page, 1));
    await expectLight(nth(page, COUNT));

    const { overlaps, misfits, scrollTop } = await page.evaluate(() => {
      const frames = [...document.querySelectorAll<HTMLElement>('[data-cy="link-card"]')];
      const boxes = frames.map((el) => el.getBoundingClientRect());
      let overlaps = 0;
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach((b) => {
          if (
            a.left < b.right - 1 && b.left < a.right - 1 &&
            a.top < b.bottom - 1 && b.top < a.bottom - 1
          ) overlaps++;
        }),
      );
      // Light cards of one title length are as tall as the full ones.
      const byLines = new Map<string, Set<number>>();
      frames.forEach((el, i) => {
        const lines = String(i % 3);
        byLines.set(lines, (byLines.get(lines) ?? new Set()).add(Math.round(boxes[i].height)));
      });
      return {
        overlaps,
        misfits: [...byLines.values()].filter((heights) => heights.size > 1).length,
        scrollTop: document.querySelector("main")!.scrollTop,
      };
    });
    expect(overlaps).toBe(0);
    expect(misfits).toBe(0);
    expect(scrollTop).toBeGreaterThan(0);
  });

  test("reloading the list leaves light cards alone", async ({ page, seed }) => {
    await seedGrid(seed);
    await page.clock.install();
    await openAtEnd(page);
    const scrollTop = () => page.evaluate(() => document.querySelector("main")!.scrollTop);
    const before = await scrollTop();
    const flips = await watchFirstCard(page);
    await reloadList(page);
    await page.waitForTimeout(700);
    expect(await flips()).toBe(0);
    expect(await scrollTop()).toBe(before);
  });

  test("a new title of the same height is measured, then light again", async ({ page, seed }) => {
    const ids = await seedGrid(seed);
    await page.clock.install();
    await openAtEnd(page);
    const flips = await watchFirstCard(page);
    await pool.query(`UPDATE "links" SET "title" = 'Link A' WHERE "id" = $1`, [ids[0]]);
    await reloadList(page);
    await expect(nth(page, 1)).toContainText("Link A");
    await expect.poll(flips).toBe(2);
    await expectLight(nth(page, 1));
  });

  test("an open menu and its Edit dialog survive scrolling away", async ({ page, seed }) => {
    await seedGrid(seed);
    await openAtEnd(page);
    await scrollTo(page, "top");
    await nth(page, 1).hover();
    await nth(page, 1).getByRole("button", { name: "Open link menu" }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    const title = page.getByRole("dialog").getByRole("textbox", { name: /title/i });
    await title.fill("Half-typed");
    // Focus in the dialog counts as focus in the card: without it, the open
    // menu alone has to keep the card full.
    await dropFocus(page);
    await scrollTo(page, "end");
    // Long enough for a card without a reason to go light.
    await expectLight(nth(page, 5));
    await page.waitForTimeout(500);
    await expectFull(nth(page, 1));
    await expect(title).toHaveValue("Half-typed");
  });

  test("a keyboard delete moves focus on to a light card", async ({ page, seed }) => {
    await seedGrid(seed);
    await openAtEnd(page);
    await scrollTo(page, "top");
    await expectLight(nth(page, COUNT));
    // The last full card: the one after it is light.
    const last = await page.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>('[data-cy="link-card"]')];
      return all.findLastIndex((el) => el.dataset.light === undefined) + 1;
    });
    const doomed = nth(page, last);
    await doomed
      .getByRole("button", { name: "Open link menu" })
      .evaluate((el) => el.focus({ preventScroll: true }));
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Delete" }).focus();
    await page.keyboard.press("Enter");
    await expect(cards(page)).toHaveCount(COUNT - 1);
    await expect(
      page.getByRole("link", { name: `Link ${last + 1} (opens in new tab)`, exact: true }),
    ).toBeFocused();
    await expectFull(nth(page, last));
  });

  test("an image of unknown size keeps its height when drawn again", async ({
    page,
    seed,
    baseURL,
  }) => {
    await seedGrid(seed, { 1: { url: `${baseURL}/icon.png?n=1`, contentType: "IMAGE" } });
    await openAtEnd(page);
    await page.evaluate(() => {
      const card = document.querySelector('[data-cy="link-card"]')!;
      const heights = new Set<number>();
      (window as unknown as { __heights: Set<number> }).__heights = heights;
      const sample = () => {
        heights.add(Math.round(card.getBoundingClientRect().height));
        requestAnimationFrame(sample);
      };
      sample();
    });
    await scrollTo(page, "top");
    await expectFull(nth(page, 1));
    await expect
      .poll(() =>
        nth(page, 1)
          .locator("img")
          .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
      )
      .toBe(true);
    await page.waitForTimeout(200);
    const { heights, width } = await page.evaluate(() => ({
      heights: [...(window as unknown as { __heights: Set<number> }).__heights],
      width: document.querySelector('[data-cy="link-card"]')!.getBoundingClientRect().width,
    }));
    // The app's icon is square.
    expect(heights).toEqual([Math.round(width)]);
  });

  test("a folder badge doesn't arrive again when its card is drawn again", async ({
    page,
    seed,
    testUser,
  }) => {
    const folder = await seed.folder({ name: "Design", slug: "design", emoji: "🎨" });
    await pool.query(`UPDATE "users" SET "showFolderTags" = true WHERE "id" = $1`, [testUser.id]);
    const ids = await seedGrid(seed);
    await page.clock.install();
    await openAtEnd(page);
    await scrollTo(page, "top");
    await expectFull(nth(page, 1));
    await pool.query(`UPDATE "links" SET "folderId" = $2 WHERE "id" = $1`, [ids[0], folder]);
    await reloadList(page);
    const badge = nth(page, 1).locator('[data-cy="folder-badge"]');
    const classes = () => badge.evaluate((el) => el.outerHTML);
    await expect(badge).toHaveCount(1);
    expect(await classes()).toContain("animate-");
    await scrollTo(page, "end");
    await expectLight(nth(page, 1));
    await scrollTo(page, "top");
    await expect(badge).toHaveCount(1);
    expect(await classes()).not.toContain("animate-");
  });
});
