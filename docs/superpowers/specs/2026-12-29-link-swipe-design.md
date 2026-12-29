# Link swipe: folders on the right, Delete on the left

## Why

On a touch screen, filing or deleting a link takes the row's ⋯ menu and one or two more taps. A swipe makes both quick. The first link swipe (PR 192, October) was removed the same day because it "didn't behave as expected"; this one was chosen from a working prototype instead.

## What it does

Rows in the list view (Home and folder pages), on touch.

**Swipe right: the folders themselves.** The row uncovers the first four folders in the folder menu's order, as round emoji buttons that appear one by one, then ⋯ for the full list.

- Tapping a folder moves the link there and closes the row, with today's "Moved to …" toast and Undo.
- The link's current folder has a ring; tapping it takes the link out.
- ⋯ shows only when there are more than four folders. With no folders, the row doesn't open to the right.

**Swipe left: Delete.** A short swipe rests on a red Delete button. Past 60% of the row's width, letting go deletes at once. Both use today's "Link deleted" toast with Undo.

- A quick flick can open the row but never deletes, however fast.
- Dragging back before letting go cancels.

**Closing.** One row is open at a time. Tapping it, touching anywhere else, scrolling or starting a selection closes it.

## Rules

- Scrolling wins on vertical moves; a swipe never opens the link or starts a selection, and a long-press never turns into a swipe.
- Off while selecting, and in the landing page demo.
- Touch only. With a mouse, dragging a link still drags its URL.
- Everything here stays in the ⋯ menu, which is the way for keyboards and screen readers. Folder buttons carry the folder's name as their label.
- Reduced motion: the row still follows the finger, then lands without a spring.
- A long list must scroll as smoothly as before: a row mounts its folder and Delete buttons only once it is swiped.

## Not included

Copy or Edit in the swipe, grid cards, mouse dragging, choosing which folders show, and changes to the folder menu's own swipe.

## Approaches

| | Trade-off |
|---|---|
| Reveal: Copy and Edit right, Move and Delete left | Most actions, but always a tap more, and Move still opens a list |
| Release: letting go acts, one action a side | Fastest, but easy to trigger by mistake, and no iOS haptic |
| **Folders (chosen)** | Files a link in one swipe and one tap; emoji carry no visible name, and the row travels far |

## How

- Motion's drag, as in the prototype and jakub.kr/work/drag-gesture. It is already installed, and its drag code is in the chunk `loadMotionFeatures` loads after hydration, so Home's first load doesn't grow.
- A `LinkSwipeRow` around the row in `LinkItem`. Moves go through `useFolderActions().moveLink`, deletes through the row's own delete.
- `SwipeRow` (the folder menu's) stays separate: it has one fixed button a side and lives inside a menu.
- Where a release lands (closed, open, delete) is a pure function with unit tests. A phone e2e spec covers moving, taking out, both deletes, Undo, scrolling, and that a swipe never opens a link.
- `/u/link-swipe`, the prototype, is deleted. `docs/agents/links-and-folders.md` and `DESIGN.md` describe the swipe.
- After the build: the gestures, mobile-native and improve-animations reviews, in that order, each one's fixes applied before the next.
