import { ArrowRight, Check, ChevronDown, Minus, Plus } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { inputNumber } from "./workoutViewHelpers";
import type { MissingField } from "../../domain/SetCompleteness";

type Props = {
  children: ReactNode;
  done: boolean;
  timed: boolean;
  weightStep: number;
  repsStep: number;
  onShift: (field: MissingField, delta: number) => void;
  onRecord: (row: HTMLElement) => boolean;
};

/** A single editor. The accessory bar uses its real inputs and its normal validation/commit path. */
export function GymSetFields({ children, done, timed, weightStep, repsStep, onShift, onRecord }: Props) {
  const [input, setInput] = useState<HTMLInputElement | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const field = input?.dataset.setField as MissingField | undefined;
  const step = field === "weight" || field === "assistance" ? weightStep
    : field === "duration" || field === "reps" ? repsStep
    : field === "distance" ? 0.1 : 1;

  // Some WebViews resize the page for the IME; mobile browsers can resize only the visual viewport.
  useLayoutEffect(() => {
    const bar = strip.current;
    if (!input || !bar) return;
    const viewport = window.visualViewport;
    let frame = 0;
    const align = () => {
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      bar.style.bottom = `${Math.max(0, window.innerHeight - bottom)}px`;
      if (!bar.offsetHeight || document.activeElement !== input) return;
      const space = bar.getBoundingClientRect().top - top - 20;
      if (space <= 0) return;
      const group = input.closest(".gym-set-fields")!.getBoundingClientRect();
      const rect = group.height <= space ? group : input.getBoundingClientRect();
      const delta = rect.top - top - 10;
      if (delta < 0 || delta + rect.height > space) {
        window.scrollBy({ top: delta - Math.max(0, (space - rect.height) / 2), behavior: "instant" });
      }
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(align);
    };
    schedule();
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [input]);

  const focusField = (target: HTMLInputElement | undefined) => {
    target?.focus({ preventScroll: true });
    target?.select();
  };
  return (
    <div
      className="gym-set-fields"
      onFocus={event => {
        if (event.target instanceof HTMLInputElement && window.matchMedia("(max-width: 700px), (pointer: coarse)").matches) {
          setInput(event.target);
        }
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setInput(null);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && input) {
          event.stopPropagation();
          if (event.target instanceof HTMLElement) event.target.blur();
        }
      }}
    >
      {children}
      {input && field && (
        <div
          ref={strip}
          className="gym-key-strip"
          role="group"
          aria-label="Ввод подхода"
          onPointerDown={event => { if (event.target instanceof Element && event.target.closest("button")) event.preventDefault(); }}
        >
          {[-1, 1].map(sign => (
            <button
              key={sign}
              type="button"
              aria-label={`${sign < 0 ? "Уменьшить" : "Увеличить"} на ${inputNumber(step)}`}
              onClick={() => onShift(field, step * sign)}
            >
              {sign < 0 ? <Minus size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
              <span>{inputNumber(step)}</span>
            </button>
          ))}
          {!timed && <button type="button" aria-label="Перейти к RIR" onClick={() =>
            focusField(input.closest(".gym-set-fields")?.querySelector<HTMLInputElement>('[data-set-field="rir"]') ?? undefined)
          }>RIR</button>}
          <button type="button" aria-label="Следующее поле" onClick={() => {
            const all = Array.from(input.closest(".gym-set-fields")!.querySelectorAll<HTMLInputElement>("input:not(:disabled)"));
            focusField(all[(all.indexOf(input) + 1) % all.length]);
          }}><ArrowRight size={20} aria-hidden="true" /></button>
          <button type="button" className="gym-key-save" aria-label={done ? "Закончить ввод" : "Записать подход"} onClick={event => {
            const row = input.closest<HTMLElement>(".gym-set-row");
            if (row && onRecord(row)) {
              input.blur();
              event.currentTarget.blur();
              setInput(null);
            }
          }}>
            {done ? <ChevronDown size={20} aria-hidden="true" /> : <Check size={20} aria-hidden="true" />}
            <span>{done ? "Готово" : "Записать"}</span>
          </button>
        </div>
      )}
    </div>
  );
}
