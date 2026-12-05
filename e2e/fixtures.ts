import { test as base, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { sessionCookies } from "./support/auth";
import {
  createTestUser,
  deleteTestUser,
  resetTestUserData,
  seedFolder,
  seedIdea,
  seedLink,
  type TestUser,
} from "./support/db";

type WorkerFixtures = {
  /**
   * One `@purl.test` user per worker, project and run, so tests running in
   * parallel, in both browsers, or in two runs against the same database
   * never share data. Deleted at the end.
   */
  testUser: TestUser;
};

type TestFixtures = {
  /** Whether the test's browser context is signed in as `testUser` (default true). */
  signedIn: boolean;
  /** Seeding helpers bound to `testUser`. */
  seed: {
    link: (link: Parameters<typeof seedLink>[1]) => Promise<string>;
    idea: (idea: Parameters<typeof seedIdea>[1]) => Promise<string>;
    folder: (folder: {
      name: string;
      slug: string;
      emoji?: string;
      description?: string;
      isPublic?: boolean;
      view?: "LIST" | "GRID" | null;
    }) => Promise<string>;
  };
};

// Fixture callbacks name Playwright's `use` argument `provide`, so the
// React-hooks lint rule doesn't mistake it for React's `use` hook.
export const test = base.extend<TestFixtures, WorkerFixtures>({
  testUser: [
    async ({}, provide, workerInfo) => {
      const tag = `${workerInfo.project.name}-w${workerInfo.parallelIndex}`;
      const run = randomUUID().slice(0, 8);
      const user = await createTestUser(
        `e2e-${tag}-${run}@purl.test`,
        `E2E ${tag}`,
      );
      try {
        await assertAppSharesTestConfig(user.id, workerInfo.project.use.baseURL!);
        await provide(user);
      } finally {
        await deleteTestUser(user.id);
      }
    },
    { scope: "worker" },
  ],

  signedIn: [true, { option: true }],

  // Every test starts with no links or folders, signed in unless the test
  // opts out with `test.use({ signedIn: false })`.
  context: async ({ context, testUser, signedIn, baseURL }, provide) => {
    await resetTestUserData(testUser.id);
    // The dev server's Next.js badge sits bottom-left, over the New idea
    // button on phones, and takes its taps.
    await context.addInitScript(() => {
      const hide = () => {
        const style = document.createElement("style");
        style.textContent = "nextjs-portal { display: none !important; }";
        document.head.append(style);
      };
      if (document.head) hide();
      else document.addEventListener("DOMContentLoaded", hide);
    });
    if (signedIn) {
      await context.addCookies(await sessionCookies(testUser.id, baseURL!));
    }
    await provide(context);
  },

  seed: async ({ testUser }, provide) => {
    await provide({
      link: (link) => seedLink(testUser.id, link),
      idea: (idea) => seedIdea(testUser.id, idea),
      folder: (folder) => seedFolder(testUser.id, folder),
    });
  },
});

export { expect };

/**
 * Fails fast when the app under test (possibly a reused `pnpm dev`) doesn't
 * share this run's database and auth secret: it must accept a cookie minted
 * here as this user, which needs both the same secret (signature) and the
 * same database (session row).
 */
async function assertAppSharesTestConfig(
  userId: string,
  baseURL: string,
): Promise<void> {
  const cookies = await sessionCookies(userId, baseURL);
  const response = await fetch(new URL("/api/auth/get-session", baseURL), {
    headers: {
      cookie: cookies.map(({ name, value }) => `${name}=${value}`).join("; "),
    },
  });
  const session = (await response.json().catch(() => null)) as {
    user?: { id?: string };
  } | null;
  if (session?.user?.id !== userId) {
    throw new Error(
      `The app at ${baseURL} doesn't accept test sessions: it isn't using this ` +
        "run's DATABASE_URL and BETTER_AUTH_SECRET (from .env/.env.local). " +
        "Restart `pnpm dev` with them, or stop it and let Playwright start one.",
    );
  }
}

/**
 * Waits until React has hydrated the element `selector` matches. Pages are
 * server-rendered, so controls exist (and Playwright considers them
 * actionable) before React attaches their handlers; on a cold dev server a
 * click in that gap does nothing. React adds `__reactFiber…` keys to an
 * element when it hydrates it.
 */
export async function waitForHydration(page: Page, selector: string): Promise<void> {
  await page.waitForFunction(
    (sel) => {
      const element = document.querySelector(sel);
      return (
        !!element &&
        Object.keys(element).some((key) => key.startsWith("__reactFiber"))
      );
    },
    selector,
  );
}

/**
 * Switches Home and folders to `view` from the user menu's Layout group,
 * then closes the menu. Waits for the account to save it unless `save` is
 * false (the landing demo keeps it local). `tap` for touch-screen tests.
 */
export async function chooseView(
  page: Page,
  view: "List" | "Grid",
  { save = true, tap = false }: { save?: boolean; tap?: boolean } = {},
): Promise<void> {
  await waitForHydration(page, 'button[aria-label="Account menu"]');
  const press = (locator: ReturnType<Page["getByRole"]>) =>
    tap ? locator.tap() : locator.click();
  await press(page.getByRole("button", { name: "Account menu" }));
  const saved = save
    ? page.waitForResponse(
        // Home saves the account's view; a folder page saves that folder's.
        (res) =>
          res.request().method() === "PATCH" &&
          (res.url().endsWith("/api/user/layout") || /\/api\/folders\/[^/]+$/.test(res.url())),
      )
    : null;
  await press(page.getByRole("menuitemradio", { name: view }));
  if (saved) expect((await saved).ok()).toBe(true);
  await page.keyboard.press("Escape");
  // The menu holds the page's scroll lock until its close animation ends, and
  // single-key shortcuts are ignored until then (isOverlayOpen).
  await expect(page.locator("body")).not.toHaveAttribute("data-scroll-locked", /.*/);
}
