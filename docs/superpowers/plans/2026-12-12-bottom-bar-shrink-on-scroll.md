# Bottom bar: shrink on scroll Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On Home and folder pages, the bottom bar (search field + New idea button) shrinks to a centred "Search" pill while you scroll down, comes back on scroll up, and floats without its band of page color.

**Architecture:** A pure rule (`nextCompact`, `src/lib/bottom-bar-compact.ts`) turns scroll samples into `compact` true/false. A hook (`useCompactBar`, `src/hooks/use-compact-bar.ts`) feeds it the page's scroll container (`<main>`), applies the "never compact" conditions, and is called once in `HomeShell`, which passes `compact` to `LinkOmnibox` and `NewIdeaButton`. Both draw the compact state with CSS transitions keyed on `data-compact`.

**Tech Stack:** Next.js App Router, React 19, Tailwind v4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-12-bottom-bar-shrink-on-scroll-design.md`

## Global Constraints

- Shrinking 240ms, expanding 180ms, both `var(--ease-out-strong)` (Tailwind `ease-out-strong`).
- Going compact: downward travel ≥ 24px since the last change of direction, with the scroll position > 64px from the top.
- Back to full: upward travel ≥ 8px, position ≤ 64px from the top, within 8px of the end, or focus entering the bar.
- Never compact: focus inside the bar, the field holds text, links are selected, the idea fan is open, `html[data-keyboard-open]`, the list doesn't scroll, or reduced motion.
- Expanding because focus came from the keyboard (`/`, ⌘K, Tab) is instant; from a tap it animates.
- Compact pill: 36px tall (`h-9`), `7.75rem` wide, `18px` radius (half its height: a `rounded-full` radius would interpolate badly), centred (no `OMNIBOX_IDEA_ROOM` shift), 4px lower; placeholder "Search"; Add files hidden.
- New idea button while compact: `opacity-0 scale-90`, no taps, out of the Tab order (`inert`).
- Only transform-like properties plus the field's `width`, `height`, `border-radius` animate (the spec accepts width/height on this one fixed element; check it holds 60fps on an iPhone in Task 2's last step).
- Assistive tech sees no difference: same field, same `aria-label`, same Tab order.
- The band (`BOTTOM_BAR_BAND`) leaves `LinkOmnibox`; `SharedFolderFooter` keeps it.
- Work on `feat/bottom-bar-shrink-on-scroll`, never `develop`; every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Out of scope: the top header, the shared folder page, Ideas pages, the page skeleton (stays full size).

## Review Focus

- **iOS rubber-banding / momentum past the ends:** negative or past-max `scrollTop` must not flip the state. Pinned in Task 1 (`clamps overscroll`).
- **Content shorter than the screen, or a list that shrinks (a search narrowing it) while compact:** the bar must be full. Pinned in Task 1 (`max <= 0 is full`) and Task 2 (the hook re-checks on `blocked` changes and on resize).
- **Typing then clearing the field while scrolled:** clearing must not snap the bar compact without a new scroll. Pinned in Task 2 (`clearing the field doesn't shrink the bar until the next scroll down`).
- **Pressing `/` while compact:** focus lands in the field and the bar is full at once. Pinned in Task 2 (`/ expands at once`).
- **Selecting a link while compact:** the bar returns to full so the selection bar (which sits a fixed distance above it) lines up. Pinned in Task 2 (`selecting brings the bar back`).

---

### Task 1: The scroll rule

**Files:**
- Create: `src/lib/bottom-bar-compact.ts`
- Test: `src/lib/bottom-bar-compact.test.ts`

**Interfaces:**
- Produces:
  - `export const COMPACT_RULES = { top: 64, end: 8, down: 24, up: 8 } as const`
  - `export type CompactState = { last: number; travel: number; compact: boolean }`
  - `export const INITIAL_COMPACT: CompactState = { last: 0, travel: 0, compact: false }`
  - `export function nextCompact(state: CompactState, sample: { top: number; max: number }): CompactState` — `top` is `scrollTop`, `max` is `scrollHeight - clientHeight`.

- [ ] **Step 1: Write the failing tests** (`describe("nextCompact")`), each feeding a sequence of samples through `nextCompact` starting from `INITIAL_COMPACT` with `max: 2000` unless stated:
  - `stays full until 24px of downward travel past 64px`: from `{ ...INITIAL_COMPACT, last: 100 }`, tops `110`, `120` → false, false; `124` → true.
  - `any 8px of upward travel brings it back`: from a compact state at `last: 500`, tops `496` → true, `492` → false.
  - `direction change resets travel`: `last: 500`, tops `520` (travel 20), `515` (up 5), `535` (down 20 since the turn) → compact stays false throughout.
  - `near the top is always full`: compact state, top `60` → false, even with downward travel.
  - `the end of the list is full`: compact state, top `1995` with `max: 2000` → false.
  - `max <= 0 is full`: any top with `max: 0` → false.
  - `clamps overscroll`: `last: 0`, top `-40` then `0` → `travel` 0 and compact false; compact state at `last: 2000`, top `2060` (`max: 2000`) → false (end rule), and `last` is `2000`.

