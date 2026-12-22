import { audioHaptics } from "../../lib/audioHaptics";
import type { trackExerciseDrag } from "./trackExerciseDrag";

const HOLD_MS = 350;
const SLOP_PX = 8;

/** A swipe before pickup belongs to the browser. After pickup, the same
 * touch controls the drag, even if its finger leaves the original row. */
export function bindExerciseHold(
  surface: HTMLElement,
  startDrag: (startY: number) => ReturnType<typeof trackExerciseDrag>,
  onDrop: (target: number) => void,
) {
  let first: Touch | undefined;
  let timer: number | undefined;
  let drag: ReturnType<typeof trackExerciseDrag> = null;

  function cancel() {
    window.clearTimeout(timer);
    first = undefined;
    drag?.stop();
    drag = null;
    document.removeEventListener("touchstart", cancel, true);
    document.removeEventListener("visibilitychange", cancel);
    window.removeEventListener("blur", cancel);
  }

  function start(event: TouchEvent) {
    if (event.touches.length !== 1 || surface.matches(":disabled")) return;
    first = event.touches[0];
    // Any second finger (even outside this row) abandons the gesture.
    document.addEventListener("touchstart", cancel, { capture: true, passive: true });
    document.addEventListener("visibilitychange", cancel);
    window.addEventListener("blur", cancel);
    timer = window.setTimeout(() => {
      if (!first || !surface.getClientRects().length || surface.closest("[inert], fieldset:disabled")) return cancel();
      drag = startDrag(first.clientY);
      if (!drag) return cancel();
      audioHaptics.vibrateLight();
    }, HOLD_MS);
  }

  function move(event: TouchEvent) {
    if (!first) return;
    const finger = event.touches[0];
    if (event.touches.length !== 1 || finger.identifier !== first.identifier || !event.cancelable) return cancel();
    if (!drag) {
      if (Math.hypot(finger.clientX - first.clientX, finger.clientY - first.clientY) >= SLOP_PX) cancel();
      return;
    }
    event.preventDefault();
    drag.move(finger.clientY);
  }

  function end(event: TouchEvent) {
    if (!first) return;
    if (!drag || event.changedTouches[0]?.identifier !== first.identifier) return cancel();
    // A stationary hold must not also select the exercise and close the list.
    if (event.cancelable) event.preventDefault();
    const target = drag.stop();
    drag = null;
    cancel();
    if (target !== null) onDrop(target);
  }
  function context(event: MouseEvent) {
    if (first) event.preventDefault();
  }

  // React's delegated touchmove is passive. Only these small surfaces need
  // non-passive handlers, never the number fields, actions or the whole page.
  surface.addEventListener("touchstart", start, { passive: true });
  surface.addEventListener("touchmove", move, { passive: false });
  surface.addEventListener("touchend", end, { passive: false });
  surface.addEventListener("touchcancel", cancel);
  surface.addEventListener("contextmenu", context);
  return () => {
    cancel();
    surface.removeEventListener("touchstart", start);
    surface.removeEventListener("touchmove", move);
    surface.removeEventListener("touchend", end);
    surface.removeEventListener("touchcancel", cancel);
    surface.removeEventListener("contextmenu", context);
  };
}
