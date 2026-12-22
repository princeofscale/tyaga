import { memo, useEffect, useRef, useState } from "react";
import { m } from "motion/react";
import { ChevronDown, Pause, Play, X } from "lucide-react";
import type { DraftRestRecommendation } from "../../lib/draft";
import { audioHaptics } from "../../lib/audioHaptics";
import { WorkoutRestTimer } from "../../domain/WorkoutRestTimer";
import { formatWorkoutClock } from "./formatWorkoutClock";

/** Изолированный таймер отдыха внизу экрана — тикает только пока идёт отдых. */
export const WorkoutRestBar = memo(function WorkoutRestBar({
  restUntil,
  pausedRest,
  restSeconds,
  recommendation,
  sourceSetId,
  soundEnabled,
  reducedMotion,
  onShift,
  onTogglePause,
  onSkip,
  onAnnounce,
}: {
  restUntil: number | null;
  pausedRest: number | null;
  restSeconds: number;
  recommendation?: DraftRestRecommendation;
  sourceSetId?: string;
  soundEnabled: boolean;
  reducedMotion: boolean | null;
  onShift: (seconds: number) => void;
  onTogglePause: () => void;
  onSkip: () => void;
  onAnnounce: (text: string) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const announcedTimer = useRef<number | null>(null);
  const lastTickSecond = useRef<number | null>(null);
  const paused = pausedRest !== null;

  useEffect(() => {
    announcedTimer.current = null;
    lastTickSecond.current = null;
    if (paused || restUntil === null) return;
    const deadline = restUntil;
    let timer: number | undefined;
    function sync() {
      const time = Date.now();
      setNow(time);
      // Draw only at changes to the displayed second. Keep an expired
      // deadline in the draft for the notification's +30 action.
      const left = deadline - time;
      if (left > 0) timer = window.setTimeout(sync, left % 1000 || 1000);
    }
    function onVis() {
      window.clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      // Do not play a second alarm on return from a native notification,
      // or chime when opening a previously finished rest from history.
      if (deadline <= Date.now()) announcedTimer.current = deadline;
      sync();
    }
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [paused, restUntil]);

  const remaining = WorkoutRestTimer.remaining({ restUntil, pausedRest }, now);

  useEffect(() => {
    const visible = document.visibilityState === "visible";
    if (!paused && restUntil !== null && remaining === 0 && announcedTimer.current !== restUntil) {
      announcedTimer.current = restUntil;
      onAnnounce("Отдых завершён");
      if (visible) audioHaptics.playTimerAlert();
    } else if (remaining > 0) {
      onAnnounce("");
      if (!paused && remaining <= 3 && visible && soundEnabled && lastTickSecond.current !== remaining) {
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
      {recommendation?.reason && (
        <details key={sourceSetId} className="rest-advice">
          <summary>
            <span>{recommendation.label}</span>
            <span>Почему?<ChevronDown size={16} aria-hidden="true" /></span>
          </summary>
          <p>{recommendation.reason}</p>
        </details>
      )}
      <div className="rest-body">
        <div className="rest-copy">
          {(paused || !recommendation?.reason) && (
            <span className="rest-status">{paused ? "Отдых на паузе" : recommendation?.label || "Отдых"}</span>
          )}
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
          aria-label="Плюс 15 секунд"
          onClick={() => onShift(15)}
        >
          +15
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
    </m.section>
  );
});
