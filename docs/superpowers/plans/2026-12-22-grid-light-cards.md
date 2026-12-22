# Light Grid Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner's grid scrolls at 50 fps or more on a phone with 850 cards loaded, with every loaded card still reachable by Find on Page, Tab and VoiceOver.

**Architecture:** `LinkCard` keeps its frame and opener on the page always, and mounts its expensive content (`LinkCardBody`) only while the card has a reason to be full. A far card shows plain text at its last exact height. The decision is a pure function; one shared `ResizeObserver` measures the cards.

**Tech Stack:** Next.js 16, React 19, Tailwind, Vitest (node environment, no DOM), Playwright (Chromium and WebKit).

**Spec:** `docs/superpowers/specs/2026-12-22-grid-light-cards-design.md`

## Global Constraints

- **Start only once PR 323 is merged.** Then `git merge origin/develop` into `feat/grid-light-cards`. `src/hooks/use-near-screen.ts` must exist.
- Owner's grid only. The list, `SharedLinkCard` and the landing demo behave as before.
- Near means within one screen (`useNearScreen`, unchanged). A size counts once it has held for **300 ms**.
- Heights come from `borderBoxSize`, never `offsetHeight` or a rounded value.
- The opener (`<a>`, `MediaOpenButton`, `AudioOpenButton`) is the same DOM element in both states.
- Tests use synthetic links and the local database only. Benchmarks use a separate local `purl_perf` database and ports 3200–3299.
- Before each code commit: `bash scripts/check.sh` exits 0, and the `verify` skill has been run. Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
- Don't push or open a PR until the user asks.

## Review Focus

1. **A live reload while scrolled far down** (every link object is new): light cards stay light and nothing jumps. Pinned in Tasks 1 and 4.
2. **A title edited elsewhere while its card is light, with the new title the same height:** the card fills in, is measured again and goes light. It must not stay full for good because no resize fired. Pinned in Tasks 1 and 4.
3. **The menu or its Edit dialog open while the page scrolls or resizes:** it stays open and keeps what was typed. Pinned in Task 4.
4. **A link moved to a folder, then scrolled away and back:** the badge doesn't play its arrival again. Pinned in Task 3.
5. **Escape from the viewer onto a far pearl under reduced motion:** its card is full and focused, with nothing left hidden. Pinned in Task 4.

---

### Task 1: The full-or-light decision and card measuring

**Files:**
- Create: `src/lib/card-weight.ts`, `src/lib/card-weight.test.ts`, `src/lib/card-sizes.ts`, `src/lib/card-sizes.test.ts`

**Interfaces:**
- Produces, in `card-weight.ts`:
  - `type CardReasons = { demo: boolean; near: boolean; measured: boolean; focused: boolean; menuOpen: boolean; inViewer: boolean }`
  - `isCardFull(reasons: CardReasons): boolean`
  - `cardHeightKey(link: Pick<Link, "title" | "contentType" | "embed" | "width" | "height" | "url" | "thumbnail">): string`
- Produces, in `card-sizes.ts`:
  - `CARD_SETTLE_MS = 300`
  - `watchCardSize(element: Element, watcher: { onResize: () => void; onSettled: (height: number) => void }): () => void`

- [ ] **Step 1: Write the failing tests**

  `card-weight.test.ts`, starting from `const far = { demo: false, near: false, measured: true, focused: false, menuOpen: false, inViewer: false }`:
  - `isCardFull(far)` is `false`.
  - One case each (`it.each`) for `demo`, `near`, `focused`, `menuOpen`, `inViewer` set to `true`, and for `measured: false`: `true`.
  - `cardHeightKey` is equal for two separate objects with the same values, and for links that differ only in `id` or `description`. It differs when any one of the seven fields changes. `{ title: "a", url: "b" }` and `{ title: "ab", url: "" }` give different keys.

  `card-sizes.test.ts`, with `vi.useFakeTimers()` and a fake `ResizeObserver` stubbed on `globalThis` that records `observe`/`unobserve` and can deliver entries:
  - An entry of `borderBoxSize: [{ blockSize: 201.25, inlineSize: 180 }]` calls `onResize` at once. `onSettled` isn't called at 299 ms, and is called with `201.25` at 300 ms.
  - A second entry at 200 ms restarts the wait: nothing at 300 ms, one `onSettled` with the newer height at 500 ms.
  - Two cards resized together settle in the same timer callback.
  - After the returned stop function, neither callback runs again, even with a wait pending.
  - Watching the same element again after stopping calls `observe` again (so a card with an unchanged size reports anew).

- [ ] **Step 2: Run** `pnpm vitest run src/lib/card-weight.test.ts src/lib/card-sizes.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement both files.** `cardHeightKey` uses `JSON.stringify` of the seven values in order. `card-sizes.ts` creates its one observer on first use (never at import: the server imports it too) and runs every settled callback in one task, so React batches the renders.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: decide when a grid card can go light`

### Task 2: Media of unknown size remembers its ratio

