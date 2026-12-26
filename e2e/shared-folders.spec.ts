import { expect, expectSolidHeader, headerViewButton, test, waitForHydration } from "./fixtures";
import { pool, setAccountView, setFolderPublic } from "./support/db";
import { silentWav } from "./support/media";

// Public folders at /@username/slug: readable by anyone (no session),
// never indexed, 404 when private, and old URLs redirect after a rename.

test.describe("Shared folders, visited signed out", () => {
  test.use({ signedIn: false });

  test("a public folder shows the folder and its links, and isn't indexed", async ({
    page,
    seed,
    testUser,
  }) => {
    const design = await seed.folder({
      name: "Design",
      slug: "design",
      emoji: "🎨",
      description: "Things I keep coming back to",
      isPublic: true,
    });
    await seed.link({ url: "https://a.example", title: "Alpha article", folderId: design });
    await seed.link({ url: "https://b.example", title: "Not in the folder" });

    const response = await page.goto(`/@${testUser.username}/design`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Design");
    await expect(page.getByRole("link", { name: /Alpha article/ })).toHaveAttribute(
      "href",
      "https://a.example",
    );
    await expect(page.getByText("Not in the folder")).toHaveCount(0);
    await expect(page).toHaveTitle(`🎨 Design by @${testUser.username} · Purl`);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      "content",
      `Purl | 🎨 Design by @${testUser.username}`,
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
    await expect(page.getByText("Things I keep coming back to")).toBeVisible();
    // Footer: who shared it, and Made with Purl (links home).
    const footer = page.locator("footer");
    await expect(footer).toContainText("by");
    await expect(footer).toContainText(`@${testUser.username}`);
    await expect(footer.getByRole("link", { name: "Purl", exact: true })).toHaveAttribute(
      "href",
      "/",
    );
  });

  test("the header stays solid over the cards", async ({ page, seed, testUser }) => {
    await seed.folder({ name: "Design", slug: "design", isPublic: true });
    await page.goto(`/@${testUser.username}/design`);
    await expectSolidHeader(page);
  });

  test("visitors start in the folder's grid; the view toggle switches to the list, remembered", async ({
    page,
    seed,
    testUser,
  }, testInfo) => {
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    for (const [i, title] of ["Alpha", "Bravo", "Charlie", "Delta", "Echo"].entries()) {
      await seed.link({
        url: `https://${title.toLowerCase()}.example`,
        title: `${title} article`,
        description: i % 2 ? `Notes about ${title}` : undefined,
        folderId: design,
      });
    }
    await page.goto(`/@${testUser.username}/design`);
    await waitForHydration(page, 'button[aria-label="Grid view"]');

    // A visitor starts in the grid.
    const list = page.getByRole("button", { name: "List view" });
    const grid = page.getByRole("button", { name: "Grid view" });
    await expect(grid).toHaveAttribute("aria-pressed", "true");
    await expect(list).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator('[data-cy="link-item"]')).toHaveCount(0);
    const cards = page.locator('[data-cy="link-card"]');
    await expect(cards).toHaveCount(5);
    await expect(cards.filter({ hasText: "Bravo article" })).toContainText("bravo.example");
    await expect(cards.filter({ hasText: "Alpha article" })).toHaveAttribute(
      "href",
      "https://alpha.example",
    );
    if (process.env.SHARE_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.SHARE_SCREENSHOTS}/${testInfo.project.name}-grid.png` });
    }

    await list.click();
    await expect(list).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-cy="link-item"]')).toHaveCount(5);
    await expect(cards).toHaveCount(0);

    // The choice is remembered: a reload opens straight in the list.
    await page.reload();
    await expect(page.locator('[data-cy="link-item"]')).toHaveCount(5);
    await expect(page.getByRole("button", { name: "List view" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // The list streams in after the header: switching before it has
    // hydrated would make React redo it (a hydration mismatch).
    await waitForHydration(page, '[data-cy="link-item"]');
    await page.getByRole("button", { name: "Grid view" }).click();
    await expect(cards).toHaveCount(5);
    await page.reload();
    await expect(cards).toHaveCount(5);
  });

  test("the list view's audio row is a row that plays: a Tab stop, read-only", async ({
    page,
    seed,
    testUser,
    browserName,
  }) => {
    await page.context().route("https://sounds.example/**", (route) =>
      route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav(10) }),
    );
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    await seed.link({
      url: "https://sounds.example/song.mp3",
      title: "Song",
      contentType: "AUDIO",
      duration: 65,
      folderId: design,
    });
    await seed.link({ url: "https://alpha.example", title: "Alpha article", folderId: design });
    await page.goto(`/@${testUser.username}/design`);
    await waitForHydration(page, 'button[aria-label="Grid view"]');
    // Visitors start in the grid.
    await page.getByRole("button", { name: "List view" }).click();
    await expect(page.getByRole("button", { name: "List view" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const song = page.locator('[data-cy="link-item"]').filter({ hasText: "Song" });
    const alpha = page.locator('[data-cy="link-item"]').filter({ hasText: "Alpha article" });
    // A row like the others: no bar, the same height.
    await expect(song.locator('[data-face="audio"]')).toHaveCount(0);
    expect(Math.abs((await song.boundingBox())!.height - 48)).toBeLessThanOrEqual(1);
    expect((await song.boundingBox())!.height).toBe((await alpha.boundingBox())!.height);
    // Read-only: no checkbox, no menu.
    await expect(song.getByRole("checkbox")).toHaveCount(0);
    await expect(song.getByRole("button", { name: "Open link menu" })).toHaveCount(0);
    await expect(song.getByRole("link")).toHaveCount(0);

    // Tab from the row above reaches its button.
    const button = song.locator("[data-audio-toggle]");
    await expect(button).toHaveAttribute("aria-label", "Play Song");
    await page.getByRole("link", { name: "Alpha article (opens in new tab)" }).focus();
    // WebKit's Tab skips buttons; Option-Tab doesn't.
    await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-label", "Pause Song");
    // The mark in the icon's place, and the second line counts.
    const mark = song.locator("[data-row-mark]");
    await expect(mark).toBeVisible();
    await expect(mark).toHaveAttribute("data-row-mark", "playing");
    await expect(song.getByRole("button", { name: "Pause Song" })).toHaveCount(1);
    await expect
      .poll(() =>
        song
          .locator('[data-slot="item-title"] > :nth-child(2)')
          .evaluate((el) => (el as HTMLElement).innerText.trim()),
      )
      .toMatch(/^0:0\d \/ (1:05|0:10)$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(page.url()).not.toContain("pearl");
    // A click on the row pauses it; the music icon comes back.
    await button.click();
    await expect(button).toHaveAttribute("aria-label", "Play Song");
    await expect(mark).toHaveCount(0);
  });

  test("the grid has 2 columns on phones and 3 on small tablets, every card on screen", async ({
    page,
    seed,
    testUser,
  }) => {
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    for (const title of ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"]) {
      await seed.link({ url: `https://${title.toLowerCase()}.example`, title, folderId: design });
    }
    await page.setViewportSize({ width: 744, height: 1000 });
    await page.goto(`/@${testUser.username}/design`);
    await waitForHydration(page, 'button[aria-label="Grid view"]');
    await page.getByRole("button", { name: "Grid view" }).click();
    const cards = page.locator('[data-cy="link-card"]');
    await expect(cards).toHaveCount(6);
    const layout = async () => {
      const boxes = await cards.evaluateAll((all) =>
        all.map((el) => el.getBoundingClientRect()),
      );
      return {
        columns: new Set(boxes.map((box) => Math.round(box.left))).size,
        right: Math.max(...boxes.map((box) => box.right)),
      };
    };

    // Small tablets (an iPad mini's 744px portrait, and down to 640px).
    for (const width of [744, 640]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect.poll(async () => (await layout()).columns).toBe(3);
      expect((await layout()).right).toBeLessThanOrEqual(width);
    }

    // Phones: two.
    await page.setViewportSize({ width: 500, height: 900 });
    await expect.poll(async () => (await layout()).columns).toBe(2);
    expect((await layout()).right).toBeLessThanOrEqual(500);
  });

  test("loading more in the grid shows placeholder cards, then the next page", async ({
    page,
    seed,
    testUser,
  }, testInfo) => {
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    // One more than a page (PUBLIC_FOLDER_PAGE_SIZE = 50).
    for (let i = 0; i < 51; i++) {
      await seed.link({ url: `https://l${i}.example`, title: `Link ${i}`, folderId: design });
    }
    // Hold the next page until the placeholders have been seen.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/public/folders/**", async (route) => {
      await held;
      await route.continue();
    });

    await page.goto(`/@${testUser.username}/design`);
    await expect(page.locator('[data-cy="link-card"]')).toHaveCount(50);
    await page.locator('[data-cy="link-card"]').last().scrollIntoViewIfNeeded();
    await expect(page.getByText("Loading more links")).toBeAttached();
    await expect(page.locator('ul[aria-label="Links"] .animate-pulse').first()).toBeVisible();
    if (process.env.SHARE_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.SHARE_SCREENSHOTS}/${testInfo.project.name}-grid-loading.png` });
    }
    release();
    await expect(page.locator('[data-cy="link-card"]')).toHaveCount(51);
    await expect(page.locator('ul[aria-label="Links"] .animate-pulse')).toHaveCount(0);
  });

  test("reaching the grid's end loads one page, then waits for the next scroll", async ({
    page,
    seed,
    testUser,
  }) => {
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    for (let i = 0; i < 160; i++) {
      await seed.link({ url: `https://pearl-${i}.example`, title: `Pearl ${i}`, folderId: design });
    }
    await page.goto(`/@${testUser.username}/design`);
    await waitForHydration(page, 'button[aria-label="Grid view"]');
    const cards = page.locator('[data-cy="link-card"]');
    await expect(cards).toHaveCount(50);

    await page.locator("main").evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(cards).toHaveCount(100);
    // Long enough for a runaway load to bring the next page.
    await page.waitForTimeout(1000);
    await expect(cards).toHaveCount(100);
  });

  test("a card resizing in the grid keeps the page where it was scrolled", async ({
    page,
    seed,
    testUser,
  }) => {
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    for (let i = 0; i < 40; i++) {
      await seed.link({ url: `https://r${i}.example`, title: `Row ${i}`, folderId: design });
    }
    await page.goto(`/@${testUser.username}/design`);
    await expect(page.locator('[data-cy="link-card"]')).toHaveCount(40);
    await waitForHydration(page, '[data-cy="link-card"]');
    // The page scrolls inside <main>.
    const scrolled = await page.evaluate(() => {
      const main = document.querySelector("main")!;
      main.scrollTop = 1200;
      return main.scrollTop;
    });
    expect(scrolled).toBe(1200);
    // A card grows (a title rewrapping, an image arriving): the masonry
    // re-places every card, which must not collapse the grid under the
    // scroll position and throw the page back to the top.
    await page.evaluate(() => {
      document.querySelector<HTMLElement>('[data-cy="link-card"]')!.style.minHeight = "500px";
    });
    await expect
      .poll(() => page.evaluate(() => document.querySelector<HTMLElement>('[data-cy="link-card"]')!.closest("li")!.style.gridRow))
      .toMatch(/span 5\d\d/);
    expect(await page.evaluate(() => document.querySelector("main")!.scrollTop)).toBe(1200);
  });

  test("a grid scrolled before hydration stays put when masonry turns on", async ({
    page,
    seed,
    testUser,
  }) => {
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    for (let i = 0; i < 40; i++) {
      await seed.link({ url: `https://h${i}.example`, title: `Early ${i}`, folderId: design });
    }
    // Hold the page's scripts so the visitor scrolls the server's HTML.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`/@${testUser.username}/design`, { waitUntil: "commit" });
    await expect(page.locator('[data-cy="link-card"]')).toHaveCount(40);
    const scrolled = await page.evaluate(() => {
      const main = document.querySelector("main")!;
      main.scrollTop = 1200;
      return main.scrollTop;
    });
    expect(scrolled).toBe(1200);
    // Hydration switches the grid to masonry (1px rows, cards placed by
    // measuring): neither the switch nor the placing may move the page
    // (no collapse under the scroll position, no scroll anchoring).
    release();
    await waitForHydration(page, '[data-cy="link-card"]');
    await expect
      .poll(() => page.evaluate(() => document.querySelector<HTMLElement>('[data-cy="link-card"]')!.closest("li")!.style.gridRow))
      .not.toBe("");
    expect(await page.evaluate(() => document.querySelector("main")!.scrollTop)).toBe(1200);
  });

  test("grid cards arrive on first load and with each new page, not on a view switch", async ({
    page,
    seed,
    testUser,
  }) => {
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    for (let i = 0; i < 51; i++) {
      await seed.link({ url: `https://m${i}.example`, title: `Card ${i}`, folderId: design });
    }
    // Count card arrivals in the page (200ms animations are too short to
    // catch from outside): animations that start on a grid cell's box.
    await page.addInitScript(() => {
      const w = window as Window & { __cardArrivals?: number };
      w.__cardArrivals = 0;
      document.addEventListener("animationstart", (event) => {
        const target = event.target as HTMLElement;
        if (target.parentElement?.tagName === "LI" && target.querySelector('[data-cy="link-card"]')) {
          w.__cardArrivals! += 1;
        }
      });
    });
    const arrivals = () =>
      page.evaluate(() => (window as Window & { __cardArrivals?: number }).__cardArrivals ?? 0);
    const reset = () =>
      page.evaluate(() => {
        (window as Window & { __cardArrivals?: number }).__cardArrivals = 0;
      });

    await page.goto(`/@${testUser.username}/design`);
    await expect(page.locator('[data-cy="link-card"]')).toHaveCount(50);
    await expect.poll(arrivals).toBeGreaterThan(0);

    // A view switch only fades the layout in: the cards don't arrive again.
    await waitForHydration(page, 'button[aria-label="Grid view"]');
    await page.waitForTimeout(700);
    await page.getByRole("button", { name: "List view" }).click();
    await reset();
    await page.getByRole("button", { name: "Grid view" }).click();
    await expect(page.locator('[data-cy="link-card"]')).toHaveCount(50);
    await page.waitForTimeout(300);
    expect(await arrivals()).toBe(0);

    // The next page's card arrives.
    await page.locator('[data-cy="link-card"]').last().scrollIntoViewIfNeeded();
    await expect(page.locator('[data-cy="link-card"]')).toHaveCount(51);
    await expect.poll(arrivals).toBeGreaterThan(0);
  });

  test("a failed page stops loading more until Try again", async ({ page, seed, testUser }) => {
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    for (let i = 0; i < 51; i++) {
      await seed.link({ url: `https://f${i}.example`, title: `Fail ${i}`, folderId: design });
    }
    let requests = 0;
    let fail = true;
    await page.route("**/api/public/folders/**", async (route) => {
      requests += 1;
      if (fail) await route.fulfill({ status: 429, body: "{}" });
      else await route.continue();
    });

    await page.goto(`/@${testUser.username}/design`);
    await waitForHydration(page, 'button[aria-label="Grid view"]');
    // Visitors start in the grid.
    await page.getByRole("button", { name: "List view" }).click();
    await expect(page.locator('[data-cy="link-item"]')).toHaveCount(50);
    // The page scrolls inside <main>; off-screen rows skip rendering
    // (content-visibility), which WebKit's scrollIntoView won't reach.
    await page.evaluate(() => {
      const main = document.querySelector("main")!;
      main.scrollTop = main.scrollHeight;
    });
    const retry = page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    // No retries on its own while the sentinel stays in view.
    await page.waitForTimeout(500);
    expect(requests).toBe(1);

    fail = false;
    await retry.click();
    await expect(page.locator('[data-cy="link-item"]')).toHaveCount(51);
    await expect(retry).toHaveCount(0);
  });

  test("the preview image renders for a public folder, and 404s once private", async ({
    page,
    seed,
    testUser,
  }) => {
    const design = await seed.folder({ name: "Design", slug: "design", emoji: "🎨", isPublic: true });
    await seed.link({ url: "https://a.example", title: "Alpha", folderId: design });
    await page.goto(`/@${testUser.username}/design`);
    const imageUrl = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(imageUrl).toContain(`/u/${testUser.username}/design/opengraph-image`);
    await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute(
      "content",
      `Design: 1 link, shared by @${testUser.username} on Purl`,
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      "content",
      "summary_large_image",
    );

    const path = new URL(imageUrl!).pathname + new URL(imageUrl!).search;
    const image = await page.request.get(path);
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toBe("image/png");
    expect((await image.body()).byteLength).toBeGreaterThan(1000);

    await setFolderPublic(design, false);
    expect((await page.request.get(path)).status()).toBe(404);
  });

  test("a private or missing folder is a 404, and so is an unknown user", async ({
    page,
    seed,
    testUser,
  }) => {
    await seed.folder({ name: "Hidden", slug: "hidden" });
    expect((await page.goto(`/@${testUser.username}/hidden`))?.status()).toBe(404);
    expect((await page.goto(`/@${testUser.username}/nope`))?.status()).toBe(404);
    expect((await page.goto(`/@no-such-user-xyz/hidden`))?.status()).toBe(404);
  });

  test("a public folder serves an Atom feed, linked from its page", async ({
    page,
    seed,
    testUser,
  }) => {
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    await seed.link({ url: "https://a.example/one", title: "Tom & Jerry <3", folderId: design });
    await seed.link({ url: "https://b.example/two", title: "Second", folderId: design });

    const path = `/@${testUser.username}/design/feed.xml`;
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("application/atom+xml");
    const text = await response.text();

    await page.goto(`/@${testUser.username}/design`);
    const parsed = await page.evaluate((xml) => {
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      const entries = Array.from(doc.getElementsByTagName("entry"));
      return {
        parserError: doc.getElementsByTagName("parsererror").length,
        entryCount: entries.length,
        feedId: doc.querySelector("feed > id")?.textContent ?? null,
        titles: entries.map((entry) => entry.querySelector("title")?.textContent ?? null),
        hrefs: entries.map(
          (entry) => entry.querySelector('link[rel="alternate"]')?.getAttribute("href") ?? null,
        ),
      };
    }, text);
    expect(parsed.parserError).toBe(0);
    expect(parsed.entryCount).toBe(2);
    expect(parsed.feedId).toMatch(new RegExp(`/@${testUser.username}/design$`));
    expect(parsed.titles).toContain("Tom & Jerry <3");
    expect(parsed.hrefs).toContain("https://a.example/one");
    expect(parsed.hrefs).toContain("https://b.example/two");

    await expect(
      page.locator('link[rel="alternate"][type="application/atom+xml"]'),
    ).toHaveAttribute("href", new RegExp(`/@${testUser.username}/design/feed\\.xml$`));
  });

  test("an empty public folder's feed has no entries; private and unknown are 404", async ({
    page,
    seed,
    testUser,
  }) => {
    await seed.folder({ name: "Empty", slug: "empty", isPublic: true });
    await seed.folder({ name: "Hidden", slug: "hidden" });

    const empty = await page.request.get(`/@${testUser.username}/empty/feed.xml`);
    expect(empty.status()).toBe(200);
    const text = await empty.text();
    await page.goto("/");
    const counts = await page.evaluate((xml) => {
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      return {
        parserError: doc.getElementsByTagName("parsererror").length,
        entries: doc.getElementsByTagName("entry").length,
      };
    }, text);
    expect(counts).toEqual({ parserError: 0, entries: 0 });

    expect((await page.request.get(`/@${testUser.username}/hidden/feed.xml`)).status()).toBe(404);
    expect((await page.request.get(`/@${testUser.username}/nope/feed.xml`)).status()).toBe(404);
  });

  test("the feed path is case-insensitive", async ({ page, seed, testUser }) => {
    await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    const response = await page.request.get(
      `/@${testUser.username.toUpperCase()}/Design/feed.xml`,
    );
    expect(response.status()).toBe(200);
  });

  test("a renamed slug's feed redirects (308) to the current feed on the public host", async ({
    page,
    seed,
    testUser,
  }) => {
    const folderId = await seed.folder({ name: "New", slug: "new", isPublic: true });
    await pool.query(
      `INSERT INTO folder_slug_redirects (id, "userId", slug, "folderId") VALUES ($1, $2, $3, $4)`,
      [`e2e-${folderId}`, testUser.id, "old", folderId],
    );
    const response = await page.request.get(`/@${testUser.username}/old/feed.xml`, {
      maxRedirects: 0,
    });
    expect(response.status()).toBe(308);
    expect(response.headers()["location"]).toMatch(
      new RegExp(`^https?://[^/]+/@${testUser.username}/new/feed\\.xml$`),
    );
  });

  test("/u/... redirects to the /@ URL, and load more is public", async ({
    page,
    seed,
    testUser,
  }) => {
    const reading = await seed.folder({ name: "Reading", slug: "reading", isPublic: true });
    await seed.link({ url: "https://a.example", title: "Alpha", folderId: reading });

    await page.goto(`/u/${testUser.username}/reading`);
    await expect(page).toHaveURL(new RegExp(`/@${testUser.username}/reading$`));

    const more = await page.request.get(
      `/api/public/folders/${testUser.username}/reading`,
    );
    expect(more.status()).toBe(200);
    const body = (await more.json()) as { links: { title: string }[]; nextCursor: string | null };
    expect(body.links.map((link) => link.title)).toEqual(["Alpha"]);
    // Only public fields.
    expect(Object.keys(body.links[0]).sort()).toEqual(
      [
        "contentType",
        "createdAt",
        "description",
        "domain",
        "duration",
        "embed",
        "favicon",
        "height",
        "id",
        "mimeType",
        "thumbnail",
        "title",
        "upload",
        "url",
        "width",
      ].sort(),
    );
    // An upload's storage key and size never leave the server.
    expect(body.links[0]).not.toHaveProperty("fileKey");
    expect(body.links[0]).not.toHaveProperty("fileSize");
  });

  test("a visitor's switch is remembered for that folder only", async ({ page, seed, testUser }) => {
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    const notes = await seed.folder({ name: "Notes", slug: "notes", isPublic: true, view: "GRID" });
    await seed.link({ url: "https://d.example", title: "Design link", folderId: design });
    await seed.link({ url: "https://n.example", title: "Notes link", folderId: notes });
    const cards = page.locator('[data-cy="link-card"]');
    const rows = page.locator('[data-cy="link-item"]');

    await page.goto(`/@${testUser.username}/design`);
    await waitForHydration(page, '[data-cy="link-card"]');
    await page.getByRole("button", { name: "List view" }).click();
    await expect(rows).toHaveCount(1);

    // Notes still opens in the owner's grid.
    await page.goto(`/@${testUser.username}/notes`);
    await expect(cards).toHaveCount(1);
    // Design opens in the visitor's list, straight from the server.
    await page.goto(`/@${testUser.username}/design`);
    await expect(rows).toHaveCount(1);

    // Back to the owner's view: the choice is forgotten.
    await waitForHydration(page, '[data-cy="link-item"]');
    await page.getByRole("button", { name: "Grid view" }).click();
    await expect(cards).toHaveCount(1);
    const cookie = (await page.context().cookies()).find((c) => c.name === "purl-shared-views");
    expect(cookie?.value ?? "").not.toContain(design);
  });

  test("a folder that follows Home opens in the owner's account view", async ({ page, seed, testUser }) => {
    const design = await seed.folder({ name: "Design", slug: "design", isPublic: true });
    await seed.link({ url: "https://d.example", title: "Design link", folderId: design });
    // The fixtures reset the account to list.
    await page.goto(`/@${testUser.username}/design`);
    await expect(page.locator('[data-cy="link-item"]')).toHaveCount(1);
    await setAccountView(testUser.id, "GRID");
    await page.reload();
    await expect(page.locator('[data-cy="link-card"]')).toHaveCount(1);
  });
});

