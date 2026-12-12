import { calendarWeek, addCalendarDays, dateWindowLabel } from "../lib/calendar";
import { TrainingVolume } from "../domain/TrainingVolume";
import { useMemo } from "react";
import { Check } from "lucide-react";
import type { Workout } from "../lib/model";
import { quantityWord } from "../lib/quantity";
import { VolumeLabel } from "../domain/VolumeLabel";

export default function WeeklyActivityBar({
  workouts,
  today,
  timeZone,
}: {
  workouts: Workout[];
  today: string;
  timeZone?: string;
}) {
  const weekData = useMemo(() => {
    const window = calendarWeek(today);
    // `today` уже рассчитан по поясу журнала. Полная сетка Пн–Вс, факты — только по сегодня.
    const volume = TrainingVolume.sessions(workouts, { from: window.from, through: today, timeZone, includeFuture: true });
    const eligible = Array.from(volume.sessions.values(), ({ workout }) => workout);
    const days: {
      dateStr: string;
      dayName: string;
      dayNum: number;
      isToday: boolean;
      workouts: Workout[];
    }[] = [];

    const dayNames = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

    for (let i = 0; i < 7; i++) {
      const dateStr = addCalendarDays(window.from, i);
      const isToday = dateStr === today;
      const dayWorkouts = eligible.filter((w) => w.date === dateStr);
      days.push({
        dateStr,
        dayName: dayNames[i],
        dayNum: Number(dateStr.slice(-2)),
        isToday,
        workouts: dayWorkouts,
      });
    }

    return {
      days,
      range: dateWindowLabel(window),
      totalTonnage: volume.total,
      totalWorkouts: eligible.length,
      totalWorkingSets: volume.count,
      omitted: volume.omittedSets,
    };
  }, [workouts, timeZone, today]);

  const tonnageLabel = VolumeLabel.short(weekData.totalTonnage);

  return (
    <section className="weekly-activity-bar" aria-labelledby="week-activity-title">
      <div className="weekly-summary-header">
        <h2 id="week-activity-title">Текущая неделя (Пн–Вс)</h2>
        <span className="week-range">{weekData.range}</span>
      </div>
      <ol className="week-days-strip" role="list" aria-label="Дни недели">
        {weekData.days.map((day) => {
          const hasWorkout = day.workouts.length > 0;
          return (
            <li
              key={day.dateStr}
              className={`week-day-cell ${day.isToday ? "is-today" : ""} ${hasWorkout ? "has-workout" : ""}`}
              aria-current={day.isToday ? "date" : undefined}
              title={hasWorkout ? day.workouts.map((workout) => workout.name).join(", ") : undefined}
            >
              <span className="day-name">{day.dayName}</span>
              <time className="day-num" dateTime={day.dateStr}>
                {day.dayNum}
              </time>
              {hasWorkout ? (
                <>
                  <Check size={13} aria-hidden="true" />
                  <span className="sr-only">Есть тренировка</span>
                </>
              ) : (
                <span className="week-day-dash" aria-hidden="true" />
              )}
            </li>
          );
        })}
      </ol>
      <div className="weekly-stats-badges">
        <span className="stat-badge">
          <b>{weekData.totalWorkouts}</b>{" "}
          <span>{quantityWord(weekData.totalWorkouts, "тренировка", "тренировки", "тренировок")}</span>
        </span>
        <span
          className="stat-badge"
          title={weekData.totalTonnage > 0 ? undefined : VolumeLabel.reason(weekData.omitted)}
        >
          <b>{tonnageLabel}</b> <span>тоннаж</span>
        </span>
        <span className="stat-badge">
          <b>{weekData.totalWorkingSets}</b>{" "}
          <span>{quantityWord(weekData.totalWorkingSets, "подход", "подхода", "подходов")}</span>
        </span>
      </div>
    </section>
  );
}
