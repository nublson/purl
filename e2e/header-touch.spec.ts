import { expect, test, waitForHydration } from "./fixtures";

// The header's controls are drawn at 32px; on touch screens each answers to
// taps over 44px of height, and no two tap areas overlap.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test("header controls have 44px tap areas on touch screens", async ({ page, seed }) => {
  await seed.folder({ name: "Reading", slug: "reading", isPublic: true });
  await page.goto("/folders/reading");
  await waitForHydration(page, 'button[aria-label="Account menu"]');
  const targets = await page.locator("header").evaluate((header) =>
    [...header.querySelectorAll<HTMLElement>("a, button")]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => {
        const box = el.getBoundingClientRect();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        const hits = (dx: number, dy: number) => {
          const hit = document.elementFromPoint(x + dx, y + dy);
          return hit !== null && el.contains(hit);
        };
        return {
          name: el.getAttribute("aria-label") ?? el.tagName,
          above: hits(0, -21),
          below: hits(0, 21),
          before: hits(-box.width / 2 - 3, 0),
          after: hits(box.width / 2 + 3, 0),
        };
      }),
  );
  expect(targets).toHaveLength(5);
  for (const { name, ...sides } of targets) {
    expect(sides, name).toEqual({ above: true, below: true, before: true, after: true });
  }
});

test("the Share button tints while a finger is down on it", async ({ page, seed }) => {
  await seed.folder({ name: "Reading", slug: "reading" });
  await page.goto("/folders/reading");
  await waitForHydration(page, 'button[aria-label="Share"]');
  const share = page.getByRole("button", { name: "Share" });
  const tint = () => share.evaluate((el) => getComputedStyle(el).backgroundColor);
  await share.hover();
  await page.waitForTimeout(250);
  expect(await tint()).toBe("rgba(0, 0, 0, 0)");
  await page.mouse.down();
  await expect.poll(tint).not.toBe("rgba(0, 0, 0, 0)");
});
