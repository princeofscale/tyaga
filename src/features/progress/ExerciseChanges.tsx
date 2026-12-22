import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import ProgressChart from "../../components/ProgressChart";
import { DateText } from "../../domain/DateText";
import { needsStation, seriesGuidance, repChange, type ProgressContext } from "../../domain/ExerciseProgress";
import { goalLabel, SeriesGoals, type SeriesGoal } from "../../domain/SeriesGoals";
import { recordsLoadedPlates } from "../../lib/catalog";
import { ExecutionIdentity } from "../../domain/ExecutionIdentity";
import { compareVisits, exerciseResults, type ExerciseResults, type SetVisit } from "../../domain/ExerciseResults";
import type { WeakLinkSource } from "../../domain/WeakLinkAnalyzer";
import { fmt, type Workout } from "../../lib/model";
import { quantity } from "../../lib/quantity";

const amount = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 3 });
const signed = (n: number) => `${n > 0 ? "+" : ""}${amount(n)}`;
const setCount = (n: number) => quantity(n, "подход", "подхода", "подходов");

export function RepetitionChart({ series, load, onLoad }: {
  series: ExerciseResults; load: number; onLoad: (load: number) => void;
}) {
  const assistance = series.spec.loadMode === "assisted_bodyweight";
  const choices = [...series.byLoad.entries()].sort(([a], [b]) => assistance ? a - b : b - a);
  return <>
    <label className="visit-choice">{assistance ? "Помощь для сравнения" : "Вес для сравнения"}
      <select value={load} onChange={event => onLoad(Number(event.target.value))}>
        {choices.map(([value, visits]) => <option key={value} value={value}>{loadLabel(series, value)} · {quantity(visits.length, "запись", "записи", "записей")}</option>)}
      </select>
    </label>
    <ProgressChart key={load} points={series.byLoad.get(load)!.map(v => ({
      id: v.workout.id, date: v.workout.date, value: v.best.reps,
      detail: `${setCount(v.sets.length)} · RIR ${v.best.rir === null ? "—" : fmt(v.best.rir)}`,
    }))} unit="повт." label={`Повторы: ${series.name} · ${loadLabel(series, load)}`} secondaryLabel="Лучший подход" />
  </>;
}

function loadLabel({ spec }: ExerciseResults, load: number) {
  const kg = `${amount(load)} кг`;
  switch (spec.loadMode) {
    case "assisted_bodyweight": return `Помощь ${kg}`;
    case "added_bodyweight": return `+${kg}`;
    case "per_implement": return `По ${kg}`;
    default: return kg;
  }
}

function bestLabel(series: ExerciseResults, visit: SetVisit) {
  return series.spec.loadMode === "bodyweight" ? `${visit.best.reps} повт.` : `${loadLabel(series, visit.load)} × ${visit.best.reps}`;
}

function changeText(series: ExerciseResults, before: SetVisit, after: SetVisit) {
  const change = compareVisits(before, after);
  const parts: string[] = [];
  if (change.load) parts.push(`${series.spec.loadMode === "assisted_bodyweight" ? "Помощь " : ""}${signed(change.load)} кг`);
  if (change.reps) parts.push(`${signed(change.reps)} повт. в лучшем подходе`);
  if (change.total) parts.push(`${signed(change.total)} повт. за ${setCount(after.sets.length)}`);
  if (!parts.length) parts.push("Лучший подход без изменений");
  if (change.rir === null) parts.push("запас не сравнить");
  else if (change.rir) parts.push(`RIR ${fmt(before.best.rir!)} → ${fmt(after.best.rir!)}`);
  return parts.join(" · ");
}

const guidance = "Берём максимальный рабочий вес или минимальную помощь, на этой отметке — подход с наибольшим числом повторов. Для упражнений без отягощения сравниваем повторы. Разгрузку и специальные подходы пропускаем.";