- [ ] **Step 2: Run to verify they fail**
  Run: `pnpm vitest run src/lib/bottom-bar-compact.test.ts`
  Expected: FAIL (module not found).

- [ ] **Step 3: Implement `nextCompact`** in `src/lib/bottom-bar-compact.ts` (plain module, no React). Clamp `top` to `[0, max]`; `dy = top - last`; on a sign change of `dy` vs `travel` reset `travel` to 0 before adding; `max <= 0`, `top <= top-rule` or `top >= max - end` → `compact: false`; else `travel >= down` → true, `travel <= -up` → false, else unchanged. Always return the new `last` and `travel`. A file comment says what it is for and points at the spec.

- [ ] **Step 4: Run to verify they pass**
  Run: `pnpm vitest run src/lib/bottom-bar-compact.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/lib/bottom-bar-compact.ts src/lib/bottom-bar-compact.test.ts
  git commit -m "feat: the scroll rule for the bottom bar's compact state"
  ```

### Task 2: The compact bar on Home and folder pages

**Files:**
- Create: `src/hooks/use-compact-bar.ts`
- Modify: `src/components/home-shell.tsx` (call the hook; pass props), `src/components/link-omnibox.tsx` (compact visuals, focus reporting, band removed), `src/components/new-idea-button.tsx` (step out), `src/components/omnibox-shell.ts` (compact class constants; `BOTTOM_BAR_BAND` comment now names only the shared footer)
- Test: `e2e/bottom-bar-compact.spec.ts`

**Interfaces:**
- Consumes: `nextCompact`, `INITIAL_COMPACT` (Task 1); `usePrefersReducedMotion` (`src/hooks/use-prefers-reduced-motion.ts`); `useIsSelectionActive` (`src/lib/link-selection.ts`).
- Produces:
  - `export function useCompactBar(blocked: boolean): { compact: boolean; instant: boolean; expand: (opts?: { instant?: boolean }) => void }` (client hook).
    - Listens (passive) to `scroll` on `document.querySelector("main")`, and to `resize` on `window`, sampling `{ top: scrollTop, max: scrollHeight - clientHeight }` into a ref'd `CompactState`; sets React state only when `compact` flips.
    - Forced full (and the ref reset to `{ last: current top, travel: 0, compact: false }`) when `blocked`, reduced motion, `document.activeElement?.closest("[data-bottom-bar]")`, `document.querySelector('[data-new-idea-fan="open"]')` or `document.documentElement.hasAttribute("data-keyboard-open")`. Changes of `blocked` only ever expand; they never shrink without a new scroll.
    - `expand({ instant })` sets full; with `instant`, `instant` is true for two animation frames, then false.
  - `LinkOmnibox` new props: `compact?: boolean`, `instant?: boolean`, `onFocusIn?: (fromPointer: boolean) => void`. The `<form>` gets `data-bottom-bar`, `data-compact={compact || undefined}`, `data-instant={instant || undefined}`; `onFocusIn` fires from the input's `onFocus`, `fromPointer` true when a `pointerdown` on the form preceded it.
  - `NewIdeaButton` new props: `compact?: boolean`, `instant?: boolean`. The `<Link>` gets `data-bottom-bar`, `data-compact`, `data-instant`, and `inert={compact}`.
  - `omnibox-shell.ts`: `export const OMNIBOX_COMPACT` — the field's compact classes (`data-[compact]:h-9 data-[compact]:w-[7.75rem] data-[compact]:rounded-[18px] data-[compact]:translate-x-0 data-[compact]:translate-y-1`), and `export const BAR_MOTION` — `duration-[180ms] data-[compact]:duration-[240ms] ease-out-strong data-[instant]:duration-0 motion-reduce:transition-none`.

- [ ] **Step 1: Write the failing e2e spec** `e2e/bottom-bar-compact.spec.ts` (`test.use({ colorScheme: "dark" })`; `page.emulateMedia({ reducedMotion: "no-preference" })` in `beforeEach`; seed 40 links with `seed.link`; open `/home` and `waitForHydration(page, 'form[role="search"] input')`; scroll with `page.locator("main").evaluate((el, y) => el.scrollBy(0, y), n)` in a few steps of ~100px so travel accumulates; `bar = page.locator('form[role="search"]')`):
  - `scrolling down shrinks the bar to the Search pill; scrolling up brings it back`: after scrolling 400px, `bar` has `data-compact`, the field has `placeholder` "Search", the New idea button (`[data-cy="new-idea-button"]`, when Ideas is on in `.env.e2e`) has `inert`, and the bar's box is 36px tall and centred within 1px of the viewport's centre; after `scrollBy(0, -50)`, no `data-compact` and `placeholder` "Search or paste a link".
  - `the bar floats without a band`: no band: `expect(page.locator("div[aria-hidden].fixed.inset-x-0.bottom-0")).toHaveCount(0)`.
  - `tapping the pill focuses the field and expands it`: compact, then `bar.click()` → field focused, no `data-compact`.
  - `/ expands at once`: compact, then `page.keyboard.press("/")` → field focused, no `data-compact`, `bar` carried `data-instant` on the way (a `MutationObserver` installed on the form before the key press records `data-instant` appearing; read its flag after).
  - `text in the field keeps it full; clearing the field doesn't shrink the bar until the next scroll down`: fill "a", blur, scroll 400px → no `data-compact`; clear the field, blur → still none; scroll 200px more → `data-compact`.
  - `selecting brings the bar back`: compact, then select a row via its checkbox (`linkSelection` UI, as in `e2e/bulk-selection.spec.ts`) → no `data-compact`.
  - `a short list never shrinks`: 2 links, try to scroll → no `data-compact`.
  - `reduced motion never shrinks`: `emulateMedia({ reducedMotion: "reduce" })`, reload, scroll 400px → no `data-compact`.

