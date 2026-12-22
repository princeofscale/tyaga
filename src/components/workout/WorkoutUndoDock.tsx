import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { AnimatePresence, m } from "motion/react";
import { Bell, RotateCcw, Trash2, X } from "lucide-react";
import { WorkoutRestTimer } from "../../domain/WorkoutRestTimer";
import type { WorkoutRemoval } from "../../domain/WorkoutUndo";
import type { Draft } from "../../lib/draft";
import type { RestTimerState } from "../../services/RestTimerService";
import { WorkoutRestBar } from "./WorkoutRestBar";

type Props = {
  dockRef: RefObject<HTMLDivElement | null>;
  draft: Draft;
  restSeconds: number;
  soundEnabled: boolean;
  reducedMotion: boolean | null;
  notificationState?: RestTimerState | null;
  record?: ReactNode;
  onEnableNotifications?: () => Promise<void>;
  onUpdate: (draft: Draft) => void;
  onUndo: () => void;
  onAnnounce: (text: string) => void;
};

// Дедлайн остаётся в черновике для действия «+30» из уведомления. Обновляем
// панель только при истечении, а не при каждом тике WorkoutRestBar.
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

const dismissedKey = "tyaga_rest_notify_dismissed";

/** Одна стопка: при появлении таймера и отмены запись остаётся на нижнем краю. */
export function WorkoutUndoDock({
  record,
  dockRef,
  draft,
  restSeconds,
  soundEnabled,
  reducedMotion,
  notificationState,
  onEnableNotifications,
  onUpdate,
  onUndo,
  onAnnounce,
}: Props) {
  const [notifyBusy, setNotifyBusy] = useState(false);
  const [dismissedFor, setDismissedFor] = useState(() => {
    try { return sessionStorage.getItem(dismissedKey); }
    catch { return null; }
  });
  const dismissPrompt = () => {
    setDismissedFor(draft.workout.id);
    try { sessionStorage.setItem(dismissedKey, draft.workout.id); }
    catch { /* Выбор останется в памяти до закрытия экрана. */ }
  };
  const restRunning = useRestRunning(draft.restUntil);
  const lastRemoval = draft.removals?.at(-1);
  const [hidden, setHidden] = useState<WorkoutRemoval>();
  const [hovered, setHovered] = useState<WorkoutRemoval>();
  const [focused, setFocused] = useState<WorkoutRemoval>();
  const visible = lastRemoval && hidden !== lastRemoval;
  const toastPaused = !!lastRemoval && (hovered === lastRemoval || focused === lastRemoval);
  // Истекает только быстрый доступ. Черновик и действия в меню не меняются.
  useEffect(() => {
    if (!visible || toastPaused) return;
    const timer = window.setTimeout(() => setHidden(lastRemoval), 10_000);
    return () => window.clearTimeout(timer);
  }, [visible, lastRemoval, toastPaused]);

  const commitRest = (next: Draft) => {
    if (next !== draft) onUpdate(next);
  };

  return (
    <div className="workout-dock" ref={dockRef}>
      {!visible && (restRunning || draft.pausedRest != null) &&
      dismissedFor !== draft.workout.id &&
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
              void onEnableNotifications().finally(() => setNotifyBusy(false));
            }}
          >
            <Bell size={14} aria-hidden="true" />
            <span>
              {notifyBusy ? "Подключаем уведомления…" : "Включить уведомление на телефон"}
            </span>
          </button>
          <button type="button" className="icon-button" aria-label="Скрыть предложение уведомлений до конца тренировки"
            onClick={dismissPrompt}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      ) : null}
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
                onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(lastRemoval); }}
                onPointerLeave={() => setHovered(undefined)}
                onFocusCapture={() => setFocused(lastRemoval)}
                onBlurCapture={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setFocused(undefined);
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
                    onClick={onUndo}
                  >
                    <RotateCcw size={15} aria-hidden="true" />
                    <span>Вернуть</span>
                  </button>
                  <button
                    type="button"
                    className="workout-undo-close"
                    aria-label="Скрыть уведомление"
                    onClick={() => setHidden(lastRemoval)}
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
          restSeconds={draft.restRecommendation?.seconds ?? restSeconds}
          recommendation={draft.restRecommendation}
          sourceSetId={draft.restSourceSetId}
          soundEnabled={soundEnabled}
          reducedMotion={reducedMotion}
          onShift={(seconds) => commitRest(WorkoutRestTimer.shift(draft, seconds, Date.now()))}
          onTogglePause={() => commitRest(WorkoutRestTimer.togglePause(draft, Date.now()))}
          onSkip={() => commitRest(WorkoutRestTimer.stop(draft))}
          onAnnounce={onAnnounce}
        />
      {record}
    </div>
  );
}