test.describe("Shared folders, managed by the owner", () => {
  test("sharing, renaming (old URL redirects) and unsharing", async ({ page, seed, testUser }) => {
    const id = await seed.folder({ name: "Design", slug: "design" });
    const visitor = await page.context().browser()!.newContext();
    const visit = (path: string) => visitor.request.get(path, { maxRedirects: 0 });

    try {
      expect((await visit(`/@${testUser.username}/design`)).status()).toBe(404);

      const share = await page.request.patch(`/api/folders/${id}`, { data: { isPublic: true } });
      expect(share.status()).toBe(200);
      expect((await share.json()).isPublic).toBe(true);
      expect((await visit(`/@${testUser.username}/design`)).status()).toBe(200);
      // The preview image's URL, as an app would have stored it when the
      // link was first shared.
      const sharedPage = await visitor.newPage();
      await sharedPage.goto(`/@${testUser.username}/design`);
      const imageUrl = new URL(
        (await sharedPage.locator('meta[property="og:image"]').getAttribute("content"))!,
      );
      const oldImage = imageUrl.pathname + imageUrl.search;
      await sharedPage.close();

      // Rename: the slug changes, and the old URL redirects to the new one.
      const rename = await page.request.patch(`/api/folders/${id}`, {
        data: { name: "Design Engineering" },
      });
      expect((await rename.json()).slug).toBe("design-engineering");
      const old = await visit(`/@${testUser.username}/design`);
      expect(old.status()).toBe(308);
      expect(old.headers().location).toContain(`/@${testUser.username}/design-engineering`);
      // The old preview image still draws (the folder as it is now).
      const image = await visit(oldImage);
      expect(image.status()).toBe(200);
      expect(image.headers()["content-type"]).toBe("image/png");

      // Private again: both URLs 404, and so does the old preview image.
      await page.request.patch(`/api/folders/${id}`, { data: { isPublic: false } });
      expect((await visit(`/@${testUser.username}/design-engineering`)).status()).toBe(404);
      expect((await visit(`/@${testUser.username}/design`)).status()).toBe(404);
      expect((await visit(oldImage)).status()).toBe(404);
    } finally {
      await visitor.close();
    }
  });

  test("changing your username keeps old shared URLs working", async ({ page, seed, testUser }) => {
    await seed.folder({ name: "Design", slug: "design", isPublic: true, view: "GRID" });
    const original = testUser.username;
    const renamed = `${original}-new`;
    const visitor = await page.context().browser()!.newContext();

    try {
      const change = await page.request.patch("/api/user/username", {
        data: { username: renamed },
      });
      expect(change.status()).toBe(200);

      const old = await visitor.request.get(`/@${original}/design`, { maxRedirects: 0 });
      expect(old.status()).toBe(308);
      expect(old.headers().location).toContain(`/@${renamed}/design`);
      expect((await visitor.request.get(`/@${renamed}/design`)).status()).toBe(200);
    } finally {
      // The worker's other tests use the original username.
      await page.request.patch("/api/user/username", { data: { username: original } });
      await visitor.close();
    }
  });
});

