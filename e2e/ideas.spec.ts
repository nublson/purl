import type { Page } from "@playwright/test";
import { expect, test, waitForHydration } from "./fixtures";

// Ideas is a test version behind IDEAS_USER_IDS: `.env.e2e` needs
// `IDEAS_USER_IDS=*`. The paste test saves the real https://example.com, so
// it needs network access (like the save test).

// ProseMirror's own DOM (no React fiber): the editor is client-only, so
// it's ready once it's visible. Don't use waitForHydration on it.
const EDITOR = '[role="textbox"][aria-label="Idea"]';
const editor = (page: Page) => page.locator(EDITOR);
const titleField = (page: Page) => page.getByRole("textbox", { name: "Title" });
const chips = (page: Page) => page.locator("span[data-mention-chip]");
const rows = (page: Page) => page.locator('[data-cy="idea-row"]');

/** An idea's page, not /ideas/new. */
const IDEA_URL = /\/ideas\/(?!new$)[^/?#]+$/;

/** Opens /ideas/new with the editor ready to type in. */
async function openNewIdea(page: Page) {
  await page.goto("/ideas/new");
  await expect(editor(page)).toBeVisible();
  await editor(page).click();
}

/**
 * Waits until every edit is saved: the autosave keeps a draft in
 * localStorage until the server's answer covers the latest text.
 */
async function waitForSaved(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          Object.keys(localStorage).filter((key) =>
            key.startsWith("purl:idea-draft:"),
          ).length,
      ),
    )
    .toBe(0);
}

/** Dispatches a paste of `text` on the editor, as the browser would. */
async function pasteIntoEditor(page: Page, text: string) {
  await page.evaluate(
    ({ text, selector }) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      document.querySelector(selector)!.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { text, selector: EDITOR },
  );
}

/** Types `@query` and picks the popup's option named `name`. */
async function mention(page: Page, query: string, name: string) {
  await page.keyboard.type(`@${query}`);
  const option = page
    .locator("[data-mention-popup] [role='option']")
    .filter({ hasText: name });
  await expect(option.first()).toBeVisible();
  await page.keyboard.press("Enter");
}

