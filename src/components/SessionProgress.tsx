import { useMemo } from "react";
import { ChartNoAxesCombined, ChevronDown } from "lucide-react";
import { DateText } from "../domain/DateText";
import { ExecutionIdentity } from "../domain/ExecutionIdentity";
import { SessionComparison, type SessionBaseline, type SessionExerciseComparison } from "../domain/SessionComparison";
import { fmt, recordingLabel, type Workout } from "../lib/model";
import { goalCaption, goalLabel } from "../domain/SeriesGoals";
import { useSeriesGoals } from "../hooks/useSeriesGoals";
import { quantity } from "../lib/quantity";

const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;
const count = (n: number) => quantity(n, "подход", "подхода", "подходов");

function totalLabel(row: SessionExerciseComparison) {
  const unit = row.metricKind === "duration" ? "с" : "повт.";
  return `${signed(row.totalDelta!)} ${unit} за ${count(row.after.sets.length)}`;
}

function changeLabel(row: SessionExerciseComparison) {
  if (row.trend === "station") return "Проверь, что тренажёр тот же";
  if (row.trend === "mixed") {
    if (row.before.load === row.after.load) return "Лучший подход и сумма изменились по-разному";
    if (row.metricKind === "assistance") return row.after.load < row.before.load ? "Меньше помощи, меньше повторов" : "Больше помощи, больше повторов";
    return row.after.load > row.before.load ? "Вес вырос, повторов меньше" : "Вес снизился, повторов больше";
  }
  if (row.totalDelta) return totalLabel(row);
  if (!row.deltaLabel) return "Лучший подход без изменений";
  return row.deltaLabel.replace("e1RM", "Расчётный 1ПМ");
}

function CompareRow({ row, onStrength }: {
  row: SessionBaseline | SessionExerciseComparison;
  onStrength: (key: string) => void;
}) {
  const { entry, name, after, metricKind } = row;
  const match = "before" in row ? row : null;
  const timed = metricKind === "duration";
  const note = [ExecutionIdentity.describe(entry), !entry.machineInstanceId && entry.equipmentNote,
    entry.performedSides && entry.performedSides !== "both" && "повторы на сторону"].filter(Boolean).join(" · ");
  const unit = !timed && metricKind !== "reps" ? recordingLabel(entry) : "";
  const sequence = (visit: typeof after) => visit.sets.map(s => timed ? s.durationSeconds : s.reps).join(" + ");
  const before = match?.before;
  const showSequence = before && before.load === after.load && (before.sets.length > 1 || after.sets.length > 1);
  const sameDay = before && before.workout.date === after.workout.date;
  return <li className="session-compare-row">
    <div className="session-compare-head">
      <strong>{name}</strong>
      <button type="button" className="text-button" aria-label={`График: ${name}${note ? ` · ${note}` : ""}`}
        onClick={() => onStrength(row.key)}><ChartNoAxesCombined size={16} aria-hidden="true" /> График</button>
    </div>
    {note && <small>{note}</small>}
    {before && <small>{sameDay ? "Ранее в тот же день" : DateText.day(before.workout.date)} · «{before.workout.name}»</small>}
    <div className="session-compare-vals">
      <span>{unit && <small>{unit === "кг" ? "Вес, кг" : unit} × повторы</small>}{match && `${match.previousLabel} → `}<b>{row.currentLabel}</b></span>
      {match ? <em className={`session-compare-delta is-${match.trend}`}>{changeLabel(match)}</em> : <em>Точка отсчёта</em>}
    </div>
    {showSequence && <small>{sequence(before)} → {sequence(after)} {timed ? "с" : "повт."}
      {match.totalDelta === null ? " · число подходов разное, суммы не сравниваем"
        : ` · всего ${before.total} → ${after.total}`}</small>}
    {row.goalAttempt && <div className="session-series-goal">
      <small>Текущая цель · {goalLabel(row.goalAttempt.goal)}</small>
      <strong>{goalCaption(row.goalAttempt)}</strong>
      <small>{row.goalAttempt.missing.map((gap, i) => `№${i + 1}: ${!gap ? "готово" : !row.goalAttempt!.visit.sets[i] ? "нет подхода" : `не хватает ${gap} повт.`}`).join(" · ")}</small>
    </div>}
    {match?.trend === "mixed" && match.totalDelta !== null && <small>{totalLabel(match)}</small>}
    {row.bestAtLoad && <strong className="session-best-reps">Рекорд повторов{metricKind === "reps" ? " со своим весом" :
      metricKind === "assistance" ? " с этой помощью" : " на этом весе"}</strong>}
    {before && !timed && before.best.rir !== null && after.best.rir !== null && before.best.rir !== after.best.rir &&
      <small>Запас в лучшем подходе: {fmt(before.best.rir)} → {fmt(after.best.rir)} повт.</small>}
  </li>;
}

/** Одинаковая сводка сразу после сохранения и в любой выбранной записи истории. */
export default function SessionProgress({ accountId, workout, history, timeZone, onStrength, compact = false }: {
  accountId?: string;
  workout: Workout;
  history: Workout[];
  timeZone?: string;
  onStrength: (key: string) => void;
  compact?: boolean;
}) {
  const goals = useSeriesGoals(accountId);
  const report = useMemo(() => SessionComparison.compare(workout, history, timeZone, goals), [workout, history, timeZone, goals]);
  if (!report) return null;
  const { exercises, baselines, previousDate, previousName, setsDelta, volumeDeltaPct } = report;
  const gains = exercises.filter(row => row.trend === "up");
  const lead = gains[0];
  const summary = gains.length > 1 ? `С прибавкой: ${gains.length} из ${exercises.length}`
    : lead ? `${lead.name} · ${changeLabel(lead)}`
      : exercises.length === 1 ? changeLabel(exercises[0])
        : exercises.length ? `Сравнений: ${exercises.length}` : "Первая запись для сравнения";
  const hits = [...exercises, ...baselines].filter(row => row.goalAttempt?.remaining === 0);
  return <details className="session-compare">
    <summary><span><strong>Прогресс за тренировку</strong><small>{summary}</small>
      {hits.length > 0 && <small>{hits.length === 1 ? `Цель выполнена · ${hits[0].name}` : `Выполнено целей: ${hits.length}`}</small>}
    </span><ChevronDown size={18} aria-hidden="true" /></summary>
    <p>{DateText.day(workout.date)} · «{workout.name}»</p>
    {exercises.length > 0 && <p>Для каждого движения — последний раз в том же варианте.{workout.routineId && " Сначала ищем в этой программе, затем во всём журнале."} Берём самый тяжёлый рабочий вес или минимальную помощь, на этой отметке — лучший подход. Разминку, разгрузку и специальные подходы пропускаем.</p>}
    <ul className="session-compare-list">
      {[...exercises, ...baselines].map(row => <CompareRow key={row.key} row={row} onStrength={onStrength} />)}
    </ul>
    {compact && previousDate && setsDelta !== null && <p>Вся тренировка по сравнению с «{previousName}» за {DateText.day(previousDate)}:
      {` ${setsDelta ? `${signed(setsDelta)} раб. подх.` : "столько же рабочих подходов"}`}
      {volumeDeltaPct !== null && ` · рабочий тоннаж свободных весов ${signed(volumeDeltaPct)}%`}.</p>}
  </details>;
}