test.describe("Share popover", () => {
  test("the Public switch shares the folder and the link copies", async ({
    page,
    seed,
    testUser,
  }, testInfo) => {
    await seed.folder({ name: "Design", slug: "design" });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    await page.goto("/folders/design");
    const share = page.getByRole("button", { name: "Share" });
    await waitForHydration(page, 'button[aria-label^="Folder:"]');
    await share.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Visibility")).toBeVisible();
    await expect(dialog.getByText(`/@${testUser.username}/design`)).toBeVisible();
    const copy = dialog.getByRole("button", { name: "Copy link" });
    await expect(copy).toBeDisabled();
    if (process.env.SHARE_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.SHARE_SCREENSHOTS}/${testInfo.project.name}-private.png` });
    }

    const visitor = await page.context().browser()!.newContext();
    try {
      // While sharing is still saving, the switch shows on but Copy waits
      // for the server.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route("**/api/folders/*", async (route) => {
        if (route.request().method() === "PATCH") await held;
        await route.continue();
      });
      await dialog.getByRole("switch", { name: "Public" }).click();
      await expect(dialog.getByRole("switch", { name: "Public" })).toBeChecked();
      await expect(copy).toBeDisabled();
      release();
      await expect(copy).toBeEnabled();
      await expect(page.getByRole("button", { name: "Public, sharing settings" })).toBeVisible();
      // The switch is its own confirmation: no toast.
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
      await expect
        .poll(async () => (await visitor.request.get(`/@${testUser.username}/design`)).status())
        .toBe(200);
      if (process.env.SHARE_SCREENSHOTS) {
        await page.screenshot({ path: `${process.env.SHARE_SCREENSHOTS}/${testInfo.project.name}-public.png` });
      }

      await copy.click();
      await expect(dialog.getByRole("button", { name: "Link copied" })).toBeVisible();

      await dialog.getByRole("switch", { name: "Public" }).click();
      await expect(dialog.getByRole("switch", { name: "Public" })).not.toBeChecked();
      await expect
        .poll(async () => (await visitor.request.get(`/@${testUser.username}/design`)).status())
        .toBe(404);
    } finally {
      await visitor.close();
    }
  });
  test("the Default view row sets only what visitors see, not the owner's view", async ({ page, seed, testUser }) => {
    const design = await seed.folder({ name: "Design", slug: "design" });
    await seed.link({ url: "https://d.example", title: "Design link", folderId: design });
    await page.goto("/folders/design");
    await waitForHydration(page, 'button[aria-label^="Folder:"]');
    await page.getByRole("button", { name: "Share" }).click();
    const row = page.getByRole("dialog").locator('[data-cy="share-view"]');
    await expect(row).toContainText("Default view");
    // Follows the owner's view until one is picked.
    await expect(row.getByRole("button", { name: "List view" })).toHaveAttribute("aria-pressed", "true");

    const saved = page.waitForResponse(
      (res) => res.url().endsWith(`/api/folders/${design}`) && res.request().method() === "PATCH",
    );
    await row.getByRole("button", { name: "Grid view" }).click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).toEqual({ sharedView: "grid" });
    await expect(row.getByRole("button", { name: "Grid view" })).toHaveAttribute("aria-pressed", "true");
    // The owner's page stays a list.
    await expect(page.locator('[data-cy="link-item"]')).toHaveCount(1);
    await expect(page.locator('[data-cy="link-card"]')).toHaveCount(0);
    await page.keyboard.press("Escape");

    // The header's switch still shows the owner's view.
    await expect(headerViewButton(page, "List")).toHaveAttribute("aria-pressed", "true");

    // A visitor gets the grid in the server's HTML once it's shared.
    await setFolderPublic(design, true);
    const visitor = await page.context().browser()!.newContext();
    try {
      const html = await (await visitor.request.get(`/@${testUser.username}/design`)).text();
      expect(html).toContain('data-cy="link-card"');
      expect(html).not.toContain('data-cy="link-item"');
    } finally {
      await visitor.close();
    }

    // Switching the owner's view from the header leaves the shared view alone.
    await headerViewButton(page, "Grid").click();
    await headerViewButton(page, "List").click();
    await page.getByRole("button", { name: "Public, sharing settings" }).click();
    await expect(row.getByRole("button", { name: "Grid view" })).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("The header's Share button", () => {
  for (const isPublic of [false, true]) {
    const name = isPublic ? "Public, sharing settings" : "Share";

    test(`${isPublic ? "public" : "private"}: an icon-only 32px square at every width`, async ({
      page,
      seed,
    }) => {
      await seed.folder({ name: "Design", slug: "design", isPublic });

      for (const width of [1280, 1023, 375]) {
        await page.setViewportSize({ width, height: 800 });
        if (width === 1280) await page.goto("/folders/design");
        const button = page.getByRole("button", { name, exact: true });
        // innerText: only what's rendered. No label, just the icon.
        await expect(button).toHaveText("", { useInnerText: true });
        const box = (await button.boundingBox())!;
        expect(Math.round(box.width)).toBe(32);
        expect(Math.round(box.height)).toBe(32);
      }
    });
  }
});
