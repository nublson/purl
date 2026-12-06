import { readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Files dropped or pasted into an idea go into its text (image, audio or
// video blocks), never the feed; a lone YouTube URL embeds; Undo and Redo
// sit in the format bar. Ideas need `IDEAS_USER_IDS=*` and uploads the fake
// `BLOB_READ_WRITE_TOKEN` in `.env.e2e`. No Blob store runs locally, so the
// token route is answered in the browser: refused (the block leaves, the
// message toasts), or held open (the block stays, uploading).

const EDITOR = '[role="textbox"][aria-label="Idea"]';
const editor = (page: Page) => page.locator(EDITOR);
const PIXEL = path.join(__dirname, "fixtures", "uploads", "pixel.png");
const PIXEL_BYTES = Array.from(readFileSync(PIXEL));
const STORAGE_FULL =
  "Your 250 MB of storage is full. Delete files you no longer need to upload more.";

async function openNewIdea(page: Page) {
  await page.goto("/ideas/new");
  await expect(editor(page)).toBeVisible();
  await editor(page).click();
}

/** Pastes `pixel.png` into the editor, as the clipboard would hand it over. */
async function pastePixel(page: Page) {
  await page.evaluate(
    ({ selector, bytes }) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], "pixel.png", { type: "image/png" }));
      document.querySelector(selector)!.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
    },
    { selector: EDITOR, bytes: PIXEL_BYTES },
  );
}

test.describe("Idea media", () => {
  test("a pasted image shows in the text while it uploads", async ({ page }) => {
    // Never answered: the upload stays in flight.
    await page.route("**/api/uploads/token", () => {});
    await openNewIdea(page);
    await page.keyboard.type("Look ");
    await pastePixel(page);
    const image = editor(page).locator("img[data-uploading]");
    await expect(image).toHaveCount(1);
    await expect(image).toHaveAttribute("src", /^blob:/);
    await expect(image).toHaveAttribute("alt", "pixel.png");
    // Nothing went to the feed's upload route.
    await expect(page.locator('[data-cy="pending-upload"]')).toHaveCount(0);
  });

  test("a refused upload removes its block and says why", async ({ page }) => {
    await page.route("**/api/uploads/token", (route) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ error: STORAGE_FULL, code: "LIMIT_REACHED", feature: "STORAGE_LIMIT" }),
      }),
    );
    await openNewIdea(page);
    await pastePixel(page);
    await expect(
      page.locator("[data-sonner-toast]").filter({ hasText: STORAGE_FULL }),
    ).toBeVisible();
    await expect(editor(page).locator("img")).toHaveCount(0);
  });

  test("a pasted YouTube URL embeds, and Undo and Redo take it out and back", async ({ page }) => {
    await openNewIdea(page);
    await page.keyboard.type("Watch");
    await page.evaluate(
      ({ selector }) => {
        const data = new DataTransfer();
        data.setData("text/plain", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
        document.querySelector(selector)!.dispatchEvent(
          new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
        );
      },
      { selector: EDITOR },
    );
    const frame = editor(page).locator("[data-youtube-video] iframe");
    await expect(frame).toHaveAttribute(
      "src",
      /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/,
    );
    // Not saved to the feed: no chip.
    await expect(page.locator("span[data-mention-chip]")).toHaveCount(0);

    const bar = page.locator('[data-cy="idea-format-bar"]');
    await bar.getByRole("button", { name: "Undo" }).click();
    await expect(frame).toHaveCount(0);
    await bar.getByRole("button", { name: "Redo" }).click();
    await expect(frame).toHaveCount(1);
  });

  test("typing gets smart punctuation", async ({ page }) => {
    await openNewIdea(page);
    await page.keyboard.type("Wait -- 1/2 ");
    await expect(editor(page)).toContainText("Wait — ½");
  });

  test("hovering a block shows its drag handle", async ({ page }) => {
    await openNewIdea(page);
    await page.keyboard.type("First");
    await editor(page).locator("p").first().hover();
    await expect(page.locator('[data-cy="idea-drag-handle"]')).toBeVisible();
  });

  test("Upload in the format bar puts picked files in the text", async ({ page }) => {
    await page.route("**/api/uploads/token", () => {});
    await openNewIdea(page);
    const chooser = page.waitForEvent("filechooser");
    await page.locator('[data-cy="idea-format-bar"]').getByRole("button", { name: "Upload" }).click();
    await (await chooser).setFiles(PIXEL);
    await expect(editor(page).locator("img[data-uploading]")).toHaveCount(1);
  });

  test("an image that can't load says so; a sized one keeps its box while loading", async ({
    page,
    seed,
  }) => {
    await page.route("https://example.test/missing.png", (route) => route.fulfill({ status: 404 }));
    // Never answered: the sized image stays loading.
    await page.route("https://example.test/held.png", () => {});
    const id = await seed.idea({
      text: "Pictures",
      content: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Pictures" }] },
          { type: "image", attrs: { src: "https://example.test/missing.png", alt: "missing" } },
          {
            type: "image",
            attrs: { src: "https://example.test/held.png", alt: "held", width: 400, height: 200 },
          },
        ],
      },
    });
    await page.goto(`/ideas/${id}`);
    await expect(editor(page).getByTitle("missing")).toHaveText("Couldn't load image");
    await expect(editor(page).getByTitle("missing")).toBeVisible();
    await expect(editor(page).getByTitle("held")).toBeHidden();
    const held = editor(page).locator('img[alt="held"]');
    await expect(held).toHaveJSProperty("complete", false);
    const box = await held.boundingBox();
    expect(Math.round(box!.width)).toBe(400);
    expect(Math.round(box!.height)).toBe(200);
  });
});

test.describe("Idea format bar on a narrow phone", () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

  test("the edit group scrolls; Undo, Redo and Hide keyboard stay in view", async ({ page }) => {
    await openNewIdea(page);
    const bar = page.locator('[data-cy="idea-format-bar"]');
    const box = (await bar.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    const edit = page.locator('[data-cy="idea-format-edit"]');
    expect(await edit.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    for (const name of ["Undo", "Redo", "Hide keyboard"]) {
      await expect(bar.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
    }
  });
});
