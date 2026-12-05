import type { CDPSession, Page } from "@playwright/test";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, waitForHydration } from "./fixtures";
import { WORST_IDEAS, WORST_LINKS } from "./support/worst-case";

/**
 * A layout-shift audit, not a regression gate: loads each page on Slow 4G
 * with the cache disabled (4× CPU throttling at phone width), at 390px and
 * 1440px, signed in with seeded data, and runs the main flows. Every
 * layout shift is written with its time, score and the elements that moved
 * to `E2E_LAYOUT_SHIFT_DIR/<label>/report.md`, with a video per page.
 * Chromium only (it throttles through CDP). Run on demand:
 * `E2E_LAYOUT_SHIFT=1 pnpm test:e2e layout-shift --project chromium`.
 */
test.skip(
  ({ browserName }) => !process.env.E2E_LAYOUT_SHIFT || browserName !== "chromium",
  "Layout-shift audit; set E2E_LAYOUT_SHIFT=1 (Chromium) to run.",
);

test.use({ video: { mode: "on", size: { width: 720, height: 800 } } });

const OUT = resolve(
  process.env.E2E_LAYOUT_SHIFT_DIR ?? "test-results/layout-shift",
  process.env.E2E_LAYOUT_SHIFT_LABEL ?? "run",
);
const SLOW_4G = {
  offline: false,
  latency: 562.5,
  downloadThroughput: (1.6 * 1024 * 1024 * 0.9) / 8,
  uploadThroughput: (750 * 1024 * 0.9) / 8,
};
const WIDTHS = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
};

type Shift = {
  t: number;
  value: number;
  input: boolean;
  sources: { node: string; from: string; to: string }[];
};

// Runs before the page's scripts: collects every layout-shift entry, with
// the moved elements named by a short selector path (never their text).
function observeShifts() {
  const w = window as unknown as { __shifts: unknown[] };
  w.__shifts = [];
  const name = (node: Node | null) => {
    let el = node && (node.nodeType === 1 ? (node as Element) : node.parentElement);
    const parts: string[] = [];
    for (let i = 0; el && i < 3; i++, el = el.parentElement) {
      let s = el.tagName.toLowerCase();
      const cy = el.getAttribute("data-cy");
      if (cy) s += `[data-cy=${cy}]`;
      const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 4) : [];
      if (cls.length && cls[0]) s += "." + cls.join(".");
      parts.unshift(s);
    }
    return parts.join(" > ") || "(removed)";
  };
  const r = (b: DOMRectReadOnly) =>
    `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}×${Math.round(b.height)}`;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as unknown as {
      startTime: number;
      value: number;
      hadRecentInput: boolean;
      sources: { node: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[];
    }[]) {
      w.__shifts.push({
        t: Math.round(e.startTime),
        value: Number(e.value.toFixed(4)),
        input: e.hadRecentInput,
        sources: e.sources.map((s) => ({
          node: name(s.node),
          from: r(s.previousRect),
          to: r(s.currentRect),
        })),
      });
    }
  }).observe({ type: "layout-shift", buffered: true });
}

const report: string[] = [];

async function throttle(page: Page, mobile: boolean): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", SLOW_4G);
  if (mobile) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  return cdp;
}

async function record(page: Page, name: string) {
  const shifts = (await page.evaluate(
    () => (window as unknown as { __shifts: unknown[] }).__shifts,
  )) as Shift[];
  const total = shifts.filter((s) => !s.input).reduce((a, s) => a + s.value, 0);
  report.push(`\n## ${name}  (CLS without input: ${total.toFixed(4)})\n`);
  for (const s of shifts) {
    report.push(`- ${s.t}ms  ${s.value}${s.input ? "  (after input)" : ""}`);
    for (const src of s.sources) report.push(`  - ${src.node}: ${src.from} → ${src.to}`);
  }
  if (!shifts.length) report.push("- none");
}

