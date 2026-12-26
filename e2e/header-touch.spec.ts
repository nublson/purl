import { expect, test, waitForHydration } from "./fixtures";

// The header's controls are drawn at 32px (the view pair's at 26px); on touch
// screens each answers to taps over 44px of height, and no two overlap.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

for (const { device, width, controls } of [
  { device: "phone", width: 390, controls: 5 },
  // The List / Grid pair instead of one button.
  { device: "tablet", width: 1024, controls: 6 },
]) {
  test(`header controls have 44px tap areas on a ${device}`, async ({ page, seed }) => {
    await page.setViewportSize({ width, height: 844 });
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
            // The pair's buttons sit side by side: no room to reach sideways.
            before: el.ariaPressed !== null || hits(-box.width / 2 - 3, 0),
            after: el.ariaPressed !== null || hits(box.width / 2 + 3, 0),
          };
        }),
    );
    expect(targets).toHaveLength(controls);
    for (const { name, ...sides } of targets) {
      expect(sides, name).toEqual({ above: true, below: true, before: true, after: true });
    }
  });
}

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
