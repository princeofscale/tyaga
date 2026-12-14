import { exerciseBlock } from "../../domain/WorkoutOrder";
import type { WorkoutExercise } from "../../lib/types";

/** Preview only. The caller commits once, on pointerup, against the latest draft. */
export function trackExerciseDrag(
  handle: HTMLButtonElement, pointerId: number, startY: number, entries: WorkoutExercise[], from: number,
) {
  const screen = handle.closest(".workout-screen");
  const list = handle.closest(".gym-exercise-list");
  const handles = Array.from(screen?.querySelectorAll<HTMLButtonElement>(".workout-grip") ?? []);
  if (handles.length !== entries.length || handles[from] !== handle) return null;
  const header = screen?.querySelector(".workout-bar");
  const dock = screen?.querySelector(".workout-dock:not([data-unpinned])");
  const source = exerciseBlock(entries, from);
  let y = startY;
  let target = from;
  let frame = 0;
  let marker: HTMLButtonElement | undefined;
  handle.setPointerCapture(pointerId);

  function preview() {
    // Tall cards can be much larger than the viewport. Aim at their *handles*,
    // not the middle of the card, which might be several screens away.
    let over = from;
    for (let i = 0; i < handles.length; i++) {
      const rect = handles[i].getBoundingClientRect();
      if (i < source.first && y < rect.bottom - 6) { over = i; break; }
      if (i > source.last && y > rect.top + 6) over = i;
    }
    if (over !== target) {
      if (marker) delete marker.dataset.drop;
      target = over;
      const { first, last } = exerciseBlock(entries, target);
      marker = target === from ? undefined : handles[target < from ? first : last];
      if (marker) marker.dataset.drop = target < from ? "before" : "after";
    }
    const { first, last } = exerciseBlock(entries, target);
    const place = target <= from ? first : last - (source.last - source.first);
    handle.dataset.drag = `${source.last === source.first ? "Место" : "Суперсет"} ${place + 1}`;
    handle.style.setProperty("--drag-y", `${y}px`);
  }

  // Scroll a long gym menu independently of the page. Switch to the page
  // at the menu boundary if its bottom is hidden behind the sticky rest dock.
  function tick() {
    const rect = list?.getBoundingClientRect();
    const top = Math.max(0, header?.getBoundingClientRect().bottom ?? 0, rect?.top ?? 0);
    const panel = dock?.getBoundingClientRect();
    const bottom = Math.min(innerHeight, panel?.height ? panel.top : innerHeight, rect?.bottom ?? innerHeight);
    const edge = Math.max(0, Math.min(56, (bottom - top) / 4));
    const delta = Math.min(0, y - top - edge) + Math.max(0, y - bottom + edge);
    if (delta) {
      const step = Math.sign(delta) * Math.min(16, Math.ceil(Math.abs(delta) / 3));
      const before = list?.scrollTop;
      if (list) list.scrollTop += step;
      if (!rect || (list?.scrollTop === before && (step < 0 ? rect.top < top : rect.bottom > bottom))) {
        window.scrollBy({ top: step, behavior: "instant" });
      }
      preview();
    }
    frame = requestAnimationFrame(tick);
  }

  return {
    pointerId,
    move(nextY: number) {
      y = nextY;
      if (!frame && Math.abs(y - startY) < 6) return;
      if (!frame) frame = requestAnimationFrame(tick);
      preview();
    },
    stop() {
      if (frame) cancelAnimationFrame(frame);
      if (marker) delete marker.dataset.drop;
      delete handle.dataset.drag;
      handle.style.removeProperty("--drag-y");
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      return frame ? target : null;
    },
  };
}
