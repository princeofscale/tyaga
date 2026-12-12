import { useState, useEffect, type RefObject } from "react";
import { AnimatePresence, m } from "motion/react";
import { RotateCcw, Trash2, X } from "lucide-react";
import type { WorkoutRemoval } from "../../domain/WorkoutUndo";
import type { Draft } from "../../lib/draft";
import type { RestTimerState } from "../../services/RestTimerService";
import { WorkoutRestBar } from "./WorkoutRestBar";

type Props = {
  dockRef: RefObject<HTMLDivElement | null>;
  draft: Draft;
  restSeconds: number;
  restLabel?: string | null;
  soundEnabled: boolean;
  reducedMotion: boolean | null;
  notificationState?: RestTimerState | null;
  onEnableNotifications?: () => void;
  onUpdate: (draft: Draft) => void;
  onUndo: () => void;
  onShiftRest: (seconds: number) => void;
  onAnnounce: (text: string) => void;
};

/** Одна нижняя стопка: «Отменить удаление» и таймер отдыха идут друг под другом в одном липком блоке. */
export function WorkoutUndoDock({
  dockRef,
  draft,
  restSeconds,
  restLabel,
  soundEnabled,
  reducedMotion,
  notificationState,
  onEnableNotifications,
  onUpdate,
  onUndo,
  onShiftRest,
  onAnnounce,
}: Props) {
  const lastRemoval = draft.removals?.at(-1);
  const [hidden, setHidden] = useState<WorkoutRemoval>();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const toastPaused = hovered || focused;
  const visible = lastRemoval && lastRemoval !== hidden;
  // Only the shortcut expires. The last ten removals remain available from the workout menu.
  useEffect(() => {
    if (!visible || toastPaused) return;
    const timer = window.setTimeout(() => setHidden(lastRemoval), 10_000);
    return () => window.clearTimeout(timer);
  }, [visible, lastRemoval, toastPaused]);
  const dismiss = () => {
    setHidden(lastRemoval);
    setHovered(false);
    setFocused(false);
  };

  return (
    <div className="workout-dock" ref={dockRef}>
      <div className="workout-toast-region" role="region" aria-label="Уведомления тренировки">
        <AnimatePresence initial={false}>
          {visible ? (
            <m.div
              className={`workout-undo${toastPaused ? " is-paused" : ""}`}
              key={lastRemoval.kind === "set" ? lastRemoval.set.id : lastRemoval.exercise.exerciseId}
              initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: 10, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 460, damping: 34 }}
              role="status"
              onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(true); }}
              onPointerLeave={() => setHovered(false)}
              onFocusCapture={() => setFocused(true)}
              onBlurCapture={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setFocused(false);
                }
              }}
            >
              <span className="workout-undo-icon" aria-hidden="true">
                <Trash2 size={16} />
              </span>
              <div className="workout-undo-copy">
                <strong className="workout-undo-title">
                  {lastRemoval.kind === "set" ? "Подход удалён" : "Упражнение убрано"}
                </strong>
                <span className="workout-undo-sub">
                  {draft.removals!.length > 1
                    ? `В очереди ещё ${draft.removals!.length - 1} · можно вернуть`
                    : "Можно вернуть и через меню ⋯"}
                </span>
              </div>
              <div className="workout-undo-actions">
                <button
                  type="button"
                  className="workout-undo-btn"
                  aria-label="Отменить удаление"
                  onClick={() => { dismiss(); onUndo(); }}
                >
                  <RotateCcw size={15} aria-hidden="true" />
                  <span>Вернуть</span>
                </button>
                <button
                  type="button"
                  className="workout-undo-close"
                  aria-label="Скрыть уведомление"
                  onClick={dismiss}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
              <span className="workout-undo-timer" aria-hidden="true" />
            </m.div>
          ) : null}
        </AnimatePresence>
      </div>
      <WorkoutRestBar
        draft={draft}
        restSeconds={restSeconds}
        restLabel={restLabel}
        soundEnabled={soundEnabled}
        reducedMotion={reducedMotion}
        notificationState={notificationState}
        onEnableNotifications={onEnableNotifications}
        onShift={onShiftRest}
        onTogglePause={(rem) =>
          onUpdate(
            draft.pausedRest !== null
              ? {
                  ...draft,
                  restUntil: Date.now() + draft.pausedRest * 1000,
                  pausedRest: null,
                }
              : { ...draft, pausedRest: rem, restUntil: null },
          )
        }
        onSkip={() => onUpdate({ ...draft, restUntil: null, pausedRest: null, restSourceSetId: undefined, restFocus: undefined })}
        onAnnounce={onAnnounce}
      />
    </div>
  );
}
