import { memo, useEffect, useId, useState } from "react";
import { Clock, Pause, Play } from "lucide-react";
import { WorkoutDuration } from "../../domain/WorkoutDuration";
import { elapsedMs, type Draft } from "../../lib/draft";
import { formatWorkoutClock } from "./formatWorkoutClock";

export const WorkoutAutoDuration = memo(function WorkoutAutoDuration({
  draft,
  retro,
  estimatedMinutes,
  disabled,
  onMinutesChange,
}: {
  draft: Draft;
  retro: boolean;
  estimatedMinutes: number | null;
  disabled: boolean;
  onMinutesChange: (minutes: number | null) => void;
}) {
  const manual = draft.manualDuration || draft.editing;
  const running = !manual && !retro && draft.clock.runningSince !== null;
  const id = useId();
  const [now, setNow] = useState(() => Date.now());
  const [editingEmpty, setEditingEmpty] = useState(false);

  useEffect(() => {
    if (!running) return;
    const sync = () => setNow(Date.now());
    const timer = setInterval(sync, 1000);
    const onVis = () => {
      if (document.visibilityState === "visible") sync();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [running]);

  const elapsedSec = Math.floor(elapsedMs(draft, now) / 1000);
  const autoMin = Math.max(1, Math.round(elapsedSec / 60));
  const suggested = retro ? estimatedMinutes : autoMin;
  const detail = manual
    ? draft.editing ? "Из записи · можно изменить" : "Сотри минуты, чтобы вернуться к расчёту."
    : retro
      ? estimatedMinutes === null ? "Укажи длительность или сначала отметь подходы." : `Оценка по подходам: ${estimatedMinutes} мин. Проверь перед сохранением.`
      : `${running ? "Идёт таймер" : "На паузе"} · ${formatWorkoutClock(elapsedSec)}`;
  const label = retro ? "Длительность записи, минуты" : "Длительность тренировки, минуты";

  return (
    <div className="workout-auto-duration">
      <div className="workout-auto-duration-head">
        <label className="workout-auto-duration-label" htmlFor={id}>
          <Clock size={14} aria-hidden="true" />
          Длительность, мин
        </label>
        <span className="workout-auto-pill">{manual ? "Вручную" : retro ? "Оценка" : "Авто"}</span>
      </div>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        max={WorkoutDuration.MAX_MINUTES}
        step="any"
        aria-label={label}
        aria-describedby={`${id}-hint`}
        disabled={disabled}
        value={manual && !editingEmpty ? draft.workout.duration : ""}
        placeholder={!manual && suggested !== null ? String(suggested) : undefined}
        onBlur={() => setEditingEmpty(false)}
        onChange={(event) => {
          const { value, valueAsNumber } = event.currentTarget;
          if (value === "") {
            setEditingEmpty(draft.editing);
            onMinutesChange(null);
          } else if (WorkoutDuration.isValid(valueAsNumber)) {
            setEditingEmpty(false);
            onMinutesChange(valueAsNumber);
          }
        }}
      />
      <small id={`${id}-hint`}>{detail}</small>
    </div>
  );
});

/** Изолированный живой таймер тренировки в шапке — тикает сам, не перерисовывая список упражнений. */
export const WorkoutLiveClock = memo(function WorkoutLiveClock({
  draft,
  manualClock,
  estimatedMinutes,
  saving,
  onTogglePause,
}: {
  draft: Draft;
  manualClock: boolean;
  estimatedMinutes: number | null;
  saving: boolean;
  onTogglePause: () => void;
}) {
  const running = !manualClock && draft.clock.runningSince !== null;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!running) return;
    const sync = () => setNow(Date.now());
    const id = setInterval(sync, 1000);
    const onVis = () => {
      if (document.visibilityState === "visible") sync();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", sync);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", sync);
    };
  }, [running]);

  const displayedMinutes = draft.editing || draft.manualDuration ? draft.workout.duration : estimatedMinutes;
  const valueText = manualClock
    ? displayedMinutes === null ? "—" : `${displayedMinutes} мин`
    : formatWorkoutClock(Math.floor(elapsedMs(draft, now) / 1000));
  const labelText = manualClock
    ? "Длительность"
    : draft.clock.runningSince === null
      ? "Счётчик · пауза"
      : "Счётчик";

  const content = (
    <>
      <b>
        <span
          aria-hidden="true"
          className={`live-rec-dot ${running ? "recording" : "paused"}`}
        />
        {valueText}
        {!draft.editing && !manualClock ? (
          <span className="clock-action-icon" aria-hidden="true">
            {running ? <Pause size={12} /> : <Play size={12} />}
          </span>
        ) : null}
      </b>
      <span className="hud-label">{labelText}</span>
    </>
  );

  if (draft.editing || manualClock) {
    return <span className="live-clock-badge">{content}</span>;
  }

  return (
    <button
      type="button"
      className="live-clock-badge is-interactive"
      disabled={saving}
      aria-label={
        running
          ? "Пауза таймера тренировки"
          : "Возобновить таймер тренировки"
      }
      title={running ? "Нажми, чтобы поставить на паузу" : "Нажми, чтобы продолжить таймер"}
      onClick={onTogglePause}
    >
      {content}
    </button>
  );
});