**Files:**
- Create: `src/lib/media-ratios.ts`, `src/lib/media-ratios.test.ts`
- Modify: `src/components/media-card-face.tsx` (`ImageFaceImg`, `VideoFace`)

**Interfaces:**
- Produces: `rememberMediaRatio(src: string, ratio: string): void`, `rememberedMediaRatio(src: string | null): string | null`

- [ ] **Step 1: Write the failing test:** an unknown src and `null` give `null`; a remembered src gives its ratio; a second `rememberMediaRatio` for the same src wins; another src stays `null`.
- [ ] **Step 2: Run** `pnpm vitest run src/lib/media-ratios.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** with a module-level `Map`. In both faces, `natural` starts from `rememberedMediaRatio(src)` and is remembered wherever `setNatural` is called today. Those calls are in load handlers, so the server's map stays empty: it must, since it is shared between users.
- [ ] **Step 4: Run** the unit test, then `pnpm test:e2e e2e/media-links.spec.ts`. Expected: PASS in both browsers.
- [ ] **Step 5: Commit** `feat: remember the ratio of media with no stored size`

### Task 3: Split `LinkCard` from its body

No change in behaviour. The existing specs are the test.

**Files:**
- Create: `src/components/link-card-body.tsx`
- Modify: `src/components/link-card.tsx`

**Interfaces:**
- Produces:

```ts
export function LinkCardBody(props: {
  link: Link;
  eagerThumbnail: boolean;
  demo: boolean;
  selecting: boolean;
  selected: boolean;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  /** Deletes the card and keeps keyboard focus in the grid. */
  onDelete: (opts: { byKeyboard: boolean }) => void;
  consumeLongPress: () => boolean;
  /** A touch tap that selects, with its tick. */
  onTapSelect: (tap: { shiftKey: boolean }) => void;
}): ReactNode;
```

- [ ] **Step 1: Run the baseline:** `pnpm test:e2e e2e/{owner-grid,haptics,embeds,media-links,media-viewer,landing-demo}.spec.ts`. Expected: PASS. Note the counts.
- [ ] **Step 2: Move into `LinkCardBody`:** the content (`AudioPlayer` or `LinkCardContent`), the badge, the checkbox, the menu and both haptic targets, in their current order. `cornerTapOff` and `useFolderBadgeArrival` move with them. That hook reports no arrival on a component's first render, so a body mounted again won't replay the badge.
- [ ] **Step 3: Keep in `LinkCard`:** the frame, the three openers, the long-press, `menuOpen`, the delete and leaving states, `anchorRef`, and `FolderTagLabel` (the opener's description points at it). `LinkCard` stays `React.memo`.
- [ ] **Step 4: Run** the Step 1 command again. Expected: PASS with the same counts.
- [ ] **Step 5: Commit** `refactor: split the grid card's body from its frame and opener`

### Task 4: Light cards

