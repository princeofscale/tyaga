import { useMemo, useRef, useState } from "react";
import { ChevronRight, Target } from "lucide-react";
import ProgressChart from "../../components/ProgressChart";
import { DateText } from "../../domain/DateText";
import { needsStation } from "../../domain/ExerciseProgress";
import { exerciseResults, type ExerciseResults } from "../../domain/ExerciseResults";
import { buildGoal, goalCaption as caption, goalLabel, goalProgress, SeriesGoals, type GoalAttempt, type GoalInput, type SeriesGoal } from "../../domain/SeriesGoals";
import type { WeakLinkSource } from "../../domain/WeakLinkAnalyzer";
import { recordingLabel, type Workout } from "../../lib/model";
import { useSeriesGoals as useGoals } from "../../hooks/useSeriesGoals";
const rule = "Считаем первые рабочие подходы на указанной отметке за одну тренировку. Лишние повторы в одном подходе не заменяют недостающие в другом.";
const saveError = "Не удалось сохранить изменения. Проверь доступ к памяти устройства.";

function RemoveGoal({ accountId, goal, onRemoved }: { accountId: string; goal: SeriesGoal; onRemoved?: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!confirm) return <button className="text-button" type="button" onClick={() => setConfirm(true)}>Удалить цель</button>;
  return <div className="series-actions">
    <span>Удалить цель? Записи тренировок останутся.</span>
    <button className="button secondary" type="button" onClick={() => {
      try { SeriesGoals.update(accountId, goal.context, null); onRemoved?.(); } catch { setFailed(true); }
    }}>Да, удалить цель</button>
    <button className="text-button" type="button" onClick={() => setConfirm(false)}>Оставить</button>
    {failed && <span role="alert">{saveError}</span>}
  </div>;
}

function GoalForm({ accountId, series, goal, initialLoad, onClose }: {
  accountId: string; series: ExerciseResults; goal?: SeriesGoal; initialLoad: number; onClose: () => void;
}) {
  const load = goal?.load ?? initialLoad;
  const latest = series.byLoad.get(load)?.at(-1);
  const [input, setInput] = useState<GoalInput>({ load: String(load).replace(".", ","),
    count: String(goal?.count ?? Math.min(latest?.sets.length ?? 3, 20)), reps: String(goal?.reps ?? latest?.best.reps ?? 8) });
  const [error, setError] = useState("");
  const field = (key: keyof GoalInput, label: string) => <label>{label}
    <input type="text" inputMode={key === "load" ? "decimal" : "numeric"} autoComplete="off" value={input[key]}
      onChange={event => { setInput({ ...input, [key]: event.target.value }); setError(""); }} />
  </label>;
  return <form className="series-editor" onSubmit={event => {
    event.preventDefault();
    let next: SeriesGoal;
    try { next = buildGoal(series, input); } catch (e) { setError((e as Error).message); return; }
    try { SeriesGoals.update(accountId, series.context, next); onClose(); } catch (e) {
      setError(e instanceof Error && !(e instanceof DOMException) && !(e instanceof SyntaxError) ? e.message : saveError);
    }
  }}>
    <div className="series-fields">
      {series.spec.loadMode !== "bodyweight" && field("load", `Нагрузка, ${recordingLabel(series.entry)}`)}
      {field("count", "Подходы")}
      {field("reps", series.spec.repsMode === "per_side" ? "Повторы на сторону" : "Повторы в каждом")}
    </div>
    <p className="progress-caption">{rule} Цель не меняет программу и рабочие веса.</p>
    {error && <span role="alert">{error}</span>}
    <div className="series-actions">
      <button type="submit" className="button primary">Сохранить цель</button>
      <button type="button" className="text-button" onClick={onClose}>Отмена</button>
      {goal && <RemoveGoal accountId={accountId} goal={goal} onRemoved={onClose} />}
    </div>
  </form>;
}

function Attempt({ attempt }: { attempt: GoalAttempt }) {
  const { goal, visit, missing } = attempt;
  return <div className="series-attempt" role="status">
    <strong>{caption(attempt)}</strong>
    <span>Последняя попытка · {DateText.day(visit.workout.date)} · подходы: {attempt.completeSets} из {goal.count}</span>
    <ol className="series-sets" aria-label="Выполнение по подходам">
      {missing.map((gap, i) => <li key={i} className={gap ? "" : "is-complete"}>
        <span>№{i + 1}</span><b>{visit.sets[i]?.reps ?? "—"} / {goal.reps}</b>
        <span>{!gap ? "Готово" : !visit.sets[i] ? "Нет подхода" : `Не хватает ${gap} повт.`}</span>
      </li>)}
    </ol>
    {visit.sets.length > goal.count && <span>Подходы сверх цели не учитываем.</span>}
  </div>;
}

