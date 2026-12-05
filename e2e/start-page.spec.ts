import { expect, test, waitForHydration } from "./fixtures";

// "Start on new idea" (the user menu's Layout group): opening the app
// (`/`, the installed app's start URL, sign-in's landing) goes to a new idea
// instead of Home. Links into the app go where they say. Ideas users only:
// `.env.e2e` needs `IDEAS_USER_IDS=*`.

test.beforeEach(async ({ page }) => {
  const res = await page.request.get("/api/ideas");
  test.skip(
    res.status() === 404,
    "Ideas is off for the test user: set IDEAS_USER_IDS=* in .env.e2e",
  );
});

test("opening the app lands on a new idea once it's chosen", async ({ page }) => {
  // Home by default.
  await page.goto("/");
  await expect(page).toHaveURL(/\/home$/);

  await waitForHydration(page, 'button[aria-label="Account menu"]');
  await page.getByRole("button", { name: "Account menu" }).click();
  const toggle = page.getByRole("menuitemcheckbox", { name: "Start on new idea" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  const saved = page.waitForResponse(
    (res) => res.url().endsWith("/api/user/layout") && res.request().method() === "PATCH",
  );
  await toggle.click();
  const response = await saved;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toEqual({ startPage: "new-idea" });
  await page.keyboard.press("Escape");

  await page.goto("/");
  await expect(page).toHaveURL(/\/ideas\/new$/);
  await expect(page.locator('[role="textbox"][aria-label="Idea"]')).toBeFocused();

  // Links into the app aren't redirected (Home takes ?q= into its search).
  await page.goto("/home?q=nothing");
  await expect(page).toHaveURL(/\/home(\?q=nothing)?$/);
  await page.goto("/home");
  await expect(page).toHaveURL(/\/home$/);

  // Off again: Home.
  await waitForHydration(page, 'button[aria-label="Account menu"]');
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  const off = page.waitForResponse(
    (res) => res.url().endsWith("/api/user/layout") && res.request().method() === "PATCH",
  );
  await toggle.click();
  expect((await off).ok()).toBe(true);
  await page.keyboard.press("Escape");
  await page.goto("/");
  await expect(page).toHaveURL(/\/home$/);
});
