import { useState } from "react";
import {
  addCalendarDays,
  fmt,
  localDate,
  volumeSummary,
  type Workout,
} from "../lib/model";
import { DateText } from "../domain/DateText";
import { VolumeLabel } from "../domain/VolumeLabel";

/** Interactive 28-day daily tonnage chart: click bars or pick any date via the accessible select + live readout. */
export default function DailyVolumeChart({
  workouts,
  timeZone,
}: {
  workouts: Workout[];
  timeZone?: string;
}) {
  const today = localDate(new Date(), timeZone);
  const days = Array.from({ length: 28 }, (_, i) => {
    const date = addCalendarDays(today, -27 + i);
    return {
      date,
      day: Number(date.slice(8)),
      value: volumeSummary(
        workouts.filter((w) => w.date === date),
        "all",
        { timeZone },
      ).total,
    };
  });
  const totalVolume = days.reduce((sum, d) => sum + d.value, 0);
  const defaultDate =
    [...days].reverse().find((d) => d.value > 0)?.date ?? days.at(-1)?.date ?? today;
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const active = days.find((d) => d.date === selectedDate) ?? days.find((d) => d.date === defaultDate) ?? days.at(-1)!;
  const max = Math.max(...days.map((d) => d.value), 1);

  return (
    <figure
      className="volume-chart-wrap"
      aria-label={`Объём за 28 дней: ${fmt(totalVolume)} кг`}
    >
      <figcaption className="sr-only">
        Объём за 28 дней: {VolumeLabel.short(totalVolume)}
      </figcaption>
      <div className="volume-chart">
        <div className="volume-y" aria-hidden="true">
          <span>{fmt(max / 1000)} т</span>
          <span>{fmt(max / 2000)} т</span>
          <span>0</span>
        </div>
        <div className="volume-bars" aria-hidden="true">
          {days.map((d, i) => (
            <div
              className="bar-column"
              key={d.date}
              onClick={() => setSelectedDate(d.date)}
            >
              <div
                className={`bar${i >= 21 ? " recent" : ""}${active.date === d.date ? " is-selected" : ""}`}
                style={{
                  height: `${Math.max(d.value ? 5 : 2, (d.value / max) * 100)}%`,
                }}
              />
              <span>{i % 7 === 0 || i === 27 ? d.day : ""}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="volume-chart-detail">
        <label>
          День за 28 дней
          <select
            value={active.date}
            onChange={(e) => setSelectedDate(e.target.value)}
          >
            {days.map((d) => (
              <option key={d.date} value={d.date}>
                {DateText.day(d.date)}
                {d.value > 0 ? ` · ${VolumeLabel.short(d.value)}` : ""}
              </option>
            ))}
          </select>
        </label>
        <output aria-live="polite">
          {DateText.day(active.date)} ·{" "}
          {active.value > 0 ? VolumeLabel.short(active.value) : "Нет свободных весов"}
        </output>
      </div>
    </figure>
  );
}
