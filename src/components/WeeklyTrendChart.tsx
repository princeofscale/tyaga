import { useMemo, useState, type CSSProperties } from "react";
import { ProgressOverview, type WeekBucket } from "../domain/ProgressOverview";
import { DateText } from "../domain/DateText";
import { VolumeLabel } from "../domain/VolumeLabel";
import { addCalendarDays } from "../lib/calendar";
import { quantity } from "../lib/quantity";

type TrendMetric = "sets" | "volume" | "workouts";

const METRICS: ReadonlyArray<{ id: TrendMetric; label: string; title: string }> = [
  { id: "sets", label: "Подходы", title: "Подходы по неделям" },
  { id: "volume", label: "Тоннаж", title: "Тоннаж по неделям" },
  { id: "workouts", label: "Тренировки", title: "Тренировки по неделям" },
];

const weekLabel = ({ from, through }: WeekBucket) =>
  from === through ? DateText.day(from) : DateText.day(from) + " — " + DateText.day(through);

export default function WeeklyTrendChart({ buckets }: { buckets: WeekBucket[] }) {
  const [selectedStart, setSelectedStart] = useState<string | null>(null);
  const [metric, setMetric] = useState<TrendMetric>("sets");
  const valueOf = (bucket: WeekBucket) =>
    metric === "volume" ? bucket.volumeKg : metric === "workouts" ? bucket.workouts : bucket.sets;
  const max = Math.max(1, ...buckets.map(valueOf));
  const empty = buckets.filter((bucket) => !bucket.workouts).length;
  const active = buckets.find((bucket) => bucket.start === selectedStart) ?? buckets.at(-1);
  const meta = METRICS.find((m) => m.id === metric) ?? METRICS[0];
  const axis = useMemo(() => {
    const labels = ProgressOverview.axis(buckets);
    const step = Math.max(1, Math.ceil(labels.length / 8));
    return labels.filter((_, index) => index % step === 0);
  }, [buckets]);
  const years = useMemo(() => {
    const labels: { index: number; text: string }[] = [];
    buckets.forEach((bucket, index) => {
      const year = addCalendarDays(bucket.start, 3).slice(0, 4);
      if (labels.at(-1)?.text !== year) labels.push({ index, text: year });
    });
    return labels;
  }, [buckets]);
  if (!active) return null;
  const total = buckets.length;
  const barGap = total > 80 ? "0px" : total > 24 ? "1px" : total > 10 ? "3px" : undefined;

  return (
    <figure className="weekly-trend" aria-label={meta.title}>
      <figcaption className="weekly-trend-head">
        <h2>{meta.title}</h2>
        <span title="Календарные недели (пн–вс), включая неполные в начале и конце периода">Пустых недель: {empty} из {total}</span>
      </figcaption>
      <div className="tel-pill-row is-wrap weekly-trend-metrics" role="group" aria-label="Показатель по неделям">
        {METRICS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="tel-pill-btn"
            aria-pressed={metric === item.id}
            onClick={() => setMetric(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div
        className="weekly-trend-bars"
        style={barGap ? ({ "--trend-gap": barGap } as CSSProperties) : undefined}
        aria-hidden="true"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || !buckets.length) return;
          const idx = Math.max(
            0,
            Math.min(buckets.length - 1, Math.floor(((event.clientX - rect.left) / rect.width) * buckets.length)),
          );
          setSelectedStart(buckets[idx].start);
        }}
      >
        {buckets.map((bucket) => {
          const val = valueOf(bucket);
          const heightPct = bucket.workouts ? Math.max(4, (val / max) * 100) : 0;
          return (
            <i
              key={bucket.start}
              className={(bucket.workouts ? "" : "empty") + (active.start === bucket.start ? " is-selected" : "")}
              style={bucket.workouts ? { height: `${heightPct}%` } : undefined}
              onClick={(event) => {
                event.stopPropagation();
                setSelectedStart(bucket.start);
              }}
            />
          );
        })}
      </div>
      <div className="weekly-trend-axis" aria-hidden="true">
        {axis.map((label) => {
          const pct = (label.index / total) * 100;
          return (
            <span
              key={label.index}
              style={{
                left: `${pct}%`,
                ...(pct > 84 ? { transform: "translateX(-100%)" } : undefined),
              }}
            >
              {label.text.slice(0, 3)}
            </span>
          );
        })}
      </div>
      <div className="weekly-trend-years" aria-hidden="true">
        {years.map((year) => {
          const pct = (year.index / total) * 100;
          return (
            <span
              key={year.text}
              style={{
                left: `${pct}%`,
                ...(pct > 84 ? { transform: "translateX(-100%)" } : undefined),
              }}
            >
              {year.text}
            </span>
          );
        })}
      </div>
      <div className="weekly-trend-detail">
        <label>
          Неделя на графике
          <select value={active.start} onChange={(event) => setSelectedStart(event.target.value)}>
            {buckets.map((bucket) => <option key={bucket.start} value={bucket.start}>{weekLabel(bucket)}</option>)}
          </select>
        </label>
        <output>
          {active.workouts
            ? quantity(active.workouts, "тренировка", "тренировки", "тренировок") + " · "
              + quantity(active.sets, "подход", "подхода", "подходов") + " · тоннаж: " + VolumeLabel.short(active.volumeKg)
            : "Нет тренировок"}
        </output>
      </div>
    </figure>
  );
}