export function ExerciseChanges({ workouts, from, through, timeZone, now, onStrength }: {
  workouts: Workout[]; from: string; through: string; timeZone: string; now: Date; onStrength: (key: string) => void;
}) {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => exerciseResults(workouts, { from, through, timeZone, now }).filter(r => r.top.length >= 2),
    [workouts, from, through, timeZone, now]);
  if (!rows.length) return null;
  return (
    <section className="exercise-changes" aria-label="Что изменилось в упражнениях">
      <h3>Что изменилось в упражнениях</h3>
      <p className="progress-caption">Последние две обычные тренировки с каждым вариантом за выбранный период. Нажми на упражнение, чтобы сравнить подходы.</p>
      {(all ? rows : rows.slice(0, 3)).map(row => {
        const before = row.top.at(-2)!;
        const after = row.top.at(-1)!;
        const variant = [ExecutionIdentity.describe(row.entry), !row.entry.machineInstanceId && row.entry.equipmentNote,
          row.spec.repsMode === "per_side" && "на сторону"].filter(Boolean).join(" · ");
        return (
          <button type="button" className="exercise-change" key={row.key} onClick={() => onStrength(row.key)}>
            <strong>{row.name}</strong>
            {variant && <small>{variant}</small>}
            <span>{bestLabel(row, before)} → {bestLabel(row, after)}</span>
            <small>{changeText(row, before, after)}</small>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        );
      })}
      {rows.length > 3 && <button className="text-button" type="button" aria-expanded={all} onClick={() => setAll(!all)}>
        {all ? "Свернуть список" : `Все сравнения (${rows.length})`}
      </button>}
    </section>
  );
}

type OpenSource = (source: WeakLinkSource) => void;

function VisitSource({ series, visit, label, onOpen }: { series: ExerciseResults; visit: SetVisit; label: string; onOpen: OpenSource }) {
  const { workout, best, sets, total } = visit;
  return (
    <button type="button" className="visit-source" onClick={() => onOpen({ workout, setId: best.id })}>
      <span>{label} · <time dateTime={workout.date}>{DateText.day(workout.date)}</time></span>
      <strong>{bestLabel(series, visit)}</strong>
      <span>RIR {best.rir === null ? "не указан" : fmt(best.rir)}</span>
      {sets.length > 1 && <span>{sets.map(s => s.reps).join(" + ")} = {total} повт.</span>}
      <span className="visit-link">Открыть подход <ChevronRight size={16} aria-hidden="true" /></span>
    </button>
  );
}

const ranges = [{ min: 3, max: 5 }, { min: 6, max: 8 }, { min: 8, max: 12 }, { min: 12, max: 15 }, { min: 15, max: 20 }];
const trends = {
  plateau: "Возможное плато. Лучший подход и сумма повторов не изменились, в двух последних тренировках средний запас не больше одного повтора.",
  mixedLoad: "Вес менялся. Для проверки плато выбери «Повторы» и одну отметку веса.",
  mixedCount: "Число подходов менялось. Для оценки плато нужны серии одинаковой длины.",
  moreReps: "В одной из двух последних тренировок улучшился лучший подход или сумма повторов относительно двух предыдущих.",
  moreReserve: "Повторы те же, но запас стал больше. Это не похоже на плато.",
  variable: "Результат меняется. Одного спада недостаточно для вывода о плато.",
  fewer: "В обеих последних сериях повторов меньше, чем в каждой из двух предыдущих. Проверь отдых и технику, прежде чем прибавлять нагрузку.",
  bodyMass: "Масса тела различается или неизвестна. Для сравнения нужна одинаковая записанная масса тела.",
  reserve: "Остаётся запас. Пока нет оснований говорить о плато.",
  station: "Для проверки плато нужна одна и та же станция.",
  stale: "Нет свежих подходов для оценки динамики.",
  insufficient: "Для проверки плато нужны 4 разных дня за последние 5 недель и минимум 14 дней между первым и последним.",
  unknownEffort: "Не во всех подходах отмечен RIR. Без запаса плато не оцениваем.",
};

function GoalChange({ accountId, goal, proposal }: { accountId: string; goal: SeriesGoal; proposal?: SeriesGoal }) {
  const [last, setLast] = useState<{ before: SeriesGoal; after: SeriesGoal }>();
  const [error, setError] = useState("");
  const undo = last && last.after.context === goal.context && last.after.load === goal.load && last.after.count === goal.count && last.after.reps === goal.reps;
  const target = undo ? last.before : proposal;
  if (!target) return null;
  const apply = () => {
    try {
      const current = SeriesGoals.read(accountId)?.find(g => g.context === goal.context);
      if (!current || current.load !== goal.load || current.reps !== goal.reps || current.count !== goal.count) {
        setError("Цель изменилась в другой вкладке. Открой прогресс заново.");
        return;
      }
      SeriesGoals.update(accountId, goal.context, target);
      setLast(undo ? undefined : { before: goal, after: target });
      setError("");
    } catch { setError("Не удалось изменить цель. Проверь доступ к памяти устройства."); }
  };
  return <div className="goal-change">
    <button className="button secondary" type="button" onClick={apply}>
      {undo ? "Вернуть прежнюю цель" : "Поставить цель"}: {goalLabel(target)}
    </button>
    <small>{undo ? "Цель обновлена. Тренировки и программа не изменились." : "Изменится только личная цель, не веса в программе."}</small>
    {error && <span role="alert">{error}</span>}
  </div>;
}