test.describe("Ideas", () => {
  test.beforeEach(async ({ page }) => {
    const res = await page.request.get("/api/ideas");
    test.skip(
      res.status() === 404,
      "Ideas is off for the test user: set IDEAS_USER_IDS=* in .env.e2e",
    );
  });

  test("New idea saves once there's text and Home lists it", async ({ page }) => {
    await page.goto("/home");
    await expect(page.getByText("Nothing here yet")).toBeVisible();
    await page.goto("/ideas/new");
    await expect(editor(page)).toBeVisible();
    // The title is focused on mount: typing goes straight in.
    await expect(titleField(page)).toBeFocused();
    await page.keyboard.type("Plan the onboarding");
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);
    const ideaUrlPath = new URL(page.url()).pathname;
    // Created in place: the tab title and the heading leave "New idea".
    await expect(page).toHaveTitle(/^Plan the onboarding · Purl$/);
    await expect(page.locator("h1.sr-only")).toHaveText("Plan the onboarding");

    // Home shows exactly this idea, as a row that opens it.
    await page.goto("/home");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("Plan the onboarding");
    await expect(rows(page)).toContainText("Idea · edited");
    await expect(rows(page).locator(`a[href="${ideaUrlPath}"]`)).toHaveCount(1);

    // Back lands on the saved idea, not on an empty New idea at its URL.
    await page.goBack();
    await expect(page).toHaveURL(IDEA_URL);
    expect(new URL(page.url()).pathname).toBe(ideaUrlPath);
    await expect(titleField(page)).toHaveValue("Plan the onboarding");
    await page.goto("/home");
    await expect(rows(page)).toHaveCount(1);
  });

  test("Markdown shortcuts make a heading and a task", async ({ page }) => {
    await openNewIdea(page);
    await page.keyboard.type("# Title");
    await expect(editor(page).locator("h1")).toHaveText("Title");
    await page.keyboard.press("Enter");
    await page.keyboard.type("[ ] Call Ana");
    await expect(editor(page).locator('input[type="checkbox"]')).toHaveCount(1);
  });

  test("GitHub-style - [ ] and - [x] make tasks", async ({ page }) => {
    await openNewIdea(page);
    await page.keyboard.type("- Groceries");
    // Enter twice leaves the bullet list.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type("- [ ] Call Ana");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type("- [x] Book flights");
    const boxes = editor(page).locator('input[type="checkbox"]');
    await expect(boxes).toHaveCount(2);
    await expect(boxes.nth(0)).not.toBeChecked();
    await expect(boxes.nth(1)).toBeChecked();
    await expect(editor(page).locator('ul[data-type="taskList"] p').first()).toHaveText("Call Ana");
    // The bullet before them stays a bullet, without its brackets.
    await expect(editor(page).locator("ul:not([data-type]) > li")).toHaveText(["Groceries"]);
    await expect(editor(page)).not.toContainText("[");
  });

  test("@ mentions a folder and the chip follows its new name", async ({ page, seed }) => {
    const folderId = await seed.folder({
      name: "Design engineering",
      slug: "design-engineering",
      emoji: "🎨",
    });
    await openNewIdea(page);
    await page.keyboard.type("See ");
    await mention(page, "Des", "Design engineering");
    await expect(chips(page)).toHaveCount(1);
    await expect(chips(page)).toContainText("🎨");
    await expect(chips(page)).toContainText("Design engineering");
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);

    const res = await page.request.patch(`/api/folders/${folderId}`, {
      data: { name: "Design systems" },
    });
    expect(res.ok()).toBe(true);
    await page.reload();
    await expect(chips(page)).toContainText("Design systems");
  });

  test("pasting a URL saves it and the chip takes its title", async ({ page }) => {
    await openNewIdea(page);
    await page.keyboard.type("Read ");
    await pasteIntoEditor(page, "https://example.com");
    await expect(chips(page)).toHaveCount(1);
    await expect(chips(page)).toContainText("Example Domain", { timeout: 20_000 });
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);

    await page.goto("/home");
    await expect(page.locator('[data-cy="link-item"]')).toContainText(
      "Example Domain",
    );
  });

  test("a mentioned link that's deleted shows as Removed", async ({ page, seed }) => {
    const linkId = await seed.link({ url: "https://alpha.example", title: "Alpha notes" });
    await openNewIdea(page);
    await page.keyboard.type("About ");
    await mention(page, "Alp", "Alpha notes");
    await expect(chips(page)).toContainText("Alpha notes");
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);

    const res = await page.request.delete(`/api/links/${linkId}`);
    expect(res.ok()).toBe(true);
    await page.reload();
    await expect(chips(page)).toContainText("Removed");
    await expect(chips(page)).toHaveAttribute("aria-disabled", "true");
  });

  test("text typed offline on New idea is there when it's opened again, saved once", async ({
    page,
  }) => {
    // Offline, as far as saving goes. Not context.setOffline: going back
    // online fires `online`, whose retry would save before the reopen.
    await openNewIdea(page);
    await page.route("**/api/ideas", (route) => route.abort("internetdisconnected"));
    await page.keyboard.type("Metro thought");
    await page.waitForTimeout(1_500);
    await page.unroute("**/api/ideas");

    // Leaving sends a keepalive POST that lands after the page is gone, so
    // the `new` draft stays. Reopening restores and saves it again: both
    // carry the draft's clientId, so the server makes one idea.
    await page.goto("/ideas/new");
    await expect(editor(page)).toBeVisible();
    await expect(editor(page)).toContainText("Metro thought");
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);

    // Typed into the text, not the title: the row reads "New idea".
    await page.goto("/home");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("New idea");
  });

  test("a failed save retries when the browser is back online", async ({ page }) => {
    await openNewIdea(page);
    await page.route("**/api/ideas", (route) => route.abort("internetdisconnected"));
    await page.keyboard.type("Tunnel thought");
    await page.waitForTimeout(1_500);
    await expect(page).toHaveURL(/\/ideas\/new$/);
    await page.unroute("**/api/ideas");

    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);
  });

  test("leaving New idea without typing adds nothing", async ({ page }) => {
    await openNewIdea(page);
    await page.goto("/home");
    await expect(page.getByText("Nothing here yet")).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
  });

  test("deleting an idea on Home keeps the link it mentions", async ({
    page,
    seed,
  }) => {
    const linkId = await seed.link({ url: "https://kept.example", title: "Kept link" });
    const created = await page.request.post("/api/ideas", {
      data: {
        content: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "Doomed idea " },
                {
                  type: "purlMention",
                  attrs: {
                    kind: "link",
                    id: linkId,
                    label: "Kept link",
                    url: "https://kept.example",
                  },
                },
              ],
            },
          ],
        },
      },
    });
    expect(created.status()).toBe(201);

    await page.goto("/home");
    await expect(rows(page)).toHaveCount(1);
    await waitForHydration(page, 'button[aria-label="Open idea menu"]');
    await rows(page).hover();
    await rows(page).getByRole("button", { name: "Open idea menu" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(page.getByText("Idea deleted")).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    // The delete goes out when the toast closes (5s).
    await page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/links/bulk") && res.request().method() === "DELETE",
      { timeout: 10_000 },
    );

    await page.reload();
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator('[data-cy="link-item"]')).toContainText("Kept link");
  });
});

