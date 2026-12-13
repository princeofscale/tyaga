import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DateText } from "../domain/DateText";
import { DAY_NAMES } from "../domain/TrainingProgram";
import { TrainingVolume } from "../domain/TrainingVolume";
import { VolumeLabel } from "../domain/VolumeLabel";
import { addCalendarDays, calendarWeek } from "../lib/calendar";
import { workingSets } from "../lib/quantity";
import type { Workout } from "../lib/types";

const WINDOW = 6 * 7;

type Day = { names: string[]; sets: number; kg: number };

/** A paged view of the journal, independent of the comparison window above it. */
export default function TrainingCalendarCard({
  workouts,
  today,
  timeZone,
}: {
  workouts: Workout[];
  today: string;
  timeZone: string;
}) {
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState("");
  const from = addCalendarDays(calendarWeek(today).from, 7 - WINDOW - offset);
  const through = addCalendarDays(from, WINDOW - 1);
  const { byDate, first } = useMemo(() => {
    const byDate = new Map<string, Day>();
    let first = today;
    for (const { workout, count, kg } of TrainingVolume.sessions(workouts, {
      timeZone,
      through: today,
    }).sessions.values()) {
      const { date, name } = workout;
      if (date < first) first = date;
      const day = byDate.get(date) ?? { names: [], sets: 0, kg: 0 };
      day.names.push(name);
      day.sets += count;
      day.kg += kg;
      byDate.set(date, day);
    }
    return { byDate, first };
  }, [workouts, timeZone, today]);
  const dates = Array.from({ length: WINDOW }, (_, i) => addCalendarDays(from, i));
  const selected = dates.includes(picked)
    ? picked
    : (dates
        .slice()
        .reverse()
        .find((date) => byDate.has(date)) ?? from);
  const detail = byDate.get(selected);
  const max = Math.max(1, ...dates.map((date) => byDate.get(date)?.sets ?? 0));
  if (!byDate.size) return null;

  return (
    <section className="training-calendar" aria-label="Календарь журнала">
      <header>
        <h2>Календарь журнала</h2>
        <div className="training-window">
          <button
            type="button"
            className="icon-button"
            aria-label="На шесть недель назад"
            disabled={from <= first}
            onClick={() => setOffset(offset + WINDOW)}
          >
            <ChevronLeft size={17} />
          </button>
          <span>
            {DateText.dayInYear(from, through.slice(0, 4))} — {DateText.day(through)}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label="На шесть недель вперёд"
            disabled={!offset}
            onClick={() => setOffset(offset - WINDOW)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </header>
      <div className="heatmap-wrapper heatmap-grid journal-in" key={from}>
        {DAY_NAMES.map((day) => (
          <span key={day} aria-hidden="true">
            {day}
          </span>
        ))}
        {dates.map((date, index) => {
          const day = byDate.get(date);
          const dateText = DateText.day(date);
          return (
            <button
              key={date}
              type="button"
              className="heat-cell"
              disabled={date > today}
              aria-current={date === today ? "date" : undefined}
              aria-label={dateText + (day ? `: ${workingSets(day.sets)}` : "")}
              aria-pressed={selected === date}
              onClick={() => setPicked(date)}
            >
              {day && <i aria-hidden="true" style={{ opacity: 0.18 + (0.55 * day.sets) / max }} />}
              <small>{DAY_NAMES[index % 7]}</small>
              {Number(date.slice(8))}
            </button>
          );
        })}
      </div>
      <div className="heatmap-detail-card" role="status">
        <time dateTime={selected}>{DateText.day(selected)}</time>
        {detail ? (
          <div className="journal-in" key={selected}>
            <strong>{detail.names.join(" · ")}</strong>
            <p>{workingSets(detail.sets)}</p>
            <p>Тоннаж · {VolumeLabel.kilograms(detail.kg)}</p>
          </div>
        ) : (
          <p>Нет рабочих подходов</p>
        )}
      </div>
    </section>
  );
}
