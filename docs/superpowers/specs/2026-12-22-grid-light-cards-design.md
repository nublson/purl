# Grid: light cards away from the screen

## Why

On an iPhone the grid gets slower with every page of links. In Simulator Safari it scrolls at 2 fps with 850 cards loaded (9 fps with 300). Every card stays fully drawn, and no single style explains the cost: the menu's blur, the haptic switches, stacking and images add up. In Chromium with a 4x slower CPU, starting a selection with 990 cards takes about 800 ms, because every card renders again.

## Goals

- The grid scrolls smoothly on a phone however many links are loaded (an account holds 1,000 at most).
- Find on Page, Tab and VoiceOver still reach every loaded card.
- Nothing looks different.

**Targets**

| | Today | Target | Throwaway test |
|---|---|---|---|
| Simulator Safari, 850 cards, loaded cards only | 2 fps | 50 fps or more | 59 fps |
| Simulator Safari, from 850 cards, pages loading | not measured | 50 fps or more | 56 fps |
| Chromium 4x, from 850 cards, pages loading | 45–53 fps | no slower than today | 56 fps |
| Chromium 4x, start a selection at 990 cards | 808 ms | under 200 ms | 56 ms |

The last test figure came before the exact-height fix (see Height), and no light card in the test followed the selection, which this design's cards do. Measure it again.

## Non-goals

- The list view, the public shared folder's grid (`SharedLinkCard`) and the landing demo.
- Loading fewer links, or changing how pages load.
- Finding links that haven't loaded yet: the search field does that.

## Approaches considered

- **A. Light cards (picked).** A far card keeps its frame, exact height, opener and text. The rest goes until it's near again.
- B. Empty or virtualized cards. In like-for-like runs, empty cards scrolled no faster than light ones (52 and 51 fps), and Find on Page, Tab and VoiceOver lose every far card.
- C. CSS only (`content-visibility`). 21 fps at 850 cards.

## The design

### Two states

- **Full:** today's card.
- **Light:** the card's frame (`data-cy="link-card"`, its background and outline) at its last exact height, its opener, and the text the full card shows (title and second line, usually the domain), so Find on Page matches the same words. An image or video card shows no text today, so its light card has none: a match there would vanish as the card fills in. The text is hidden from assistive tech, since the opener already carries the name. No thumbnail or other face, favicon, folder badge, checkbox, menu or haptic target.

Every card starts full, in the server's HTML too, so it is measured before it can go light.

### When a card is full

A card is full while any of these is true:

1. It is within one screen of the visible area (`useNearScreen`, the hook the haptic switches use).
2. It hasn't been measured at the current column width, or something that sets its height changed (see Height).
3. Keyboard focus is inside it.
4. Its menu, or a dialog opened from that menu, is open.
5. The media viewer opened from it or is showing it (`useIsMediaOpen`), and until the morph back has finished. Moving to another pearl in the viewer fills that pearl's card, so closing has a card to morph into and a button to give focus to.

Otherwise it is light.

### The opener never changes

The opener (the page link, `MediaOpenButton` or `AudioOpenButton`) is the same element in both states. If it were replaced as a card fills in, a Tab stop, the VoiceOver cursor or a Find on Page match on it would be lost at that moment.

So `LinkCard` splits in two:

- **`LinkCard`** (always mounted): the frame, the opener, the long-press, the fade for deleted and moved links, and the choice between full and light. It stays memoised.
- **`LinkCardBody`** (full only): the face or player, the text strip, the checkbox, the menu and the haptic targets.

`LinkCard` still follows the selection, so all loaded cards render when one starts, but a light one has very little to render. The 200 ms target checks that this is cheap enough.

### Audio

An audio card needs no rule of its own. The player stops, and forgets the position, when a pearl's last view leaves the page, but `AudioOpenButton` is itself a view (`useAudioPlayer`) and it never leaves. Playing and paused audio both carry on while the card is light.

### While selecting

A full card is unchanged: its checkbox is the control and its opener is hidden from assistive tech. A light card has no checkbox, so its opener stays exposed, and activating it toggles the card, as a click on a card does today. Selected cards stay selected when they go light, and Select all and Shift-click work from the link data, not from the cards on the page.

### Height

- The height kept is the card's border-box size from a `ResizeObserver`: fractional, and not affected by transforms (the press, the arrival). **Never `offsetHeight`:** its rounding resized each card as it swapped, so the masonry placed every card again (112 times in 7 seconds instead of 8) and Chromium dropped to 41 fps.
- **Column width changes** (rotation, a resized window): every card fills in, is measured, and far ones go light again once their size has held for 300 ms. The first measurement waits the same 300 ms. A height-only change, such as Safari's toolbar, does nothing.
- **The link changes** (an edit, Show live, a live update): a light card fills in only if something that can change its height did: `title`, `contentType`, `embed`, `width`, `height`, `url` or `thumbnail`. Compare these values, not the link object: a reload makes new objects for every link.
- **Images and videos of unknown size** start at 16:10 and take the file's ratio once it loads. That ratio is remembered per link for the page's life, so a card filling in again doesn't start at 16:10 and push the cards below it.

### What stays as it is

- `useMasonry`: a light card has the same box, so nothing is re-placed.
- FLIP glides: `data-flip` is on the grid cell, which never leaves.
- Moving focus after a delete: it looks for openers, which every card keeps.
- Live pages and looping videos already stop when out of view. A live page's frame loads again when its card fills in, and one that had failed gets another try.

## Risks

| Risk | Answer |
|---|---|
| A fast flick shows light cards before they fill in | Same frame and background, one screen of margin. If it's visible on a real phone, raise the margin: in Simulator Safari 700px gave 54–55 fps, 1500px 50–51 and 3000px 48 (before the exact-height fix) |
| Filling every card in on rotation pauses the page | It costs what today's grid costs all the time, once per rotation |
| Thumbnails load again | The browser's cache normally has them. Check that a card scrolled back to doesn't flash |
| No iPhone was available for the measurements | Simulator numbers, and a real iPhone check before release |

## Testing

**Unit (Vitest):** the full-or-light decision as a pure function, one case per rule above, and the comparison of the fields that set a card's height.

**e2e, Chromium and WebKit,** in a new `e2e/grid-light-cards.spec.ts` with 60 or more links:

- Far cards are light and near ones full. Scrolling back fills them in, and the grid's height and the cards' positions don't change.
- A light card's title and domain are in the page's text, and its opener has its name and `href`. A light image card adds no text.
- Focusing a light card's opener keeps focus on that same element as the card fills in.
- Audio keeps playing when its card is scrolled far away, and paused audio keeps its position.
- Opening the viewer, moving to a pearl whose card is far away and closing gives focus to that pearl's button.
- A selected card stays selected after going far and back. Select all covers light cards.
- Changing the window's width re-places the cards with no overlaps, and the scroll position isn't thrown to the top.
- Deleting from the keyboard still moves focus to the next card.
- An image of unknown size keeps its height after going far and back.

The existing grid, haptics, embeds, media, upload, shared folder and landing demo specs pass. A test that has to change because it expects a far card to be full is named in the PR.

**Speed:** the shared benchmark, before and after, against the targets above. If one is missed, stop and show the numbers.

**By hand:** VoiceOver and Find on Page in Safari on a Mac before merging. On a real iPhone before release: a fast flick, rotation, VoiceOver, Find on Page, and the haptic tick.

## Order of work

This builds on `useNearScreen` from PR 323 (`claude/mobile-list-performance-a7b738`), which merges first. The work then goes to `develop` as its own PR. `docs/agents/links-and-folders.md` gets a short entry on light cards.