test.describe("layout shift", () => {
  let username = "";
  let ideaId = "";

  test.beforeEach(async ({ page, seed, testUser }) => {
    void page;
    test.setTimeout(300_000);
    username = testUser.username;
    const folderId = await seed.folder({
      name: "Reading",
      slug: "reading",
      emoji: "📚",
      description: "Articles to come back to.",
      isPublic: true,
    });
    const now = Date.now();
    for (const [i, link] of [...WORST_LINKS].reverse().entries()) {
      await seed.link({
        ...link,
        folderId: i % 2 ? folderId : undefined,
        createdAt: new Date(now - (WORST_LINKS.length - i) * 86_400_000 * (i % 3)),
      });
    }
    for (const idea of WORST_IDEAS) ideaId = await seed.idea(idea);
  });

  test.afterAll(() => {
    // Appended: a failed test restarts the worker, which would otherwise
    // overwrite what the earlier ones found.
    mkdirSync(OUT, { recursive: true });
    const file = resolve(OUT, "report.md");
    if (!existsSync(file)) writeFileSync(file, "# Layout shifts\n");
    appendFileSync(file, `${report.join("\n")}\n`);
    report.length = 0;
  });

  for (const [width, size] of Object.entries(WIDTHS)) {
    test(`pages at ${width}`, async ({ page, testUser }) => {
      await page.setViewportSize(size);
      await page.addInitScript(observeShifts);
      // Warm the dev server's compile so the throttled loads measure the page.
      for (const path of ["/home", "/folders/reading", "/ideas/new", `/ideas/${ideaId}`, `/@${username}/reading`, "/~offline"]) {
        await page.goto(path);
      }
      await page.context().clearCookies();
      await page.goto("/");
      await throttle(page, width === "mobile");
      for (const path of ["/", "/~offline"]) {
        await page.goto(path, { waitUntil: "networkidle", timeout: 120_000 });
        await page.waitForTimeout(2000);
        await record(page, `${path} ${width} (signed out)`);
      }
      await page.goto(`/@${username}/reading`, { waitUntil: "networkidle", timeout: 120_000 });
      await page.waitForTimeout(2000);
      await record(page, `/@user/reading ${width}`);
      void testUser;
    });

    test(`app at ${width}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.addInitScript(observeShifts);
      for (const path of ["/home", "/folders/reading", "/ideas/new", `/ideas/${ideaId}`]) {
        await page.goto(path);
      }
      await throttle(page, width === "mobile");
      for (const path of ["/home", "/folders/reading", "/ideas/new", `/ideas/${ideaId}`]) {
        await page.goto(path, { waitUntil: "networkidle", timeout: 120_000 });
        await page.waitForTimeout(2000);
        await record(page, `${path.replace(ideaId, "[id]")} ${width}`);
      }
    });

    test(`flows at ${width}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.addInitScript(observeShifts);
      await page.goto("/folders/reading");
      await throttle(page, width === "mobile");
      await page.goto("/folders/reading", { waitUntil: "networkidle", timeout: 120_000 });
      await waitForHydration(page, 'button[aria-label="Account menu"]');
      await page.evaluate(() => ((window as unknown as { __shifts: unknown[] }).__shifts = []));

      // Search in the folder: results, the Add section, then clear.
      const field = page.getByRole("searchbox").first();
      await field.fill("o");
      await page.waitForTimeout(4000);
      await field.fill("");
      await page.waitForTimeout(3000);
      await record(page, `flow: folder search ${width}`);

      await page.evaluate(() => ((window as unknown as { __shifts: unknown[] }).__shifts = []));
      await page.getByRole("button", { name: /^Folder:/ }).click();
      await page.waitForTimeout(1500);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: /Share|Public/ }).first().click();
      await page.waitForTimeout(1500);
      await page.getByRole("button", { name: /Copy/ }).click();
      await page.waitForTimeout(2500);
      await page.keyboard.press("Escape");
      await record(page, `flow: folder menu + share + copy ${width}`);

      await page.evaluate(() => ((window as unknown as { __shifts: unknown[] }).__shifts = []));
      await page.goto("/home?settings=usage", { waitUntil: "networkidle", timeout: 120_000 });
      await page.waitForTimeout(3000);
      for (const tab of ["Integrations", "Import & export", "Account"]) {
        await page.getByRole("tab", { name: tab }).click();
        await page.waitForTimeout(3000);
      }
      await record(page, `flow: settings tabs ${width}`);

      await page.goto("/home", { waitUntil: "networkidle", timeout: 120_000 });
      await waitForHydration(page, '[data-cy="link-item"]');
      await page.evaluate(() => ((window as unknown as { __shifts: unknown[] }).__shifts = []));
      const row = page.locator('[data-cy="link-item"]').first();
      await row.hover();
      await row.getByRole("checkbox").click({ force: true });
      await page.waitForTimeout(1500);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(1500);
      await record(page, `flow: select + clear ${width}`);
      expect(true).toBe(true);
    });
  }
});