function GoalHistory({ goal, series, onOpen }: { goal: SeriesGoal; series: ExerciseResults; onOpen: (source: WeakLinkSource) => void }) {
  const { attempts, last, best, firstHit } = goalProgress(series, goal);
  const [expanded, setExpanded] = useState(false);
  if (!last) return <p className="progress-caption">За выбранный период на этой отметке ещё нет подходов. Тренировки с другой нагрузкой не учитываем.</p>;
  return <>
    <Attempt attempt={last} />
    {firstHit && <p className="progress-caption">Первое выполнение за период: {DateText.day(firstHit.visit.workout.date)}</p>}
    {!firstHit && best && best.credit > last.credit && <p className="progress-caption">Лучшая попытка за период: {best.credit} повт. в зачёт · {DateText.day(best.visit.workout.date)}</p>}
    <details className="series-history" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>График попыток · {attempts.length}</summary>
      {expanded && <>
        <p className="progress-caption">{rule}</p>
        <ProgressChart label={`Выполнение цели: ${goal.name}`} goal={goal.count * goal.reps} unit="повт."
          secondaryLabel="Подходы" legend="Повторы в зачёт цели" selectLabel="Выбрать попытку" points={attempts.map(a => ({
            id: a.visit.workout.id, date: a.visit.workout.date, value: a.credit,
            detail: a.missing.map((_, i) => a.visit.sets[i]?.reps ?? "—").join(" + "),
            note: `${a.visit.workout.name} · ${caption(a)}`,
          }))} onOpenPoint={id => {
            const attempt = attempts.find(a => a.visit.workout.id === id)!;
            const index = attempt.missing.findIndex(n => n > 0);
            const { workout, sets } = attempt.visit;
            onOpen({ workout, setId: sets[Math.min(index < 0 ? goal.count - 1 : index, sets.length - 1)].id });
          }} />
      </>}
    </details>
  </>;
}

export function SeriesGoalCard({ accountId, series, goal, load, onOpen, emptyPeriod }: {
  accountId: string; series: ExerciseResults; goal?: SeriesGoal; load?: number; onOpen: (source: WeakLinkSource) => void; emptyPeriod: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const edit = useRef<HTMLButtonElement>(null);
  if (needsStation(series)) return <p className="progress-caption">Для цели на серию укажи тренажёр при записи упражнения.</p>;
  return <section className="series-goal" aria-label="Цель на серию">
    <div className="series-actions">
      <h3><Target size={18} aria-hidden="true" />Цель на серию</h3>
      {!editing && <button className="text-button" type="button" ref={edit} onClick={() => setEditing(true)}>
        {goal ? "Изменить цель" : "Задать цель"}
      </button>}
    </div>
    {editing ? <GoalForm accountId={accountId} goal={goal} series={series} initialLoad={load ?? series.top.at(-1)!.load}
      onClose={() => { setEditing(false); requestAnimationFrame(() => edit.current?.focus({ preventScroll: true })); }} />
      : goal ? <>
        <strong className="series-target">{goalLabel(goal)}</strong>
        {emptyPeriod ? <p className="progress-caption">За выбранный период нет рабочих подходов. Цель сохранена.</p>
          : <GoalHistory goal={goal} series={series} onOpen={onOpen} />}
      </> : <p className="progress-caption">Например, 3 подхода по 8 повторов. Отслеживай каждый подход отдельно от расчётного 1ПМ.</p>}
  </section>;
}

export function SeriesGoalsOverview({ accountId, workouts, timeZone, today, onStrength }: {
  accountId: string; workouts: Workout[]; timeZone: string; today: string; onStrength: (key: string) => void;
}) {
  const goals = useGoals(accountId);
  const [all, setAll] = useState(false);
  const byContext = useMemo(() => new Map((goals.length ? exerciseResults(workouts, { timeZone, through: today }) : [])
    .map(row => [row.context, row])), [goals.length, workouts, timeZone, today]);
  if (!goals.length) return null;
  const newest = goals.slice().reverse();
  return <section className="tel-card series-overview" aria-label="Цели на серии">
    <h2>Цели на серии</h2>
    <div className="series-list">
      {(all ? newest : newest.slice(0, 3)).map(goal => {
        const series = byContext.get(goal.context);
        if (!series) return <div className="visit-source" key={goal.context}>
          <b>{goal.name} · {goalLabel(goal)}</b><span>Нет сопоставимых записей. Проверь вариант упражнения и тренажёр.</span>
          <RemoveGoal accountId={accountId} goal={goal} />
        </div>;
        const { last, firstHit } = goalProgress(series, goal);
        return <button key={goal.context} type="button" className="exercise-change" onClick={() => onStrength(series.key)}>
          <strong>{goal.name}</strong><small>{goalLabel(goal)}</small>
          <span>{last ? caption(last) : "Пока нет попыток"}</span>
          {last && <><progress value={last.credit} max={goal.count * goal.reps} aria-label={`Последняя попытка: ${goal.name}`} />
            <small>{DateText.day(last.visit.workout.date)} · подходы: {last.completeSets} из {goal.count}</small></>}
          {firstHit && last?.remaining !== 0 && <small>Цель уже выполнялась · {DateText.day(firstHit.visit.workout.date)}</small>}
          <ChevronRight size={18} aria-hidden="true" />
        </button>;
      })}
    </div>
    {goals.length > 3 && <button className="text-button" type="button" aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? "Свернуть цели" : `Все цели (${goals.length})`}
    </button>}
  </section>;
}