**Files:**
- Create: `src/hooks/use-card-weight.ts`, `src/components/link-card-light.tsx`, `e2e/grid-light-cards.spec.ts`
- Modify: `src/components/link-card.tsx`, `e2e/haptics.spec.ts` (the cards' "near the screen" test)

**Interfaces:**
- Consumes: Tasks 1 to 3, `useNearScreen(ref): boolean`, `useIsMediaOpen(id): boolean`.
- Produces:
  - `useCardWeight(ref: RefObject<HTMLElement | null>, link: Link, pins: { demo: boolean; focused: boolean; menuOpen: boolean }): { full: boolean; height: number | null }`. `height` is set only while light.
  - `LinkCardLight({ link }: { link: Link })`
  - `data-light` on the card's frame while it is light.

- [ ] **Step 1: Write the failing e2e tests.** Viewport 390×844, the grid view, 60 or more seeded links, one test per line:
  - *Far cards are light:* after loading all 60 and scrolling to the end, the first card has `data-light`, no `img`, `[role=checkbox]` or `[data-card-menu]`, and the last card isn't light. Back at the top, the first card is full. Every card's `offsetTop` and the list's `scrollHeight` are the same before and after.
  - *Text and link:* a light page card contains its title and domain, and its opener has the `href` and the name `<title> (opens in new tab)`. A light image card's `textContent` is empty.
  - *Focus:* keep a handle to a light card's opener, call `focus()` on it, and expect the card to fill in while `document.activeElement` is still that handle.
  - *Audio:* play a WAV (`silentWav(60)`, routed as in `media-links.spec.ts`), scroll until its card is light, and expect the page's `<audio>` to be playing. Pause it at more than 0 s, go far and back, and expect the same `currentTime`.
  - *Viewer:* with images only as the 1st and 60th links, open the first, press `ArrowRight` once to reach the far one, then `Escape`. That pearl's `[data-pearl-button]` has focus, its card is full, and its face isn't `visibility: hidden`. Repeat with `reducedMotion: "reduce"`.
  - *Selection:* a selected card scrolled far and back is still selected. Select all then counts all 60. Clicking a light card's opener with `dispatchEvent("click")` while selecting unselects it and opens no tab.
  - *Width:* scrolled to the middle, change the viewport to 844×390. Once settled, no two cards' boxes overlap, `main.scrollTop` is above 0, and far cards are light again.
  - *Live reload:* scrolled to the end, reload the list by coming back after 31 s (`setVisibility` and `page.clock`, as in `return-refresh.spec.ts`; advance the clock past 300 ms where a card has to settle). A `MutationObserver` on the first card's `data-light` records no change, and `main.scrollTop` stays the same.
  - *Same-height edit:* change the light first card's title in the database to one of the same length, reload the list the same way, and expect the card to become light again with the new title.
  - *Menu and dialog:* open a near card's menu, then its Edit dialog, type a title, and set `main.scrollTop` to the end. The dialog is still open with the typed text.
  - *Delete:* deleting the last full card from the keyboard moves focus to the next card's opener.
  - *Unknown image size:* an image with no stored size (the app's `icon.png`, 1:1) has the same height after going far and back, sampled on every frame while it fills in.
- [ ] **Step 2: Run** `pnpm test:e2e e2e/grid-light-cards.spec.ts --project=chromium`. Expected: the tests that need `data-light` FAIL because no card has it.
- [ ] **Step 3: Implement `useCardWeight`.**
  - Holds `measured: { height: number; key: string } | null`. `onResize` clears it, `onSettled` stores the height with the current `cardHeightKey(link)`.
  - `isCardFull` gets `measured: measured?.key === cardHeightKey(link)`, so a changed link is full in that same render.
  - The effect that calls `watchCardSize` depends on the key, so a changed link is observed again and reports a size even when its height didn't change.
  - `inViewer` is `useIsMediaOpen(link.id)`, held for 1,200 ms after it turns false: `MediaAnchor` can take 1,000 ms to lower a face after the morph back.
- [ ] **Step 4: Implement `LinkCardLight`:** `aria-hidden` and `pointer-events-none`, with `link.title` and `linkSecondLine(link)` as text. Render nothing for `image` and `video` (`linkKind`). No images, icons or effects.
- [ ] **Step 5: Wire up `LinkCard`.**
  - The frame gets the ref, `data-light`, and `style={{ height }}` while light.
  - `focused` comes from `onFocus`/`onBlur` on the frame. React sends focus from the menu and dialog portals there too.
  - The openers' `aria-hidden` and `tabIndex={-1}` apply only while `selecting && full`.
  - Keep each opener at the same place in the tree in both states, with the body or the light text after it.
- [ ] **Step 6: Update the haptics test:** a far card now has no checkbox, so find it by its opener's name, and expect `[data-haptic-target]` to have count 0 there instead of 1.
- [ ] **Step 7: Run** `pnpm test:e2e e2e/grid-light-cards.spec.ts e2e/haptics.spec.ts`. Expected: PASS in both browsers.
- [ ] **Step 8: Run** the Task 3 baseline specs plus `e2e/{bulk-selection,uploads,shared-folders,worst-case,return-refresh,layout-shift,motion,paste-many}.spec.ts`. Expected: PASS. A spec that fails only because it expects a far card to be full may change; name it in the commit message.
- [ ] **Step 9: Commit** `perf: keep only the grid cards near the screen fully drawn`

### Task 5: Measure, document, verify

**Files:**
- Modify: `docs/agents/links-and-folders.md` (the "View mode" and "Haptics" entries)

- [ ] **Step 1: Measure** with the shared `perf-bench` scripts (its `README.md` has the setup), `develop` against this branch, each run twice:

  | Run | Must be |
  |---|---|
  | Safari, `grid=1&bench=850&settle=4000&steady=1` | 50 fps or more |
  | Safari, `grid=1&bench=850&settle=4000` | 50 fps or more |
  | Chromium, `flow.mjs <port> grid 4 850` | no slower than `develop` |
  | Chromium, `quick.mjs <port> grid 4 990 none`, `enter` `inp` | under 200 ms |

  **If one misses, stop and show the user the numbers.** Don't tune past the spec.
- [ ] **Step 2: Clean up:** stop the servers, drop `purl_perf`, delete the scratch copies, and add the results to the `perf-bench` README.
- [ ] **Step 3: Check by hand** in the browser preview at phone width: a fast flick, and scrolling back to cards with thumbnails (no flash). Ask the user to try VoiceOver and Find on Page in Safari on a Mac, since the tests can't.
- [ ] **Step 4: Document** light cards in `links-and-folders.md`: when a card is full, why the opener never changes, and why heights must be exact.
- [ ] **Step 5: Run** `bash scripts/check.sh` and the whole e2e suite. Expected: PASS, apart from the four `static-pages.spec.ts` tests (FAQ and Moving from Pocket) that already fail on `develop`. Confirm that on `develop` if they still fail.
- [ ] **Step 6: Commit** `docs: light grid cards`
- [ ] **Step 7: Hand over:** list what still needs a real iPhone before release: a fast flick, rotation, VoiceOver, Find on Page and the haptic tick.
