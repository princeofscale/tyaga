import { useMemo, useState } from "react";
import InteractiveStrengthChart, { type StrengthChartMode } from "../../components/InteractiveStrengthChart";
import Select from "../../components/Select";
import { DateText } from "../../domain/DateText";
import { ExecutionIdentity } from "../../domain/ExecutionIdentity";
import { ImportOrigin } from "../../domain/ImportOrigin";
import { ProgressSeries } from "../../domain/ProgressSeries";
import { StrengthExercises } from "../../domain/StrengthExercises";
import { addCalendarDays } from "../../lib/calendar";
import { entryName, fmt, recordingNote, type Workout } from "../../lib/model";
import { quantity } from "../../lib/quantity";

type StrengthPeriod = "4w" | "12w" | "year" | "all";
const STRENGTH_PERIODS: ReadonlyArray<{ id: StrengthPeriod; label: string; days?: number }> = [
  { id: "4w", label: "4 нед.", days: 28 },
  { id: "12w", label: "12 нед.", days: 84 },
  { id: "year", label: "Год", days: 365 },
  { id: "all", label: "Всё" },
];
const PRIMARY_MODE_LABEL = {
  load: "Вес",
  reps: "Повторы",
  duration: "Время",
  assistance: "Помощь",
} as const;

const SIDES = { both: "обе стороны", left: "левая", right: "правая" } as const;
const LABELS = {
  load: { best: "Лучший вес", change: "Изменение веса" },
  reps: { best: "Макс. повторов", change: "Изменение повторов" },
  duration: { best: "Макс. время", change: "Изменение времени" },
  assistance: { best: "Мин. помощь", change: "Изменение помощи" },
} as const;

export default function StrengthProgressPanel({
  workouts,
  timeZone,
  today,
  exerciseKey,
  onExerciseChange,
  onOpenLibrary,
}: {
  workouts: Workout[];
  timeZone?: string;
  today: string;
  exerciseKey: string | null;
  onExerciseChange: (key: string) => void;
  onOpenLibrary: () => void;
}) {
  const [period, setPeriod] = useState<StrengthPeriod>("all");
  const [viewMode, setViewMode] = useState<StrengthChartMode>("max");
  const options = useMemo(() => ({ timeZone, through: today }), [timeZone, today]);
  const exercises = useMemo(() => StrengthExercises.list(workouts, options), [workouts, options]);
  const selected = exercises.find((row) => row.key === exerciseKey) ?? exercises[0];
  const key = selected?.key;
  const points = useMemo(
    () => (key ? ProgressSeries.strength(workouts, key, options) : []),
    [workouts, key, options],
  );
  const filteredPoints = useMemo(() => {
    const spec = STRENGTH_PERIODS.find((p) => p.id === period);
    if (!spec?.days) return points;
    const cutoff = addCalendarDays(today, 1 - spec.days);
    return points.filter((p) => p.date >= cutoff);
  }, [points, period, today]);

  if (!selected) {
    return (
      <section className="tel-card empty-state">
        <h2>Нет рабочих подходов</h2>
        <p>Здесь появится динамика упражнений из журнала.</p>
        <button type="button" className="button primary" onClick={onOpenLibrary}>Открыть каталог</button>
      </section>
    );
  }

  const { we } = selected;
  const metric = ProgressSeries.summary(we, filteredPoints);
  const labels = LABELS[metric.kind];
  const rule = recordingNote(we);
  const name = entryName(we);
  const availableModes: Array<{ id: StrengthChartMode; label: string }> = [
    { id: "max", label: PRIMARY_MODE_LABEL[metric.kind] },
    ...(metric.e1rmEligible && filteredPoints.some((p) => p.e1rm > 0)
      ? [{ id: "e1rm" as const, label: "1ПМ" }]
      : []),
    ...(filteredPoints.some((p) => p.volume > 0)
      ? [{ id: "volume" as const, label: "Объём" }]
      : []),
  ];
  const effectiveMode: StrengthChartMode = availableModes.some((m) => m.id === viewMode)
    ? viewMode
    : "max";

  return (
    <div className="tel-panel">
      <section className="tel-card strength-progress-card">
        <h2>Динамика упражнения</h2>
        <Select
          searchable
          aria-label={`Упражнение: ${name}`}
          value={selected.key}
          onChange={onExerciseChange}
          options={exercises.map(({ key, we }) => {
            const identity = ExecutionIdentity.describe(we);
            return {
              value: key,
              label: [
                entryName(we),
                (we.catalogRevision ?? 1) === 1 ? "старое правило веса" : "",
                we.machineInstanceId ? "" : we.equipmentNote,
                identity,
                ImportOrigin.label(we),
                we.performedSides && !identity.includes("сторона") ? SIDES[we.performedSides] : "",
              ].filter(Boolean).join(" · "),
            };
          })}
        />
        {rule ? <p className="progress-caption">{rule}</p> : null}

        <div className="strength-controls-row">
          <div className="tel-pill-row is-wrap" role="group" aria-label="Период динамики">
            {STRENGTH_PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="tel-pill-btn"
                aria-pressed={period === p.id}
                onClick={() => setPeriod(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
          {availableModes.length > 1 ? (
            <div className="tel-pill-row is-wrap" role="group" aria-label="Метрика графика">
              {availableModes.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="tel-pill-btn"
                  aria-pressed={effectiveMode === m.id}
                  onClick={() => setViewMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <InteractiveStrengthChart
          key={`${selected.key}:${period}:${effectiveMode}`}
          points={filteredPoints}
          unit={metric.unit}
          isDuration={metric.kind === "duration"}
          exerciseName={name}
          mode={effectiveMode}
          lowerIsBetter={metric.lowerIsBetter}
        />

        <section aria-label="Показатели силы">
          <dl className="progress-metrics">
            <div>
              <dt>{labels.best}</dt>
              <dd>{metric.best === null ? "—" : `${fmt(metric.best)} ${metric.unit}`}</dd>
            </div>
            <div>
              <dt>{labels.change}</dt>
              <dd>{metric.change === null ? "—" : `${metric.change > 0 ? "+" : ""}${fmt(metric.change)} ${metric.unit}`}</dd>
              <dd className="progress-caption">{metric.change === null ? "Нужны две записи" : "От первой до последней записи"}</dd>
            </div>
            {metric.e1rmEligible ? (
              <div>
                <dt>Расчётный 1ПМ</dt>
                <dd>{metric.lastSessionE1rm === null ? "—" : `${fmt(metric.lastSessionE1rm)} кг`}</dd>
                <dd className="progress-caption">По подходам последней тренировки</dd>
              </div>
            ) : null}
          </dl>
        </section>
      </section>

      <details className="progress-disclosure" key={selected.key}>
        <summary>История · {quantity(filteredPoints.length, "запись", "записи", "записей")}</summary>
        <ul className="bw-history-list progress-history">
          {filteredPoints.slice().reverse().map((point) => (
            <li className="bw-history-row" key={point.id}>
              <div className="bw-history-left">
                <b>{fmt(point.max)} {metric.unit}</b>
                <time dateTime={point.date}>{DateText.day(point.date)}</time>
              </div>
              <span className="progress-caption">
                {quantity(point.sets.length, "подход", "подхода", "подходов")}
                {metric.kind === "load" || metric.kind === "assistance" ? ` · ${point.reps} повт.` : ""}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
