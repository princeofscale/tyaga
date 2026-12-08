import { useLayoutEffect, type RefObject } from "react";

const TEXT_ENTRY = 'input:not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="submit"]):not([type="file"]):not([type="hidden"]), textarea, [contenteditable="true"]';
const MIN_KEYBOARD_LOSS = 110;
const MIN_DOCK_VIEWPORT = 220;

/** Move the phone dock above the software keyboard without resizing the page, timer, or zoom. */
export function useGymKeyboardViewport({ active, root }: { active: boolean; root: RefObject<HTMLDivElement | null> }) {
  useLayoutEffect(() => {
    const screen = root.current;
    const viewport = window.visualViewport;
    if (!active || !screen || !viewport) return;

    let idleHeight = viewport.height;
    let viewportWidth = viewport.width;
    let keyboardOpen = false;
    let frame = 0;
    const clear = () => {
      keyboardOpen = false;
      screen.removeAttribute("data-gym-keyboard");
      screen.style.removeProperty("--gym-keyboard-offset");
    };
    const sync = () => {
      frame = 0;
      if (Math.abs(viewport.scale - 1) > 0.02) {
        clear();
        return;
      }
      if (Math.abs(viewportWidth - viewport.width) > 24) {
        viewportWidth = viewport.width;
        idleHeight = viewport.height;
        clear();
      }
      const target = document.activeElement;
      const typing = target instanceof HTMLElement && screen.contains(target) &&
        target.matches(TEXT_ENTRY) && !target.matches(":disabled, [readonly]") && !target.closest("dialog");
      const overlap = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      // Some WebViews shrink both viewports. Their overlap is zero, but their height still drops.
      const reduced = Math.max(idleHeight - viewport.height, overlap) >= MIN_KEYBOARD_LOSS;
      if (!reduced || (!typing && !keyboardOpen)) {
        clear();
        if (!typing && overlap < MIN_KEYBOARD_LOSS) idleHeight = viewport.height;
        return;
      }
      // A touch on the dock can blur the field before the keyboard closes. Wait for the viewport.
      keyboardOpen = true;
      screen.dataset.gymKeyboard = viewport.height < MIN_DOCK_VIEWPORT ? "tight" : "open";
      screen.style.setProperty("--gym-keyboard-offset", `${Math.ceil(overlap)}px`);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sync);
    };
    sync();
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    screen.addEventListener("focusin", schedule);
    screen.addEventListener("focusout", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      screen.removeEventListener("focusin", schedule);
      screen.removeEventListener("focusout", schedule);
      clear();
    };
  }, [active, root]);
}
