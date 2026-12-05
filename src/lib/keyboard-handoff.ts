/**
 * Opening New idea from a tap and having the keyboard up when the editor
 * appears. iOS Safari shows the on-screen keyboard only for a `focus()` made
 * inside the tap's own handler, and the editor is focused later (after the
 * client navigation and its lazy chunk), so its focus alone never raised
 * the keyboard. The tap focuses a hidden field instead (`holdKeyboard`),
 * which raises it, and the editor takes focus from that field once it's
 * there (`takeHeldKeyboard`): moving focus between fields keeps the keyboard
 * up. Touch screens only (`pointer: coarse`): a mouse or keyboard user gets
 * the editor's own autofocus, which needs no gesture.
 *
 * The field is outside React (on `document.body`), so it outlives the page
 * that started it. If no editor takes it within `HOLD_MS` (the navigation
 * failed or went elsewhere), it's removed and the keyboard goes down.
 */

const HOLD_MS = 5000;

let held: { input: HTMLInputElement; timer: ReturnType<typeof setTimeout> } | null =
  null;

/** Call from a tap's handler (click or pointerup) that opens New idea. */
export function holdKeyboard(): void {
  if (
    typeof window === "undefined" ||
    !window.matchMedia("(pointer: coarse)").matches
  ) {
    return;
  }
  takeHeldKeyboard();
  const input = document.createElement("input");
  input.type = "text";
  input.tabIndex = -1;
  input.autocomplete = "off";
  input.setAttribute("aria-hidden", "true");
  input.setAttribute("autocapitalize", "sentences");
  input.dataset.keyboardHold = "";
  // On screen (iOS won't focus a field it can't show) but invisible, and
  // 16px so iOS doesn't zoom the page to it.
  Object.assign(input.style, {
    position: "fixed",
    top: "0",
    left: "0",
    width: "1px",
    height: "1px",
    padding: "0",
    border: "0",
    opacity: "0",
    fontSize: "16px",
    pointerEvents: "none",
  });
  document.body.append(input);
  input.focus({ preventScroll: true });
  held = { input, timer: setTimeout(takeHeldKeyboard, HOLD_MS) };
}

/**
 * Removes the held field and returns what was typed into it meanwhile.
 * Call once the editor has focus, so the keyboard stays up; called before
 * (the timeout), the field's blur puts it down.
 */
export function takeHeldKeyboard(): string {
  if (!held) return "";
  const { input, timer } = held;
  held = null;
  clearTimeout(timer);
  const text = input.value;
  if (document.activeElement === input) input.blur();
  input.remove();
  return text;
}
