import { useCallback, useState, useSyncExternalStore, type RefObject } from "react";
import { AnimatePresence, m } from "motion/react";
import { Bell, RotateCcw, Trash2, X } from "lucide-react";
import { WorkoutRestTimer } from "../../domain/WorkoutRestTimer";
import { WorkoutUndo } from "../../domain/WorkoutUndo";
import type { Draft } from "../../lib/draft";
import type { RestTimerState } from "../../services/RestTimerService";
import { WorkoutRestBar } from "./WorkoutRestBar";

type Props = {
  dockRef: RefObject<HTMLDivElement | null>;
  draft: Draft;
  removalKey: string;
  restSeconds: number;
  restLabel?: string | null;
  soundEnabled: boolean;
  reducedMotion: boolean | null;
  toastPaused: boolean;
  setToastPaused: (paused: boolean) => void;
  notificationState?: RestTimerState | null;
  onEnableNotifications?: () => void;
  onUpdate: (draft: Draft) => void;
  onUndoError: (msg: string) => void;
  onAnnounce: (text: string) => void;
};

// Дедлайн остаётся в черновике для действия «+30». Обновляем только при истечении,
// не заставляя всю панель перерисовываться на каждом тике WorkoutRestBar.
function useRestRunning(until: number | null) {
  const subscribe = useCallback((sync: () => void) => {
    if (until === null) return () => {};
    const timer = window.setTimeout(sync, Math.max(0, until - Date.now()));
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [until]);
  return useSyncExternalStore(subscribe, () => until !== null && until > Date.now(), () => false);
}

/** Одна нижняя стопка: «Отменить удаление» и таймер отдыха идут друг под другом в одном липком блоке. */
export function WorkoutUndoDock({
  dockRef,
  draft,
  removalKey,
  restSeconds,
  restLabel,
  soundEnabled,
  reducedMotion,
  toastPaused,
  setToastPaused,
  notificationState,
  onEnableNotifications,
  onUpdate,
  onUndoError,
  onAnnounce,
}: Props) {
  const [notifyBusy, setNotifyBusy] = useState(false);
  const lastRemoval = draft.removals?.at(-1);
  const restRunning = useRestRunning(draft.restUntil);

  return (
    <>
      {/* Предложение остаётся в потоке, не закрывая кнопки подходов над таймером. */}
      {(restRunning || draft.pausedRest != null) &&
      notificationState?.supported &&
      !(notificationState.enabled && notificationState.permission) &&
      onEnableNotifications ? (
        <div className="rest-notify-strip">
          <button
            type="button"
            className="rest-notify-cta"
            disabled={notifyBusy}
            onClick={() => {
              setNotifyBusy(true);
              Promise.resolve(onEnableNotifications()).finally(() => setNotifyBusy(false));
            }}
          >
            <Bell size={14} aria-hidden="true" />
            <span>
              {notifyBusy ? "Подключаем уведомления…" : "Включить уведомление на телефон"}
            </span>
          </button>
        </div>
      ) : null}
      <div className="workout-dock" ref={dockRef}>
        <div className="workout-toast-region" role="region" aria-label="Уведомления тренировки">
          <AnimatePresence initial={false}>
            {lastRemoval ? (
              <m.div
                className={`workout-undo${toastPaused ? " is-paused" : ""}`}
                key={removalKey}
                initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: 10, scale: 0.97 }}
                transition={{ type: "spring", stiffness: 460, damping: 34 }}
                role="status"
                onMouseEnter={() => setToastPaused(true)}
                onMouseLeave={() => setToastPaused(false)}
                onFocusCapture={() => setToastPaused(true)}
                onBlurCapture={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setToastPaused(false);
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
                      : "Исчезнет через 3 с · можно вернуть"}
                  </span>
                </div>
                <div className="workout-undo-actions">
                  <button
                    type="button"
                    className="workout-undo-btn"
                    aria-label="Отменить удаление"
                    onClick={() => {
                      try {
                        setToastPaused(false);
                        onUpdate(WorkoutUndo.restore(draft));
                        onUndoError("");
                      } catch (e) {
                        onUndoError((e as Error).message);
                      }
                    }}
                  >
                    <RotateCcw size={15} aria-hidden="true" />
                    <span>Вернуть</span>
                  </button>
                  <button
                    type="button"
                    className="workout-undo-close"
                    aria-label="Скрыть уведомление"
                    onClick={() => {
                      setToastPaused(false);
                      onUpdate({ ...draft, removals: [] });
                    }}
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
          restUntil={draft.restUntil}
          pausedRest={draft.pausedRest}
          restSeconds={restSeconds}
          restLabel={restLabel}
          soundEnabled={soundEnabled}
          reducedMotion={reducedMotion}
          onShift={(seconds) => onUpdate(WorkoutRestTimer.shift(draft, seconds, Date.now()))}
          onTogglePause={() => onUpdate(WorkoutRestTimer.togglePause(draft, Date.now()))}
          onSkip={() => onUpdate(WorkoutRestTimer.stop(draft))}
          onAnnounce={onAnnounce}
        />
      </div>
    </>
  );
}
