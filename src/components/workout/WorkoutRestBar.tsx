import { memo, useEffect, useRef, useState } from "react";
import { m } from "motion/react";
import { Bell, Pause, Play, X } from "lucide-react";
import { audioHaptics } from "../../lib/audioHaptics";
import { WorkoutRestTimer } from "../../domain/WorkoutRestTimer";
import type { RestTimerState } from "../../services/RestTimerService";
import { formatWorkoutClock } from "./formatWorkoutClock";

/** Изолированный таймер отдыха внизу экрана — тикает только пока идёт отдых. */
export const WorkoutRestBar = memo(function WorkoutRestBar({
  restUntil,
  pausedRest,
  restSeconds,
  restLabel,
  soundEnabled,
  reducedMotion,
  notificationState,
  onEnableNotifications,
  onShift,
  onTogglePause,
  onSkip,
  onAnnounce,
}: {
  restUntil: number | null;
  pausedRest: number | null;
  restSeconds: number;
  restLabel?: string | null;
  soundEnabled: boolean;
  reducedMotion: boolean | null;
  notificationState?: RestTimerState | null;
  onEnableNotifications?: () => void;
  onShift: (seconds: number) => void;
  onTogglePause: () => void;
  onSkip: () => void;
  onAnnounce: (text: string) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [notifyBusy, setNotifyBusy] = useState(false);
  const announcedTimer = useRef<number | null>(null);
  const lastTickSecond = useRef<number | null>(null);
  const paused = pausedRest !== null;

  useEffect(() => {
    announcedTimer.current = null;
    lastTickSecond.current = null;
    if (paused || restUntil === null) return;
    const deadline = restUntil;
    const id = setInterval(sync, 500);
    function sync() {
      const time = Date.now();
      setNow(time);
      // Keep the expired deadline in the draft for the notification's +30 action.
      if (time >= deadline) clearInterval(id);
    }
    sync();
    const onVis = () => {
      if (document.visibilityState === "visible") sync();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [paused, restUntil]);

  const remaining = WorkoutRestTimer.remaining({ restUntil, pausedRest }, now);

  useEffect(() => {
    const audible = soundEnabled && document.visibilityState === "visible";
    if (!paused && restUntil !== null && remaining === 0 && announcedTimer.current !== restUntil) {
      announcedTimer.current = restUntil;
      onAnnounce("Отдых завершён");
      if (audible) audioHaptics.playTimerAlert();
    } else if (remaining > 0) {
      onAnnounce("");
      if (!paused && remaining <= 3 && audible && lastTickSecond.current !== remaining) {
        lastTickSecond.current = remaining;
        audioHaptics.playCountdownTick();
      }
    }
  }, [restUntil, paused, remaining, soundEnabled, onAnnounce]);

  if (remaining <= 0) return null;

  return (
    <m.section
      className="rest-bar"
      aria-label="Таймер отдыха"
      data-paused={paused}
      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0 : 0.16, ease: "easeOut" }}
    >
      <div className="rest-progress">
        <span
          style={{
            transform: `scaleX(${Math.min(1, remaining / Math.max(restSeconds, remaining, 1))})`,
          }}
        />
      </div>
      <div className="rest-body">
        <div className="rest-copy">
          <span>
            {paused
              ? "Отдых на паузе"
              : restLabel || "Отдых"}
          </span>
          <span className="rest-digits active" aria-live="off">
            {formatWorkoutClock(remaining)}
          </span>
        </div>
        <button type="button" aria-label="Минус 15 секунд" onClick={() => onShift(-15)}>
          −15
        </button>
        <button
          type="button"
          className="timer-plus"
          aria-label="Плюс 30 секунд"
          onClick={() => onShift(30)}
        >
          +30
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={
            paused
              ? "Продолжить таймер"
              : "Приостановить таймер"
          }
          onClick={onTogglePause}
        >
          {paused ? <Play size={20} /> : <Pause size={20} />}
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Пропустить отдых"
          onClick={onSkip}
        >
          <X size={20} />
        </button>
      </div>
      {notificationState?.supported &&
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
    </m.section>
  );
});
