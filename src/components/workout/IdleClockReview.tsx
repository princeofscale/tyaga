import { useEffect, useRef, useState } from "react";
import { WorkoutIdleClock } from "../../domain/WorkoutIdleClock";

export function IdleClockReview({ elapsedMs, onResolve }: {
  elapsedMs: number;
  onResolve: (minutes: number, resume: boolean) => void;
}) {
  const suggested = Math.max(1, Math.min(1440, Math.round(elapsedMs / 60_000)));
  const [text, setText] = useState(String(suggested));
  const minutes = Number(text);
  const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);
  return (
    <section ref={panel} tabIndex={-1} className="panel idle-clock-review" aria-label="Автопауза тренировки">
      <h2>Таймер на паузе</h2>
      <p>В тренировке {WorkoutIdleClock.idleMinutes} минут не было изменений. Подходы на месте. Время посчитано до последнего действия — если тренировался дольше, поправь минуты.</p>
      <label>Длительность, мин
        <input type="number" min="1" max="1440" step="1" inputMode="numeric" value={text}
          aria-invalid={!valid} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="button-group">
        <button type="button" className="button primary" disabled={!valid} onClick={() => onResolve(minutes, false)}>Принять время</button>
        <button type="button" className="button secondary" disabled={!valid} onClick={() => onResolve(minutes, true)}>Продолжить отсчёт</button>
      </div>
      <small>«Принять время» оставит таймер на паузе. Проверь подходы и нажми «Завершить».</small>
    </section>
  );
}
