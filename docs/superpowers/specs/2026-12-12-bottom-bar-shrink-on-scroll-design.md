# Bottom bar: shrink on scroll

## Why

The app's bars sit still while the list moves, so they read as painted on. The bottom bar (the New idea button and the search field, `NewIdeaButton` + `LinkOmnibox` in `HomeShell`) should notice that you're reading and step back, then come right back when you want it, so the app feels alive. Saving stays one tap away: on phones the search field is how links are saved.

## Goals

- Scrolling down the list shrinks the bar into a small pill; scrolling up, reaching the end, or tapping it brings it back.
- Short, interruptible, no bounce: people scroll tens of times a day.

## Non-goals

- The top header (a later step), the shared folder page's footer, the Ideas pages.
- Hiding the bar entirely.

## Anti-goals

- A bar that shrinks while you're using it (typing, a search on screen, selecting links, the idea fan open).
- Jitter: flipping state on small or bouncing scrolls (iOS rubber-banding included).
- Jank on iPhone, or text that looks soft at rest.

## Approaches considered

- **A. Shrink while reading (picked).** Field and button contract into a small pill, Safari-on-iPhone style. Most alive, keeps saving in reach; the most work.
- B. Slide the whole bar away, back on scroll up. Simplest, most room, but hides the save entry while reading.
  - Prototyped three forms of A (`.prototypes/bottom-bar-prototype.html`, local only): **A1 centred pill (picked)**: the field becomes a small "Search" pill and the New idea circle steps out; A2 merged capsule (the circle folds into the pill as 💡 | 🔍 Search); A3 the whole bar scaled to 84% (transform only, but text smaller at rest). The default timings below were kept.
- C. Stay put, react to depth only (shadow and band follow what's underneath). Costs nothing in use, likely too quiet to feel alive.

## The design

**Where:** Home and folder pages (`HomeShell`). The page skeleton stays full size.

**Which devices:** phones and tablets only, a touch screen (`(pointer: coarse)`). On a desktop (mouse and keyboard) the bar stays full: there is room, and the pill would only hide controls a pointer can reach. (Added after the first build, at the user's request.)

**No band:** the bar floats over the list. The band of page color behind it (`BOTTOM_BAR_BAND` in `LinkOmnibox`) goes, so rows show around and below the field; its own opaque surface and shadow keep it legible, and the list's bottom padding (`pb-36` in `LinkViewFrame`) still lets the last row scroll clear of it. The shared folder page's footer keeps the band: it's bare text and needs it.

**States:** `full` (today's bar) and `compact`.

- **Compact:** the field is a 36px-tall pill just wide enough for the magnifier and "Search" (the placeholder shortens; Add files fades out), alone and centred, a few px lower. The New idea circle steps out (fades and scales to 0.9 as its slot closes, and takes no taps) and comes back with the full bar, so starting an idea while compact takes a small scroll up first (`N` and the header's + still work).
- **Going compact:** a downward scroll of at least 24px (since the last change of direction) once the list is more than 64px from its top.
- **Back to full:** any upward scroll of 8px or more, being within 64px of the top, reaching the end of the list (within 8px), or focus entering the bar.
- **Never compact:** while focus is inside the bar, the field holds text, links are selected (the selection bar is up), the idea fan is open, the on-screen keyboard is open, or the list doesn't scroll.
- **Tapping the compact pill** lands on the field itself, so it focuses and expands in one tap.
- **Scroll source:** the page's own scroll container (on app pages the list scrolls inside `<main>`, not the window). Overscroll (negative or past-the-end positions) is ignored.

**Motion:** CSS transitions, so a change of direction reverses mid-way. Shrinking 240ms, expanding 150ms (180ms in the first build; lowered so the press and focus ring keep their 150ms) (the system answering faster than it steps back), both `var(--ease-out-strong)`. Expanding because focus arrived from the keyboard (`/`, ⌘K, Tab) is instant: keyboard actions never animate.

**Reduced motion:** the bar never shrinks.

**Accessibility:** nothing changes for assistive tech: the same field, the same names, the same Tab order; the compact pill is still the field.

## Builder's calls (mine, to be checked in the plan)

- How the size change is drawn: the shell is one fixed, isolated element, so transitioning its width and height is acceptable if it holds 60fps on an iPhone; corners stay round and the shadow intact. If it drops frames, move the surface to a layer that scales while the content cross-fades.
- Where the state lives: a small hook in `HomeShell` reading the scroll container and the "never compact" conditions, passing `compact` to `LinkOmnibox` and `NewIdeaButton` (which expose it as `data-compact` for styling and tests).
- Tests: unit tests for the scroll-direction rule (thresholds, overscroll, end of list); an e2e spec for scroll down → compact, scroll up → full, focus → full, typed text → never compact.