test.describe("Mentioned files", () => {
  test("an uploaded image opens in the viewer on the idea's page", async ({
    page,
    seed,
    baseURL,
  }) => {
    const icon = `${baseURL}/icon.png`;
    const linkId = await seed.link({
      url: `${icon}?shot=1`,
      title: "Shot A",
      contentType: "IMAGE",
      thumbnail: icon,
      width: 32,
      height: 32,
      fileKey: "users/e2e/shot/shot-a.png",
      fileSize: 1000,
    });
    await openNewIdea(page);
    await page.keyboard.type("See ");
    await mention(page, "Sho", "Shot A");
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);
    const ideaPath = new URL(page.url()).pathname;
    // The chip draws the image itself, not a favicon (an upload's is Purl's).
    await expect(
      chips(page).filter({ hasText: "Shot A" }).locator("img"),
    ).toHaveAttribute("src", icon);
    // At icon size, not the file's own (the editor's image-block rules
    // once reached chips' images too).
    const box = await chips(page).filter({ hasText: "Shot A" }).locator("img").boundingBox();
    expect(box?.width).toBe(16);
    expect(box?.height).toBe(16);

    await chips(page).filter({ hasText: "Shot A" }).click();
    const viewer = page.locator("[data-media-viewer][data-open]");
    await expect(viewer).toBeVisible();
    // Still the idea's page, with the file in the URL.
    expect(new URL(page.url()).pathname).toBe(ideaPath);
    expect(new URL(page.url()).searchParams.get("pearl")).toBe(linkId);

    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${ideaPath}$`));
    await expect(chips(page).filter({ hasText: "Shot A" })).toBeFocused();
  });

  test("a file opened before the first save closes onto the saved idea", async ({
    page,
    seed,
    baseURL,
  }) => {
    const icon = `${baseURL}/icon.png`;
    await seed.link({
      url: `${icon}?shot=1`,
      title: "Shot A",
      contentType: "IMAGE",
      thumbnail: icon,
      width: 32,
      height: 32,
      fileKey: "users/e2e/shot/shot-a.png",
      fileSize: 1000,
    });
    // The create waits until the file is open.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/ideas", async (route) => {
      if (route.request().method() === "POST") await held;
      await route.fallback();
    });
    await page.goto("/home");
    await openNewIdea(page);
    await page.keyboard.type("See ");
    await mention(page, "Sho", "Shot A");
    await chips(page).filter({ hasText: "Shot A" }).click();
    const viewer = page.locator("[data-media-viewer][data-open]");
    await expect(viewer).toBeVisible();

    release();
    await waitForSaved(page);
    // Saved, but the file's entry is still the one showing.
    expect(new URL(page.url()).pathname).toBe("/ideas/new");
    expect(new URL(page.url()).searchParams.get("pearl")).not.toBeNull();

    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(page).toHaveURL(IDEA_URL);
    // No stray /ideas/new entry under it: Back leaves the idea.
    await page.goBack();
    await expect(page).toHaveURL(/\/home$/);
  });
});

test.describe("Starting a new idea", () => {
  /** The document's own URL: a client-side navigation keeps it. */
  const documentPath = (page: Page) =>
    page.evaluate(
      () => new URL(performance.getEntriesByType("navigation")[0].name).pathname,
    );

  test("New idea opens in place, without reloading the page", async ({ page }) => {
    await page.goto("/home");
    await waitForHydration(page, '[data-cy="new-idea-button"]');
    await page.locator('[data-cy="new-idea-button"]').click();
    await expect(page).toHaveURL(/\/ideas\/new$/);
    await expect(editor(page)).toBeVisible();
    expect(await documentPath(page)).toBe("/home");

    // Back onto the idea it created, also in place: the saved idea, not an
    // empty New idea at its URL.
    await editor(page).click();
    await page.keyboard.type("Plan the launch");
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);
    const ideaUrlPath = new URL(page.url()).pathname;
    await page.getByRole("button", { name: /^Folder: / }).click();
    await page.getByRole("menuitem", { name: /Home/ }).click();
    await expect(page).toHaveURL(/\/home$/);
    await page.goBack();
    await expect(page).toHaveURL(IDEA_URL);
    expect(new URL(page.url()).pathname).toBe(ideaUrlPath);
    await expect(editor(page)).toContainText("Plan the launch");
  });

  test("New idea is focused and ready to type in, however it's opened", async ({
    page,
  }) => {
    // The search field's lightbulb.
    await page.goto("/home");
    await waitForHydration(page, '[data-cy="new-idea-button"]');
    await page.locator('[data-cy="new-idea-button"]').click();
    await expect(page).toHaveURL(/\/ideas\/new$/);
    await expect(titleField(page)).toBeFocused();
    await page.keyboard.type("From the lightbulb");
    await expect(titleField(page)).toHaveValue("From the lightbulb");
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);

    // The N shortcut.
    await page.goto("/home");
    await waitForHydration(page, '[data-cy="new-idea-button"]');
    await page.keyboard.press("n");
    await expect(page).toHaveURL(/\/ideas\/new$/);
    await expect(titleField(page)).toBeFocused();
    await page.keyboard.type("From the shortcut");
    await expect(titleField(page)).toHaveValue("From the shortcut");
    // Saved before the test ends: a save still on its way would land after
    // the next test's reset, as an idea that test never made.
    await waitForSaved(page);
  });
});

test.describe("Starting a new idea on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  // iOS raises the keyboard only for a focus made inside the tap, so the tap
  // focuses a hidden field and the editor takes focus from it once it's
  // there. Playwright can't show whether a real iPhone's keyboard comes up:
  // this checks the hand-off (focus lands in the editor, the field goes,
  // nothing typed in between is lost).
  test("a tap on New idea hands the keyboard to the title", async ({ page }) => {
    // Notes whether the hidden field was ever focused.
    await page.addInitScript(() => {
      document.addEventListener(
        "focusin",
        (event) => {
          if ((event.target as Element).matches?.("[data-keyboard-hold]")) {
            (window as unknown as { __held?: boolean }).__held = true;
          }
        },
        true,
      );
    });
    await page.goto("/home");
    await waitForHydration(page, '[data-cy="new-idea-button"]');
    await page.locator('[data-cy="new-idea-button"]').tap();
    // Typed at once, before the editor may be there.
    await page.keyboard.type("Typed right away");
    await expect(page).toHaveURL(/\/ideas\/(new|[^/?#]+)$/);
    await expect(titleField(page)).toBeFocused();
    await expect(titleField(page)).toHaveValue("Typed right away");
    await expect(page.locator("[data-keyboard-hold]")).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { __held?: boolean }).__held),
    ).toBe(true);
    // Saved before the test ends: a save still on its way would land after
    // the next test's reset, as an idea that test never made.
    await waitForSaved(page);
  });

  test("a title typed before the page opened is saved with no further edit", async ({
    page,
  }) => {
    await page.goto("/home");
    await waitForHydration(page, '[data-cy="new-idea-button"]');
    await page.locator('[data-cy="new-idea-button"]').tap();
    await page.keyboard.type("Typed early");
    await expect(titleField(page)).toHaveValue("Typed early");
    // Nothing typed since: the hand-off alone creates the idea.
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);
    await page.goto("/home");
    // One idea with this title, however many other tests left behind.
    await expect(rows(page).filter({ hasText: "Typed early" })).toHaveCount(1);
  });
});

/** Dispatches a paste of `html` (with `text` as its plain version) on the editor. */
async function pasteHtmlIntoEditor(page: Page, html: string, text: string) {
  await page.evaluate(
    ({ html, text, selector }) => {
      const data = new DataTransfer();
      data.setData("text/html", html);
      data.setData("text/plain", text);
      document.querySelector(selector)!.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
    },
    { html, text, selector: EDITOR },
  );
}

test.describe("Writing an idea", () => {
  test.beforeEach(async ({ page }) => {
    const res = await page.request.get("/api/ideas");
    test.skip(res.status() === 404, "Ideas is off: set IDEAS_USER_IDS=* in .env.e2e");
  });

  test("the empty line the caret is on says what it is and what to try", async ({ page }) => {
    await openNewIdea(page);
    const empty = editor(page).locator(".is-empty");
    await expect(empty).toHaveAttribute(
      "data-placeholder",
      "Write an idea, or type @ to mention a link or folder",
    );
    await page.keyboard.type("First line");
    await page.keyboard.press("Enter");
    await expect(empty).toHaveAttribute(
      "data-placeholder",
      /^Type @ for links and folders, (⌘K|Ctrl\+K) to add a link$/,
    );
    await page.locator('[data-cy="idea-format-bar"]').getByRole("button", { name: "To-do" }).click();
    await expect(editor(page).locator('ul[data-type="taskList"]')).toHaveCount(1);
    await expect
      .poll(() => empty.evaluate((el) => getComputedStyle(el, "::before").content))
      .toBe('"To-do"');
  });

  test("a mention shows its whole title on hover", async ({ page, seed }) => {
    await seed.folder({
      name: "Research notes for the quarterly product strategy offsite",
      slug: "research",
      emoji: "🧭",
    });
    await openNewIdea(page);
    await page.keyboard.type("See ");
    await mention(page, "Resea", "Research notes");
    await chips(page).hover();
    await expect(page.locator('[data-cy="mention-preview"]')).toHaveText(
      "🧭Research notes for the quarterly product strategy offsite",
    );
    await page.mouse.move(0, 0);
    await expect(page.locator('[data-cy="mention-preview"]')).toHaveCount(0);
  });

  test("⌘K links the selection and ⌘⌥2 makes it a heading", async ({ page }) => {
    await openNewIdea(page);
    await expect(
      page.locator('[data-cy="idea-format-bar"]').getByRole("button", { name: "Heading" }),
    ).toBeVisible();
    await page.keyboard.type("Read later");
    for (let i = 0; i < "Read later".length; i++) await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press("ControlOrMeta+k");
    const field = page.getByRole("textbox", { name: "Link" });
    await expect(field).toBeFocused();
    await page.keyboard.type("not a link");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "Only http" })).toHaveText(
      "Only http and https links",
    );
    await field.fill("example.net");
    await page.keyboard.press("Enter");
    await expect(editor(page).locator('a[href="https://example.net/"]')).toHaveText("Read later");
    // Focus comes back to the editor a frame after the field closes.
    await expect(editor(page)).toBeFocused();
    await page.keyboard.press("ControlOrMeta+Alt+Digit2");
    await expect(editor(page).locator("h2")).toHaveText("Read later");
  });

  test("a paste from Google Docs keeps its formatting, not Docs' bold wrapper", async ({
    page,
  }) => {
    await openNewIdea(page);
    await pasteHtmlIntoEditor(
      page,
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234"><p dir="ltr" style="line-height:1.38"><span style="font-size:11pt;font-weight:400;">Plain and </span><span style="font-size:11pt;font-weight:700;">bold</span></p></b>',
      "Plain and bold",
    );
    await expect(editor(page)).toContainText("Plain and bold");
    await expect(editor(page).locator("strong")).toHaveText("bold");
  });
});

/** A new idea with a bullet list One, Two, Three and a paragraph after it. */
async function openListIdea(page: Page) {
  await openNewIdea(page);
  await page.keyboard.type("- One");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Two");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Three");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("After");
  await expect(items(page)).toHaveText(["One", "Two", "Three"]);
}

const items = (page: Page) => editor(page).locator("ul > li");
const handle = (page: Page) => page.locator('[data-cy="idea-drag-handle"]');

test.describe("Moving blocks in an idea", () => {
  test.beforeEach(async ({ page }) => {
    const res = await page.request.get("/api/ideas");
    test.skip(res.status() === 404, "Ideas is off: set IDEAS_USER_IDS=* in .env.e2e");
  });

  test("a single list item drags on its own, and undo puts it back", async ({ page }) => {
    await openListIdea(page);
    await items(page).nth(2).hover();
    await expect(handle(page)).toBeVisible();
    const one = items(page).nth(0);
    const box = (await one.boundingBox())!;
    await handle(page).dragTo(one, { targetPosition: { x: box.width / 2, y: 2 } });
    await expect(items(page)).toHaveText(["Three", "One", "Two"]);
    await expect(editor(page).locator("> p", { hasText: "After" })).toHaveCount(1);
    // No drop line is left behind.
    await expect(page.locator(".idea-drop-cursor")).toHaveCount(0);
    await editor(page).click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(items(page)).toHaveText(["One", "Two", "Three"]);
  });

  test("a nested item drags out into the list above it", async ({ page }) => {
    await openListIdea(page);
    // "Two" becomes a child of "One".
    await items(page).nth(1).click();
    await page.keyboard.press("Tab");
    await expect(editor(page).locator("ul ul > li")).toHaveText(["Two"]);
    await editor(page).locator("ul ul > li").hover();
    await expect(handle(page)).toBeVisible();
    const three = items(page).filter({ hasText: "Three" });
    const box = (await three.boundingBox())!;
    await handle(page).dragTo(three, { targetPosition: { x: box.width - 4, y: box.height - 2 } });
    await expect(editor(page).locator("ul ul")).toHaveCount(0);
    await expect(items(page)).toHaveText(["One", "Three", "Two"]);
    await expect(editor(page).locator("[data-block-dragging]")).toHaveCount(0);
  });

  test("a paragraph dropped on a list item's top half goes before the list", async ({
    page,
  }) => {
    await openListIdea(page);
    await editor(page).locator("> p", { hasText: "After" }).hover();
    await expect(handle(page)).toBeVisible();
    const one = items(page).nth(0);
    const box = (await one.boundingBox())!;
    // Far right of the line: ProseMirror alone would put it after "One".
    await handle(page).dragTo(one, { targetPosition: { x: box.width - 4, y: 4 } });
    await expect(editor(page).locator("> *").first()).toHaveText("After");
    await expect(items(page)).toHaveText(["One", "Two", "Three"]);
  });

  test("a click on the handle selects its block, and it shows", async ({ page }) => {
    await openListIdea(page);
    const after = editor(page).locator("> p", { hasText: "After" });
    await after.hover();
    await handle(page).click();
    await expect(after).toHaveClass(/ProseMirror-selectednode/);
    expect(await after.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(
      "rgba(0, 0, 0, 0)",
    );
  });

  test("a list item dropped next to a paragraph becomes a list of its own", async ({ page }) => {
    await openListIdea(page);
    await items(page).nth(1).hover();
    await expect(handle(page)).toBeVisible();
    const after = editor(page).locator("> p", { hasText: "After" });
    const box = (await after.boundingBox())!;
    await handle(page).dragTo(after, { targetPosition: { x: box.width / 2, y: box.height - 2 } });
    await expect(editor(page).locator("> ul")).toHaveCount(2);
    await expect(editor(page).locator("> ul").first().locator("> li")).toHaveText(["One", "Three"]);
    await expect(editor(page).locator("> ul").last().locator("> li")).toHaveText(["Two"]);
  });

  test("a handle drag dropped outside the text leaves nothing behind", async ({ page }) => {
    await openListIdea(page);
    await items(page).nth(1).hover();
    await expect(handle(page)).toBeVisible();
    await handle(page).dragTo(titleField(page));
    await expect(items(page)).toHaveText(["One", "Two", "Three"]);
    // The next drop from outside (a file) isn't taken for that block.
    expect(
      await page.evaluate(
        () =>
          (document.querySelector(".ProseMirror") as unknown as {
            editor: { view: { dragging: unknown } };
          }).editor.view.dragging,
      ),
    ).toBeNull();
  });

  test("an image dragged by itself moves, not copies", async ({ page }) => {
    await page.route("https://example.test/**", (route) =>
      route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
          "base64",
        ),
      }),
    );
    await openNewIdea(page);
    await page.evaluate(() => {
      const ed = (document.querySelector(".ProseMirror") as unknown as {
        editor: { commands: { setContent(c: unknown): void; focus(p: string): void } };
      }).editor;
      const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
      ed.commands.setContent({
        type: "doc",
        content: [
          p("First"),
          { type: "image", attrs: { src: "https://example.test/a.png", alt: "pic", width: 200, height: 100 } },
          p("Last"),
        ],
      });
      ed.commands.focus("start");
    });
    const img = editor(page).locator('img[alt="pic"]');
    await expect(img).toBeVisible();
    const last = editor(page).locator("> p", { hasText: "Last" });
    const box = (await last.boundingBox())!;
    await img.dragTo(last, { targetPosition: { x: box.width - 4, y: box.height - 2 } });
    await expect(editor(page).locator('img[alt="pic"]')).toHaveCount(1);
    await expect(editor(page).locator("> p", { hasText: "First" })).toHaveCount(1);
  });

  test("⌘⇧↓ moves the list item at the caret", async ({ page }) => {
    await openListIdea(page);
    await items(page).nth(0).click();
    await page.keyboard.press("ControlOrMeta+Shift+ArrowDown");
    await expect(items(page)).toHaveText(["Two", "One", "Three"]);
    await page.keyboard.press("ControlOrMeta+Shift+ArrowDown");
    await expect(items(page)).toHaveText(["Two", "Three", "One"]);
  });
});

test.describe("Writing an idea on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the format bar's buttons format and keep the editor focused", async ({
    page,
  }) => {
    const res = await page.request.get("/api/ideas");
    test.skip(res.status() === 404, "Ideas is off: set IDEAS_USER_IDS=* in .env.e2e");
    await page.goto("/ideas/new");
    await expect(editor(page)).toBeVisible();
    await editor(page).tap();
    await page.keyboard.type("Buy milk");
    const bar = page.locator('[data-cy="idea-format-bar"]');
    await bar.getByRole("button", { name: "To-do" }).tap();
    await expect(editor(page).locator('ul[data-type="taskList"] li > div')).toHaveText("Buy milk");
    await expect(editor(page)).toBeFocused();
    // Hide keyboard leaves the editor; the bar stays, without that button.
    await bar.getByRole("button", { name: "Hide keyboard" }).tap();
    await expect(editor(page)).not.toBeFocused();
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("button", { name: "Hide keyboard" })).toHaveCount(0);
    // A tap anywhere on the page, below the text, brings the caret back, at
    // the end (the empty line after the list).
    const box = await editor(page).boundingBox();
    expect(box!.y + box!.height).toBeLessThan(640);
    await page.touchscreen.tap(195, 680);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("today");
    await expect(editor(page).locator(":scope > p").last()).toHaveText("today");
    // From idle, a format button focuses the editor and formats where the
    // caret was.
    await bar.getByRole("button", { name: "Hide keyboard" }).tap();
    await expect(editor(page)).not.toBeFocused();
    await bar.getByRole("button", { name: "Heading" }).tap();
    await expect(editor(page)).toBeFocused();
    await expect(editor(page).locator("h2")).toHaveText("today");
    // And Link, from idle, opens the link field with focus in it.
    await bar.getByRole("button", { name: "Hide keyboard" }).tap();
    await expect(editor(page)).not.toBeFocused();
    await bar.getByRole("button", { name: "Link" }).tap();
    await expect(page.getByRole("textbox", { name: "Link" })).toBeFocused();
  });
});

test.describe("Opening an idea", () => {
  test("the skeleton gives way to the idea's text", async ({ page, seed }) => {
    const id = await seed.idea({ text: "Skeleton check\nSecond line" });
    await page.goto(`/ideas/${id}`);
    await expect(page.locator('[role="textbox"][aria-label="Idea"]')).toContainText("Second line");
    await expect(page.locator('[data-cy="idea-skeleton"]')).toHaveCount(0);
  });
});

test.describe("The idea's title", () => {
  test("a title restored from this device's draft names the tab", async ({ page }) => {
    // Offline as far as saving goes, as in the draft test above.
    await openNewIdea(page);
    await page.route("**/api/ideas", (route) => route.abort("internetdisconnected"));
    await titleField(page).click();
    await page.keyboard.type("Offline title");
    await page.waitForTimeout(1_500);
    await page.unroute("**/api/ideas");

    await page.goto("/ideas/new");
    await expect(titleField(page)).toHaveValue("Offline title");
    await expect(page).toHaveTitle(/Offline title/);
    await expect(page.getByRole("heading", { level: 1, name: "Offline title" })).toBeAttached();
  });

  test("a new idea focuses the title; a title alone creates the idea", async ({ page }) => {
    await page.goto("/ideas/new");
    await expect(titleField(page)).toBeFocused();
    await expect(titleField(page)).toHaveAttribute("placeholder", "New idea");
    await page.keyboard.type("Trip to Lisbon");
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);
    await expect(page).toHaveTitle("Trip to Lisbon · Purl");
    // Its own row (a late save from an earlier test can land after the reset).
    await page.goto("/home");
    await expect(rows(page).filter({ hasText: "Trip to Lisbon" })).toHaveCount(1);
  });

  test("the tab keeps the typed title when the router refreshes", async ({ page }) => {
    // A refresh remounts the route's metadata `<title>` ("New idea"); in
    // dev any page compiling triggers one. Held create: it lands on /ideas/new.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/ideas", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/ideas/new");
    await expect(titleField(page)).toBeFocused();
    await page.keyboard.type("Trip to Lisbon");
    await expect(page).toHaveTitle("Trip to Lisbon · Purl");
    const refreshed = page.waitForResponse((response) =>
      Boolean(response.request().headers()["rsc"]),
    );
    await page.evaluate(() =>
      (window as unknown as { next: { router: { refresh(): void } } }).next.router.refresh(),
    );
    await (await refreshed).finished();
    // The refreshed head commits after its response.
    await page.waitForTimeout(500);
    await expect(page).toHaveTitle("Trip to Lisbon · Purl");
    release();
    await expect(page).toHaveURL(IDEA_URL);
    await waitForSaved(page);
    await expect(page).toHaveTitle("Trip to Lisbon · Purl");
  });

  test("Enter in the title moves to the text", async ({ page }) => {
    await page.goto("/ideas/new");
    await expect(titleField(page)).toBeFocused();
    await page.keyboard.type("Groceries");
    await page.keyboard.press("Enter");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("Milk");
    await expect(titleField(page)).toHaveValue("Groceries");
    await expect(editor(page)).toContainText("Milk");
  });

  test("Backspace at the text's start goes back to the title's end", async ({ page }) => {
    await page.goto("/ideas/new");
    await expect(titleField(page)).toBeFocused();
    await page.keyboard.type("Plan");
    await page.keyboard.press("Enter");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.press("Backspace");
    await expect(titleField(page)).toBeFocused();
    await page.keyboard.type("s");
    await expect(titleField(page)).toHaveValue("Plans");
  });

  test("pasting lines into the title joins them", async ({ page }) => {
    await page.goto("/ideas/new");
    await expect(titleField(page)).toBeFocused();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "first\nsecond");
      document.activeElement!.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
    });
    await expect(titleField(page)).toHaveValue("first second");
    await titleField(page).fill("x".repeat(200));
    expect((await titleField(page).inputValue()).length).toBeLessThanOrEqual(120);
  });

  test("clearing the title shows New idea", async ({ page, seed }) => {
    const id = await seed.idea({ text: "The body", title: "Old title" });
    await page.goto(`/ideas/${id}`);
    await expect(titleField(page)).toHaveValue("Old title");
    await titleField(page).fill("");
    await waitForSaved(page);
    await page.reload();
    await expect(titleField(page)).toHaveValue("");
    await expect(titleField(page)).toHaveAttribute("placeholder", "New idea");
    await page.goto("/home");
    await expect(rows(page).filter({ hasText: "Old title" })).toHaveCount(0);
    await expect(rows(page).filter({ hasText: "New idea" }).first()).toBeVisible();
  });

  test("a migrated idea opens with its title in the field and the body below", async ({
    page,
    seed,
  }) => {
    const id = await seed.idea({ text: "Packing list", title: "Trip" });
    await page.goto(`/ideas/${id}`);
    await expect(titleField(page)).toHaveValue("Trip");
    await expect(editor(page)).toContainText("Packing list");
    await expect(editor(page)).not.toContainText("Trip");
  });
});