- [ ] **Step 2: Run to verify it fails**
  Run: `pnpm test:e2e e2e/bottom-bar-compact.spec.ts --project=chromium`
  Expected: FAIL (no `data-compact`; the band is present).

- [ ] **Step 3: Implement `useCompactBar`** in `src/hooks/use-compact-bar.ts` to the Interfaces above.

- [ ] **Step 4: Wire it in `HomeShell`**: `const { compact, instant, expand } = useCompactBar(Boolean(query) || selectionActive)` with `selectionActive = useIsSelectionActive()`; pass `compact`/`instant` to `NewIdeaButton` and `LinkOmnibox`, and `onFocusIn={(fromPointer) => expand({ instant: !fromPointer })}` to `LinkOmnibox`. `NewIdeaButton`'s own `onFocus` also expands (keyboard focus only reaches it while full, so `expand({ instant: true })`).

- [ ] **Step 5: Compact visuals.**
  - `LinkOmnibox`: delete the `BOTTOM_BAR_BAND` div and its comment (and the import); add `OMNIBOX_COMPACT` and `BAR_MOTION` to the form's classes, its transition list becoming `transition-[width,height,translate,border-radius,box-shadow]`; `placeholder={compact ? "Search" : placeholder}`; Add files: `inert={Boolean(value) || compact}` and its hidden classes also under `compact`.
  - `NewIdeaButton`: add `data-[compact]:pointer-events-none data-[compact]:scale-90 data-[compact]:opacity-0` and `BAR_MOTION`, its `[transition:…]` gaining `opacity`; `active:scale-[0.96]` stays.
  - `omnibox-shell.ts`: add the two constants with a comment each (what the compact pill is, why the radius is 18px and not `rounded-full`).

- [ ] **Step 6: Run the e2e spec and the neighbours it could break**
  Run: `pnpm test:e2e e2e/bottom-bar-compact.spec.ts e2e/omnibox.spec.ts e2e/new-idea-fan.spec.ts e2e/bulk-selection.spec.ts e2e/upload-entry-points.spec.ts`
  Expected: PASS in Chromium and WebKit.

- [ ] **Step 7: Lint, types, unit tests**
  Run: `pnpm lint && pnpm typecheck && pnpm test`
  Expected: no errors; all tests pass.

- [ ] **Step 8: Check the frame rate on an iPhone** (iOS Simulator Safari at `localhost:3000`, per the project's iOS notes): scroll Home with 40+ links and watch the shrink and expand; if the width/height change visibly stutters, report it instead of committing (the spec's fallback is a scaled surface layer, a separate change).

- [ ] **Step 9: Commit**
  ```bash
  git add src/hooks/use-compact-bar.ts src/components/home-shell.tsx src/components/link-omnibox.tsx src/components/new-idea-button.tsx src/components/omnibox-shell.ts e2e/bottom-bar-compact.spec.ts
  git commit -m "feat: the bottom bar shrinks to a Search pill while you scroll"
  ```

### Task 3: Document it

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update CLAUDE.md**: in the **Search field** bullet, replace "A fixed band of page background behind it (solid to the field's top, then fading) hides rows scrolling underneath." with a sentence on the bar floating over the list (no band; the shared footer keeps `BOTTOM_BAR_BAND`) and a short **compact** description: `useCompactBar` / `nextCompact` (`src/hooks/use-compact-bar.ts`, `src/lib/bottom-bar-compact.ts`), the thresholds, the "never compact" conditions, the pill (36px, "Search", New idea steps out, `inert`), 240/180ms, keyboard focus instant, none under reduced motion; e2e `e2e/bottom-bar-compact.spec.ts`. In the **Shared folders** bullet, the footer's "over the search field's background band (`BOTTOM_BAR_BAND` …, shared with `LinkOmnibox`)" loses "shared with `LinkOmnibox`".

- [ ] **Step 2: Commit**
  ```bash
  git add CLAUDE.md
  git commit -m "docs: the bottom bar's compact state and floating bar"
  ```
