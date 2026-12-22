import { exerciseBlock } from "../../domain/WorkoutOrder";
import { entryName } from "../../lib/catalog";
import type { WorkoutExercise } from "../../lib/types";

export function exerciseHoldSurface(handle: HTMLButtonElement) {
  return handle.closest(".gym-exercise-item, .exercise-card-head")?.querySelector<HTMLElement>("[data-exercise-hold]");
}

/** Preview only. The caller commits once on release, against the latest draft. */
export function trackExerciseDrag(
  handle: HTMLButtonElement, pointerId: number | null, startY: number, entries: WorkoutExercise[], from: number,
) {
  const screen = handle.closest(".workout-screen");
  const list = handle.closest(".gym-exercise-list");
  const handles = Array.from(screen?.querySelectorAll<HTMLButtonElement>(".workout-grip") ?? []);
  if (handles.length !== entries.length || handles[from] !== handle) return null;
  const targets = handles.map(button => exerciseHoldSurface(button) ?? button);
  const header = screen?.querySelector(".workout-bar");
  const dock = screen?.querySelector(".workout-dock:not([data-unpinned])");
  const source = exerciseBlock(entries, from);
  let y = startY;
  let target = from;
  let frame = 0;
  let marker: HTMLButtonElement | undefined;
  // A held title owns its Touch events. Only the dedicated grip uses pointer capture.
  if (pointerId !== null) handle.setPointerCapture(pointerId);
  // A fixed child of a contained/scrollable card can be clipped or scroll away.
  const ghost = document.createElement("div");
  ghost.className = "exercise-drag-preview";
  ghost.setAttribute("aria-hidden", "true");
  const name = document.createElement("span");
  name.textContent = entryName(entries[from]);
  const position = document.createElement("strong");
  ghost.appendChild(name);
  ghost.appendChild(position);

  function preview() {
    // A card can be taller than the viewport. Aim at its title (including
    // wrapped lines), not the middle of the card several screens away.
    let over = from;
    for (let i = 0; i < targets.length; i++) {
      const rect = targets[i].getBoundingClientRect();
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
    const label = source.last === source.first ? `Место ${place + 1}` : `Суперсет ${place + 1}–${place + 1 + source.last - source.first}`;
    if (handle.dataset.drag !== label) {
      handle.dataset.drag = label;
      position.textContent = label;
    }
    ghost.style.setProperty("--drag-y", `${y}px`);
    if (!ghost.isConnected) document.body.appendChild(ghost);
  }
  if (pointerId === null) preview();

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
      ghost.remove();
      if (pointerId !== null && handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      return frame ? target : null;
    },
  };
}
