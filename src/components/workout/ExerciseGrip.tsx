import { ArrowDown, ArrowUp, Check, GripVertical, Undo2, X } from "lucide-react";
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { exerciseBlock } from "../../domain/WorkoutOrder";
import { entryName, type WorkoutExercise } from "../../lib/model";
import { bindExerciseHold } from "./bindExerciseHold";
import { exerciseHoldSurface, trackExerciseDrag } from "./trackExerciseDrag";

type Props = {
  entries: WorkoutExercise[];
  index: number;
  onMove: (from: number, to: number) => void;
  onUndo?: () => void;
};

/** A sibling of the navigation button, never a draggable input or nested button. */
export function ExerciseGrip({ entries, index, onMove, onUndo }: Props) {
  const grip = useRef<HTMLButtonElement>(null);
  const drag = useRef<ReturnType<typeof trackExerciseDrag>>(null);
  const suppressClick = useRef(false);
  const [picked, setPicked] = useState<number | null>(null);
  const hint = useId();
  const name = entryName(entries[index]);
  const source = exerciseBlock(entries, index);
  const group = source.first !== source.last;
  const target = exerciseBlock(entries, picked ?? index);
  const place = target.first > index ? target.last - (source.last - source.first) : target.first;
  const number = String(index + 1).padStart(2, "0");

  function stopDrag() {
    const active = drag.current;
    if (!active) return null;
    drag.current = null;
    const to = active.stop();
    suppressClick.current = to !== null;
    return to;
  }
  useEffect(() => () => { stopDrag(); }, []);

  // The key changes with the order, never with a weight edit or a timer tick.
  const pickUp = useEffectEvent((handle: HTMLButtonElement, y: number) => {
    if (drag.current || handle.matches(":disabled")) return null;
    setPicked(null);
    return trackExerciseDrag(handle, null, y, entries, index);
  });
  const drop = useEffectEvent((to: number) => onMove(index, to));
  useLayoutEffect(() => {
    const handle = grip.current;
    if (!handle) return;
    const surface = exerciseHoldSurface(handle);
    if (surface) return bindExerciseHold(surface, y => pickUp(handle, y), to => drop(to));
  }, []);

  if (source.first === 0 && source.last === entries.length - 1) {
    return <span className="exercise-order" aria-hidden="true">{number}</span>;
  }
  function confirm() {
    setPicked(null);
    grip.current?.focus({ preventScroll: true });
    if (picked !== null) onMove(index, picked);
  }
  function step(direction: -1 | 1) {
    const to = direction < 0 ? target.first - 1 : target.last + 1;
    if (!entries[to]) return;
    // At either end the pressed arrow becomes disabled. Keep focus inside
    // the picker before that happens or Chrome will blur and close it.
    grip.current?.focus({ preventScroll: true });
    setPicked(to);
  }
  function cancel() {
    stopDrag();
    setPicked(null);
    grip.current?.focus({ preventScroll: true });
  }
  return (
    <div
      className="workout-order-tools"
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        stopDrag();
        setPicked(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && (drag.current || picked !== null)) {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        } else if (!drag.current && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
          event.preventDefault();
          step(event.key === "ArrowUp" ? -1 : 1);
        }
      }}
    >
      <button
        ref={grip}
        type="button"
        className="workout-grip"
        title={group ? "Переместить суперсет целиком" : "Перетащите или нажмите, чтобы выбрать место"}
        aria-label={`Переместить: ${name}`}
        aria-describedby={hint}
        aria-expanded={picked !== null}
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0 || drag.current) return;
          suppressClick.current = false;
          event.currentTarget.focus({ preventScroll: true });
          drag.current = trackExerciseDrag(event.currentTarget, event.pointerId, event.clientY, entries, index);
        }}
        onPointerMove={(event) => {
          if (drag.current?.pointerId === event.pointerId) drag.current.move(event.clientY);
        }}
        onPointerCancel={stopDrag}
        onLostPointerCapture={stopDrag}
        onPointerUp={(event) => {
          if (drag.current?.pointerId !== event.pointerId) return;
          const to = stopDrag();
          if (to !== null) {
            setPicked(null);
            onMove(index, to);
          }
        }}
        onClick={(event) => {
          if (event.detail && suppressClick.current) return;
          if (picked === null) setPicked(index);
          else confirm();
        }}
      >
        <GripVertical size={18} aria-hidden="true" />
        <span aria-hidden="true">{number}</span>
      </button>
      <span className="sr-only" id={hint}>
        {group ? "Суперсет двигается целиком. " : ""}Перетащите или выберите место стрелками вверх и вниз. Enter — применить, Escape — отменить.
      </span>
      {picked !== null ? (
        <div className="workout-order-picker">
          <span role="status">{group ? "Суперсет" : "Место"} {place + 1} из {entries.length}</span>
          <button type="button" className="icon-button" aria-label="На позицию выше" disabled={!target.first} onClick={() => step(-1)}><ArrowUp size={18} /></button>
          <button type="button" className="icon-button" aria-label="На позицию ниже" disabled={target.last === entries.length - 1} onClick={() => step(1)}><ArrowDown size={18} /></button>
          <button type="button" className="icon-button" aria-label="Применить перенос" onClick={confirm}><Check size={18} /></button>
          <button type="button" className="icon-button" aria-label="Отменить выбор позиции" onClick={cancel}><X size={18} /></button>
        </div>
      ) : onUndo ? (
        <button type="button" className="text-button workout-order-undo" onClick={onUndo}>
          <Undo2 size={16} aria-hidden="true" /> Отменить перенос
        </button>
      ) : null}
    </div>
  );
}