export function ExerciseGuidance({ series, visits, context, accountId }: {
  series: ExerciseResults; visits: SetVisit[]; context: ProgressContext; accountId: string;
}) {
  const [index, setIndex] = useState(2);
  const { last, trend, plan, step, proposal } = seriesGuidance(series, context, visits, ranges[index]);
  const { goal } = context;
  const isCurrent = !!goal || last === series.top.at(-1);
  const mark = series.spec.loadMode === "bodyweight" ? "Свой вес" : loadLabel(series, last.load);
  const showTrend = !context.pause && (plan.kind !== "program" || trend.kind !== "plateau");
  return <section className="tel-card exercise-guidance" aria-label="Следующая тренировка">
    <h2>Следующая тренировка</h2>
    {goal && <strong>Двойная прогрессия · {goalLabel(goal)}</strong>}
    <p className="progress-caption">{goal && "Последняя рабочая серия: "}{DateText.day(last.workout.date)} · {mark} · {last.sets.map(s => s.reps).join(" + ")} повт.</p>
    {!goal && !context.pause && isCurrent && plan.kind === "free" && <label className="visit-choice">Диапазон для подсказки
      <select value={index} onChange={event => setIndex(Number(event.target.value))}>
        {ranges.map((r, i) => <option key={r.max} value={i}>{r.min}–{r.max} повт.</option>)}
      </select>
    </label>}
    {isCurrent && plan.range && <p className="progress-caption">Диапазон {plan.kind === "double" ? "программы" : "из записи"}: {plan.range.min}–{plan.range.max} повт.</p>}
    <div role="status" className="step-advice">
      {step.kind === "hold" ? <p>{step.reason}</p> : step.kind === "weight" && goal ? <>
        <strong>Начни с {goalLabel({ ...goal, load: step.load, reps: step.reps })}</strong>
        <p>{series.spec.loadMode === "total_external"
          ? `Добавь по ${amount((step.load - last.load) / 2)} кг на сторону.`
          : series.spec.loadMode === "assisted_bodyweight" ? `Уменьши помощь на ${amount(last.load - step.load)} кг.`
            : series.spec.loadMode === "per_implement" ? "Новый вес указан для одной гантели."
              : `Добавь ${amount(step.load - last.load)} кг${recordsLoadedPlates(series.entry.exerciseId) ? " блинов" : ""}.`}</p>
        <p className="progress-caption">{step.reps < goal.reps
          ? `На новой нагрузке постепенно вернись к ${goal.count} × ${goal.reps}.` : "Количество повторов сохраняется."}</p>
      </> : step.kind === "weight" ? <>
        <strong>Попробуй {loadLabel(series, step.load)} × {step.reps}</strong>
        <p className="progress-caption">Все подходы на выбранной отметке дошли до верхней границы с запасом. Начни с нижней границы на новом весе.</p>
      </> : <>
        <strong>{mark} · подход №{step.set} на этой отметке: {step.reps - 1} → {step.reps} повт.</strong>
        <p className="progress-caption">{step.largeStep && "Шаг веса пока велик. "}Добавь один повтор только в этом подходе, если остаётся запас. Остальные оставь как есть.</p>
      </>}
    </div>
    {goal && <>
      <GoalChange accountId={accountId} goal={goal} proposal={proposal} />
      <details className="series-rule">
        <summary>Как выбирается следующий шаг</summary>
        <p>Проверяем последнюю обычную тренировку, независимо от периода графика. Сначала добери повторы по одному в подходе с запасом от двух повторов (RIR 2).</p>
        {series.spec.loadMode === "bodyweight" || (series.spec.loadMode === "assisted_bodyweight" && goal.load === 0)
          ? <p>Без внешней нагрузки и без помощи прибавляем только повторы.</p>
          : <p>Для смены нагрузки нужен RIR от 2 во всей серии или два выполнения подряд в разные дни за 4 недели с RIR от 1. Учитываем инвентарь зала. Если диапазон не задан, на новом весе начинаем на два повтора ниже цели, но не меньше одного.</p>}
      </details>
    </>}
    {showTrend && <div className="exercise-trend">
      <h3>Динамика на одном весе</h3>
      <p>{trends[trend.kind]}</p>
      {trend.recent.length === 4 && !["station", "mixedLoad", "mixedCount", "stale", "insufficient", "bodyMass"].includes(trend.kind) &&
        <p className="progress-caption">{mark} · за {quantity(trend.span, "день", "дня", "дней")} · суммы повторов: {trend.recent.map(v => v.total).join(" → ")}</p>}
    </div>}
  </section>;
}

