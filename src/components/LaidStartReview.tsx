import { ChevronDown } from "lucide-react";
import { LaidDupPlan as Plan, type LaidLift } from "../domain/LaidDupPlan";
import { startPreview, type StartCalendar } from "../domain/LaidV2Start";
import { OneRepMaxFormulas } from "../domain/OneRepMaxFormulas";
import { dateLabel } from "../lib/calendar";
import type { V2TmAnchor } from "../lib/types";
import { formatWorkoutClock } from "./workout/formatWorkoutClock";

const kg = Plan.kg;
const stimulus = { S: "Силовой", M: "Средний", H: "Объёмный" };

type Props = {
  lift: LaidLift; history: ReturnType<typeof Plan.v2StartHistory>; current: number | null;
  source: V2TmAnchor["mode"]; calendar?: StartCalendar; calibrating: boolean;
  applied: boolean; onApply: () => void;
};

function Weight({ value, alternative }: { value: number; alternative?: number }) {
  const change = alternative !== undefined && alternative !== value;
  return <strong>{kg(value)}{change && <> → <b>{kg(alternative)}</b></>} кг</strong>;
}

export default function LaidStartReview({ lift, history, current, calendar, source, applied, onApply, calibrating }: Props) {
  const { points, estimate, stale } = history;
  const suggested = estimate === null ? null : Plan.v2TmFromAnchor({ mode: "estimated", kg: estimate });
  const days = calendar && !calibrating ? startPreview(lift, current, suggested, calendar) : [];
  const comparing = !!days[0]?.alternative;
  const unchanged = comparing && days.every(({plan, alternative: alt}) =>
    plan.heavy.weightKg === alt?.heavy.weightKg && plan.work.weightKg === alt.work.weightKg);
  const fromLog = !!days.length && current === null;
  return (
    <div className="laid-start">
      {current !== null && <p className="laid-start-current">
        <strong>ТМ {kg(current)} кг</strong>
        <span>{source === "manual" ? "Без пересчёта" : "90 % от 1ПМ · шаг 0,5 кг"}</span>
      </p>}
      {suggested !== null && <button type="button" className="laid-start-apply" onClick={onApply} disabled={applied}>
        <span>{applied ? "По журналу" : calibrating ? "Включить проценты" : "Взять из журнала"}</span>
        <b>ТМ {kg(suggested)} кг</b>
      </button>}
      <details>
        <summary>
          <span>{days.length ? "Первые две тренировки" : suggested !== null ? "Как рассчитан ТМ" : "Как получить оценку из журнала"}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <div className="laid-start-body">
          {days.length > 0 && <>
            <p>{fromLog ? "Если взять ТМ из журнала" : comparing ? "Твой ввод → по журналу" : "По выбранному ТМ"}. Веса округлены под инвентарь, без будущих поправок.</p>
            {days.map(({date, plan: {heavy,work,stimulus: kind}, alternative: alt}) => (
              <section key={date}>
                <h5><time dateTime={date}>{dateLabel(date)}</time>{kind && ` · ${stimulus[kind]} день`}</h5>
                <div><span>1 × {heavy.reps}</span><Weight value={heavy.weightKg} alternative={alt?.heavy.weightKg}/></div>
                <div><span>{work.sets} × {work.reps}</span><Weight value={work.weightKg} alternative={alt?.work.weightKg}/></div>
              </section>
            ))}
            {unchanged && <p>После округления оба варианта дают одинаковые веса в эти дни.</p>}
          </>}
          {calendar && !calibrating && !days.length && (suggested !== null || current !== null) && <p>Для этой замены вес подбирается по запасу повторов, не по процентам.</p>}
          {estimate !== null && suggested !== null && <>
            <h5>По журналу · 1ПМ ≈ {kg(estimate)} кг</h5>
            <p>90 % от оценки с округлением до 0,5 кг → ТМ {kg(suggested)} кг. Это стартовая оценка, не подтверждение роста силы.</p>
          </>}
          {estimate === null && <p>{stale ? "Последняя подходящая тренировка была больше 90 дней назад."
            : points.length ? "Пока есть одна дата. Нужна ещё одна тренировка с этим упражнением." : "Нужны две тренировки в разные дни."}</p>}
          {points.length > 0 && <ul>{points.map(({date, best, value}) => (
            <li key={date}>
              <div><time dateTime={date}>{dateLabel(date)}</time><strong>≈ {kg(OneRepMaxFormulas.round(value))} кг</strong></div>
              <span>{kg(best.weight)} кг × {best.reps} · RIR {kg(best.rir)} · отдых {formatWorkoutClock(best.restSeconds)}</span>
            </li>
          ))}</ul>}
          <p>Берём подходы DUP v2 за 26 недель с той же техникой, записанным RIR 1–3 и измеренным отдыхом. Повторы вместе с запасом — не больше 12.</p>
          {estimate !== null && <p>Из шести последних подходящих дат берём до трёх лучших оценок по Эпли. Используем взвешенную медиану: у свежих дат больше вес. Предел — на 2 % выше последней оценки.</p>}
        </div>
      </details>
    </div>
  );
}
