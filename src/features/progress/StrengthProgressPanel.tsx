import { useMemo, useState } from "react";
import InteractiveStrengthChart, { type StrengthChartMode } from "../../components/InteractiveStrengthChart";
import { exerciseResults } from "../../domain/ExerciseResults";
import type { WeakLinkSource } from "../../domain/WeakLinkAnalyzer";
import { useSeriesGoals } from "../../hooks/useSeriesGoals";
import { SeriesGoalCard } from "./SeriesGoalCard";
import { ExerciseGuidance, RepetitionChart, VisitComparison } from "./ExerciseChanges";
import { ExerciseGoal } from "../../components/StrengthForecastCard";
import { SmartCoach } from "../../domain/SmartCoach";
import { GymInventoryStore } from "../../domain/GymInventory";
import { toProgressionInventory } from "../../domain/ProgressionEngine";
import { needsStation } from "../../domain/ExerciseProgress";
import type { DeloadPlanRecord } from "../../domain/DeloadPlan";
import type { Routine } from "../../lib/types";
import { useStorageRevision } from "../../lib/useNow";
import Select from "../../components/Select";
import { DateText } from "../../domain/DateText";
import { ExecutionIdentity } from "../../domain/ExecutionIdentity";
import { ImportOrigin } from "../../domain/ImportOrigin";
import { ProgressSeries } from "../../domain/ProgressSeries";
import { StrengthExercises } from "../../domain/StrengthExercises";
import { addCalendarDays } from "../../lib/calendar";
import { entryName, fmt, recordingSentence, type Workout } from "../../lib/model";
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
  onOpenWorkoutSource,
  demo, accountId, routines, deload, bodyMassKg,
}: {
  demo: boolean;
  accountId: string;
  routines: Routine[];
  deload?: DeloadPlanRecord | null;
  bodyMassKg: number | null;
  workouts: Workout[];
  timeZone?: string;
  today: string;
  exerciseKey: string | null;
  onExerciseChange: (key: string) => void;
  onOpenLibrary: () => void;
  onOpenWorkoutSource: (source: WeakLinkSource) => void;
}) {
  const [period, setPeriod] = useState<StrengthPeriod>("all");
  type ViewMode = StrengthChartMode | "repetitions";
  const [viewMode, setViewMode] = useState<ViewMode>("max");
  const [chosenLoad, setChosenLoad] = useState<number | null>(null);
  const options = useMemo(() => ({ timeZone, through: today }), [timeZone, today]);
  const exercises = useMemo(() => StrengthExercises.list(workouts, options), [workouts, options]);
  const selected = exercises.find((row) => row.key === exerciseKey) ?? exercises[0];
  const key = selected?.key;
  const days = STRENGTH_PERIODS.find(p => p.id === period)?.days;
  const from = days ? addCalendarDays(today, 1 - days) : undefined;
  const filteredPoints = useMemo(
    () => key ? ProgressSeries.strength(workouts, key, { ...options, from }) : [],
    [workouts, key, options, from],
  );
  const goals = useSeriesGoals(demo ? undefined : accountId);
  const latest = useMemo(() => key ? exerciseResults(workouts, options, key)[0] : undefined, [workouts, options, key]);
  const series = useMemo(() => key && from ? exerciseResults(workouts, { ...options, from }, key)[0] : latest,
    [workouts, key, options, from, latest]);
  const goal = goals.find(g => g.context === latest?.context);
  const guidance = goal ? latest : series;

  const storeRev = useStorageRevision(["tyaga:biomechanics-profile-change", "tyaga:joint-pain-change", "tyaga:nutrition-change",
    "tyaga:avoid-exercises-change", "tyaga:gym-inventory-change"]);
  const { coach, inventory } = useMemo(() => {
    void storeRev;
    return {
      coach: SmartCoach.analyze(workouts, routines, today, timeZone, undefined, accountId, deload,
        { seriesGoals: goals, currentBodyweightKg: bodyMassKg ?? undefined }).v2,
      inventory: toProgressionInventory(GymInventoryStore.read(accountId)),
    };
  }, [storeRev, workouts, routines, today, timeZone, accountId, deload, bodyMassKg, goals]);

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
  const rule = recordingSentence(we);
  const name = entryName(we);
  const availableModes: Array<{ id: ViewMode; label: string }> = [
    { id: "max", label: PRIMARY_MODE_LABEL[metric.kind] },
    ...(series && (metric.kind === "load" || metric.kind === "assistance")
      ? [{ id: "repetitions" as const, label: "Повторы" }] : []),
    ...(metric.e1rmEligible && filteredPoints.some((p) => p.e1rm > 0)
      ? [{ id: "e1rm" as const, label: "1ПМ" }]
      : []),
    ...(filteredPoints.some((p) => p.volume > 0)
      ? [{ id: "volume" as const, label: "Объём" }]
      : []),
  ];
  const effectiveMode = availableModes.some(m => m.id === viewMode) ? viewMode : "max";
  const load = chosenLoad !== null && series?.byLoad.has(chosenLoad) ? chosenLoad : series?.preferredLoad;
  const fixed = effectiveMode === "repetitions" && load !== undefined ? series?.byLoad.get(load) : undefined;
  const history = fixed ? fixed.map(({ workout, sets, best }) => ({
    id: workout.id, date: workout.date, sets, max: best.reps, reps: best.reps,
  })) : filteredPoints;
  const display = fixed ? {
    kind: "reps" as const, unit: "повт.", best: Math.max(...history.map(p => p.max)),
    change: history.length > 1 ? history.at(-1)!.max - history[0].max : null,
  } : metric;
  const labels = LABELS[display.kind];

  return (
    <div className="tel-panel">
      <section className="tel-card strength-progress-card">
        <h2>Динамика упражнения</h2>
        <Select
          searchable
          aria-label={`Упражнение: ${name}`}
          value={selected.key}
          onChange={next => { setChosenLoad(null); onExerciseChange(next); }}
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
        <p className="progress-caption">{rule}</p>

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

        {fixed && series && load !== undefined ? (
          <RepetitionChart key={`${selected.key}:${period}`} series={series} load={load} onLoad={setChosenLoad} />
        ) : <InteractiveStrengthChart
          key={`${selected.key}:${period}:${effectiveMode}`}
          points={filteredPoints}
          unit={metric.unit}
          isDuration={metric.kind === "duration"}
          exerciseName={name}
          mode={effectiveMode === "repetitions" ? "max" : effectiveMode}
          lowerIsBetter={metric.lowerIsBetter}
        />}

        <section aria-label="Показатели силы">
          <dl className="progress-metrics">
            <div>
              <dt>{labels.best}</dt>
              <dd>{display.best === null ? "—" : `${fmt(display.best)} ${display.unit}`}</dd>
            </div>
            <div>
              <dt>{labels.change}</dt>
              <dd>{display.change === null ? "—" : `${display.change > 0 ? "+" : ""}${fmt(display.change)} ${display.unit}`}</dd>
              <dd className="progress-caption">{display.change === null ? "Нужны две записи" : "От первой до последней записи"}</dd>
            </div>
            {!fixed && metric.e1rmEligible ? (
              <div>
                <dt>Расчётный 1ПМ</dt>
                <dd>{metric.lastSessionE1rm === null ? "—" : `${fmt(metric.lastSessionE1rm)} кг`}</dd>
                <dd className="progress-caption">По подходам последней тренировки</dd>
              </div>
            ) : null}
          </dl>
        </section>
        {!demo && latest && <SeriesGoalCard key={`${accountId}:${latest.context}`} accountId={accountId}
          goal={goal} series={series ?? latest} emptyPeriod={!series} load={fixed ? load : undefined} onOpen={onOpenWorkoutSource} />}
      </section>

      {guidance && <ExerciseGuidance key={`${accountId}:${guidance.context}`} accountId={accountId} series={guidance}
        visits={!goal && fixed ? fixed : guidance.top}
        context={{ today, routines, inventory, goal, pause: coach.painExerciseIds.has(guidance.entry.exerciseId)
          ? "У упражнения есть отметка боли. Повышение нагрузки не предлагаем."
          : coach.silenceActive ? `${coach.stateLabel}. Подсказка по прибавке временно отключена.` : null }} />}
      {series && <VisitComparison key={`${selected.key}:${period}:${fixed ? load : "top"}`} series={series}
        visits={fixed ?? series.top} fixed={!!fixed} onOpen={onOpenWorkoutSource} />}
      {series && !fixed && metric.e1rmEligible && !needsStation(series) && (
        <ExerciseGoal key={`${accountId}:${selected.key}`} series={series} accountId={accountId} today={today} />
      )}

      <details className="progress-disclosure" key={selected.key}>
        <summary>История · {quantity(history.length, "запись", "записи", "записей")}</summary>
        <ul className="bw-history-list progress-history">
          {history.slice().reverse().map((point) => (
            <li className="bw-history-row" key={point.id}>
              <div className="bw-history-left">
                <b>{fmt(point.max)} {display.unit}</b>
                <time dateTime={point.date}>{DateText.day(point.date)}</time>
              </div>
              <span className="progress-caption">
                {quantity(point.sets.length, "подход", "подхода", "подходов")}
                {display.kind === "load" || display.kind === "assistance" ? ` · ${point.reps} повт.` : ""}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