function SetEndurance({ series, before, after, onOpen }: {
  series: ExerciseResults; before?: SetVisit; after: SetVisit; onOpen: OpenSource;
}) {
  const change = repChange(after);
  if (!change) return null;
  const prior = before && before.load === after.load && before.sets.length === after.sets.length ? repChange(before) : null;
  const percent = (n: number) => `${n > 0 ? "+" : ""}${fmt(n)}%`;
  const mark = series.spec.loadMode === "bodyweight" ? "Свой вес" : loadLabel(series, after.load);
  return <section className="set-endurance" aria-label="От первого подхода к последнему">
    <h3>От первого подхода к последнему</h3>
    <p>{mark} · {setCount(after.sets.length)} · <strong>{signed(change.delta)} повт. ({percent(change.percent)})</strong></p>
    <div className="visit-pair">
      {[change.first, change.last].map((s, i) => <button key={s.id} type="button" className="visit-source"
        onClick={() => onOpen({ workout: after.workout, setId: s.id })}>
        <span>{i ? "Последний" : "Первый"} · RIR {s.rir === null ? "—" : fmt(s.rir)}</span>
        <span className="visit-link">{s.reps} повт. <ChevronRight size={16} aria-hidden="true" /></span>
      </button>)}
    </div>
    {prior && before && <p className="progress-caption">Для сравнения, {DateText.day(before.workout.date)}: {prior.first.reps} → {prior.last.reps} повт. ({percent(prior.percent)}).</p>}
    <p className="progress-caption">Процент от повторов в первом подходе. На разницу влияют отдых и запас, по ней одной нельзя судить об усталости.</p>
  </section>;
}

export function VisitComparison({ series, visits, fixed, onOpen }: {
  series: ExerciseResults; visits: SetVisit[]; fixed: boolean; onOpen: OpenSource;
}) {
  const [baseline, setBaseline] = useState("");
  const after = visits.at(-1)!;
  const earlier = visits.slice(0, -1).reverse();
  const before = earlier.find(v => v.workout.id === baseline) ?? earlier[0];
  const mode = series.spec.loadMode;
  const noStation = needsStation(series);
  return (
    <section className="tel-card visit-comparison" aria-label="Сравнение подходов">
      <h2>Сравнение подходов</h2>
      {!before ? <p className="progress-caption">{fixed ? "На этой отметке веса" : "Для этого варианта"} одна обычная тренировка за период. Для сравнения нужна ещё одна.</p> : <>
        {earlier.length > 1 && <label className="visit-choice">С чем сравнить последнюю тренировку
          <select value={before.workout.id} onChange={event => setBaseline(event.target.value)}>
            {earlier.map(v => <option key={v.workout.id} value={v.workout.id}>{DateText.day(v.workout.date)} · {v.workout.name}</option>)}
          </select>
        </label>}
        <p className="visit-delta" role="status">{changeText(series, before, after)}</p>
        <div className="visit-pair">
          <VisitSource series={series} visit={before} label="Было" onOpen={onOpen} />
          <VisitSource series={series} visit={after} label="Стало" onOpen={onOpen} />
        </div>
        {before.load === after.load && before.sets.length !== after.sets.length && <p className="progress-caption">Число подходов разное ({before.sets.length} и {after.sets.length}), поэтому суммы повторов не сравниваем.</p>}
        {mode !== "bodyweight" && before.load !== after.load && before.best.reps !== after.best.reps && <p className="progress-caption">Изменились и вес, и повторы. Чтобы отделить одно от другого, выбери «Повторы» на графике и зафиксируй вес.</p>}
        {noStation && <p className="progress-caption">Тренажёр не указан. Сравнение имеет смысл, если это одна и та же станция.</p>}
        {mode.includes("bodyweight") && <p className="progress-caption">Изменение массы тела здесь не учитывается.</p>}
        <p className="progress-caption">{fixed ? "Берём только обычные подходы на выбранном весе." : guidance} RIR — запас в лучшем подходе. Чем он меньше, тем ближе подход к отказу.</p>
      </>}
      <SetEndurance series={series} after={after} before={before} onOpen={onOpen} />
    </section>
  );
}
