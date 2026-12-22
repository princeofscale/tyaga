import { useEffect, useMemo, useState } from "react";
import { Award, ChevronRight, Minus, Plus, Target, TrendingUp } from "lucide-react";
import {
  StrengthForecast,
  type BiologicalSex,
  type LiftForecast,
  type StrengthWeighIn,
} from "../domain/StrengthForecast";
import { SBD_LIFTS, StrengthTotal, type BigLiftId } from "../domain/StrengthTotal";
import type { ExerciseResults } from "../domain/ExerciseResults";
import { quantity } from "../lib/quantity";
import { DateText } from "../domain/DateText";
import { fmt, type Workout } from "../lib/model";
import { useStorageRevision } from "../lib/useNow";

const fmtMass = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format;
const SEX_STORAGE_KEY = "tyaga-dots-sex-v1";
const TARGETS_STORAGE_KEY = "tyaga-lift-targets-v1";
const LIFT_ORDER: readonly BigLiftId[] = ["bench", "squat", "deadlift", "ohp"];

function scopedKey(base: string, accountId?: string): string {
  return accountId ? `${base}:${accountId}` : base;
}

function readSavedSex(accountId?: string): BiologicalSex {
  try {
    const raw =
      localStorage.getItem(scopedKey(SEX_STORAGE_KEY, accountId)) ??
      localStorage.getItem(SEX_STORAGE_KEY);
    return raw === "female" ? "female" : "male";
  } catch {
    return "male";
  }
}

function readSavedTargets(accountId?: string): Partial<Record<BigLiftId, number>> {
  try {
    const raw =
      localStorage.getItem(scopedKey(TARGETS_STORAGE_KEY, accountId)) ??
      localStorage.getItem(TARGETS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Partial<Record<BigLiftId, number>> = {};
    for (const id of LIFT_ORDER) {
      const v = parsed?.[id];
      if (typeof v === "number" && Number.isFinite(v) && v >= 20 && v <= 500) {
        out[id] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function useLiftGoals(accountId?: string) {
  const rev = useStorageRevision(["tyaga:preferences-change"]);
  const targets = useMemo(() => { void rev; return readSavedTargets(accountId); }, [accountId, rev]);
  const [failed, setFailed] = useState(false);
  function save(id: BigLiftId, value: number) {
    try {
      const updated = { ...readSavedTargets(accountId), [id]: value };
      localStorage.setItem(scopedKey(TARGETS_STORAGE_KEY, accountId), JSON.stringify(updated));
      setFailed(false);
      window.dispatchEvent(new CustomEvent("tyaga:preferences-change"));
    } catch { setFailed(true); }
  }
  return { targets, save, failed };
}

const confidence = { high: "высокая", medium: "средняя", low: "низкая", insufficient: "мало данных" };
const reasons = {
  history: "Нужны 4 разных дня с подходами на 1–12 повторов за период не короче двух недель.",
  stale: "Последняя оценка старше трёх недель. Для прогноза нужна свежая запись.",
  unstable: "Темп сильно колеблется или зависит от одной тренировки. Дату пока не показываем.",
  distant: "Диапазон выходит за год. Попробуй более близкую промежуточную цель.",
};

function GoalDetails({ lift, onTarget, failed, temporary }: {
  lift: LiftForecast; onTarget: (kg: number) => void; failed: boolean; temporary?: boolean;
}) {
  const { targetKg, currentE1rm, etaRange, limitation, status } = lift;
  const step = temporary ? 0.5 : 2.5;
  const min = temporary ? 0.5 : 20;
  const max = temporary ? 1000 : 500;
  return <div className="sf-detail-top">
    <div className="sf-target-control">
      <span className="sf-target-label"><Target size={14} aria-hidden="true" /> Цель · {lift.label}</span>
      <div className="sf-target-stepper">
        <button type="button" className="sf-step-btn" disabled={targetKg <= min}
          aria-label={`Уменьшить цель ${lift.label} на ${fmt(step)} кг`} onClick={() => onTarget(Math.max(min, targetKg - step))}>
          <Minus size={16} aria-hidden="true" />
        </button>
        <strong className="sf-target-kg">{fmt(targetKg)} кг</strong>
        <button type="button" className="sf-step-btn" disabled={targetKg >= max}
          aria-label={`Увеличить цель ${lift.label} на ${fmt(step)} кг`} onClick={() => onTarget(Math.min(max, targetKg + step))}>
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      {temporary && <span className="progress-caption">Примерка цели без сохранения</span>}
      {failed && <span role="alert">Цель не сохранена. Проверь доступ к хранилищу.</span>}
    </div>
    <div className="sf-eta-summary" role="status">
      {currentE1rm !== null && <span className="sf-pace-note">Расчётный 1ПМ: {fmt(currentE1rm)} кг · осталось {fmt(lift.remainingKg!)} кг</span>}
      {status === "achieved" ? <span className="sf-eta-pill is-achieved">Последняя оценка достигла цели</span>
        : etaRange && lift.etaDate ? <>
          <span className="sf-eta-pill is-track">{DateText.day(etaRange.early)} – {DateText.day(etaRange.late)}</span>
          <span className="sf-pace-note">При +{fmtMass(lift.weeklyRateKg!)} кг/нед. — около {DateText.day(lift.etaDate)}</span>
          <span className="sf-pace-note">Надёжность: {confidence[lift.confidence]} · {quantity(lift.sampleCount, "день", "дня", "дней")} с записями за {quantity(lift.spanDays, "день", "дня", "дней")}</span>
        </> : <span className="sf-pace-note">{limitation ? reasons[limitation] : "Нет устойчивого роста расчётного 1ПМ. Срок не определён."}</span>}
    </div>
    <p className="progress-caption">Считаем по обычным подходам одного варианта за доступный период, до 180 дней. Это оценка, а не выполненный максимум.{etaRange && " Даты показывают, что будет при изменении темпа на ±25% (до 3,5 кг/нед.). Надёжность зависит от длины и устойчивости тренда, это не вероятность."}</p>
  </div>;
}

export function ExerciseGoal({ series, today, accountId }: { series: ExerciseResults; today: string; accountId: string }) {
  const { targets, save, failed } = useLiftGoals(accountId);
  const id = StrengthTotal.liftId(series.entry.exerciseId);
  const [trial, setTrial] = useState<number>();
  const target = id ? targets[id] : trial;
  const lift = useMemo(() => new StrengthForecast([], { today }).exercise(series, target), [series, target, today]);
  if (!lift.sampleCount) return null;
  return <section className="tel-card exercise-goal" aria-label="Прогноз цели">
    <h2>Прогноз цели</h2>
    <GoalDetails lift={lift} failed={failed} temporary={!id} onTarget={value => id ? save(id, value) : setTrial(value)} />
  </section>;
}

function ForecastMiniChart({ lift, today }: { lift: LiftForecast; today?: string }) {
  const history = lift.history;
  const projection = lift.projection;
  if (history.length < 2) {
    return (
      <div className="sf-chart-empty">
        Запиши минимум 2 тренировки в разные недели для линии прогноза
      </div>
    );
  }

  const W = 320;
  const H = 112;
  const padL = 34;
  const padR = 12;
  const padT = 14;
  const padB = 20;

  const allPoints = [...history, ...projection.slice(1)];
  const times = allPoints.map((p) => Date.parse(`${p.date}T12:00:00Z`));
  const minT = Math.min(...times);
  const maxT = Math.max(...times);
  const spanT = Math.max(1, maxT - minT);

  const values = allPoints.map((p) => p.e1rm).concat(lift.targetKg);
  const minV = Math.max(0, Math.min(...values) - 5);
  const maxV = Math.max(...values) + 5;
  const spanV = Math.max(1, maxV - minV);

  const sx = (date: string) =>
    padL + ((Date.parse(`${date}T12:00:00Z`) - minT) / spanT) * (W - padL - padR);
  const sy = (val: number) => padT + (1 - (val - minV) / spanV) * (H - padT - padB);

  const histPath = history
    .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.date).toFixed(1)},${sy(p.e1rm).toFixed(1)}`)
    .join(" ");

  const projPath =
    projection.length >= 2
      ? projection
          .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.date).toFixed(1)},${sy(p.e1rm).toFixed(1)}`)
          .join(" ")
      : "";

  const targetY = sy(lift.targetKg);
  const lastHist = history[history.length - 1];
  const lastProj = projection.length >= 2 ? projection[projection.length - 1] : null;
  const startX = sx(history[0].date);
  const histEndX = sx(lastHist.date);
  const lastHistMs = Date.parse(`${lastHist.date}T12:00:00Z`);
  const todayMs = today ? Date.parse(`${today}T12:00:00Z`) : NaN;
  const isStaleHist =
    Number.isFinite(todayMs) &&
    Number.isFinite(lastHistMs) &&
    todayMs - lastHistMs > 14 * 86_400_000;
  const midLabel = isStaleHist ? DateText.day(lastHist.date) : "сейчас";
  const showMidLabel = histEndX - startX >= 56 && (!lastProj || W - padR - histEndX >= 56);

  return (
    <svg
      className="sf-mini-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Прогноз e1RM для «${lift.label}»: цель ${fmt(lift.targetKg)} кг`}
    >
      {/* Линия цели */}
      <line
        x1={padL}
        x2={W - padR}
        y1={targetY}
        y2={targetY}
        className="sf-target-line"
        strokeDasharray="4 4"
      />
      <text x={padL - 4} y={targetY + 3} textAnchor="end" className="sf-axis-label is-target">
        {Math.round(lift.targetKg)}
      </text>
      <text x={padL - 4} y={H - padB + 3} textAnchor="end" className="sf-axis-label">
        {Math.round(minV)}
      </text>

      {/* Историческая кривая */}
      <path d={histPath} className="sf-hist-line" fill="none" />
      {history.map((p) => (
        <circle
          key={p.date}
          cx={sx(p.date)}
          cy={sy(p.e1rm)}
          r={2.5}
          className="sf-hist-dot"
        />
      ))}

      {/* Пунктирный прогноз */}
      {projPath ? <path d={projPath} className="sf-proj-line" fill="none" strokeDasharray="5 4" /> : null}
      {lastProj ? (
        <circle cx={sx(lastProj.date)} cy={sy(lastProj.e1rm)} r={3.5} className="sf-proj-dot" />
      ) : null}

      {/* Подписи дат */}
      <text x={startX} y={H - 4} textAnchor="start" className="sf-axis-label">
        {DateText.day(history[0].date)}
      </text>
      {showMidLabel ? (
        <text
          x={histEndX}
          y={H - 4}
          textAnchor={lastProj ? "middle" : "end"}
          className="sf-axis-label"
        >
          {midLabel}
        </text>
      ) : null}
      {lastProj ? (
        <text x={W - padR} y={H - 4} textAnchor="end" className="sf-axis-label is-target">
          {DateText.day(lastProj.date)}
        </text>
      ) : null}
    </svg>
  );
}

type Props = {
  accountId?: string;
  workouts: Workout[];
  today?: string;
  timeZone?: string;
  weighIns?: readonly StrengthWeighIn[];
  onOpenLift?: (progressKey: string) => void;
};

/** Индексы по тренировочным рекордам и прогноз достижения индивидуальных целей. */
export default function StrengthForecastCard({
  accountId,
  workouts,
  today,
  timeZone,
  weighIns,
  onOpenLift,
}: Props) {
  const [sex, setSex] = useState<BiologicalSex>(() => readSavedSex(accountId));
  const { targets, save, failed } = useLiftGoals(accountId);
  const [selectedLift, setSelectedLift] = useState<BigLiftId>("bench");

  const preferenceRev = useStorageRevision(["tyaga:preferences-change"]);
  useEffect(() => {
    setSex(readSavedSex(accountId));
  }, [accountId, preferenceRev]);

  const report = useMemo(
    () => new StrengthForecast(workouts, { timeZone, today, weighIns, sex }).build(targets),
    [workouts, timeZone, today, weighIns, sex, targets],
  );

  const changeSex = (next: BiologicalSex) => {
    setSex(next);
    try {
      localStorage.setItem(scopedKey(SEX_STORAGE_KEY, accountId), next);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("tyaga:preferences-change"));
      }
    } catch {
      // ignore
    }
  };

  const activeLift = report.lifts[selectedLift];
  const { dots, total } = report;
  const missingNames = total.missingLifts.map((id) => total.lifts[id].label.toLocaleLowerCase("ru-RU")).join(", ");

  return (
    <section className="tel-card strength-forecast-card" aria-label="Тренировочный DOTS и прогноз целей">
      <div className="sf-head">
        <div className="sf-title-group">
          <span className="tel-eyebrow-pill">
            <Award size={14} aria-hidden="true" />
            Сила · Прогноз целей
          </span>
          <h2>Тренировочный DOTS</h2>
        </div>

        <div className="sf-sex-toggle" role="group" aria-label="Шкала DOTS">
          <button
            type="button"
            className={sex === "male" ? "is-active" : ""}
            aria-pressed={sex === "male"}
            onClick={() => changeSex("male")}
          >
            М
          </button>
          <button
            type="button"
            className={sex === "female" ? "is-active" : ""}
            aria-pressed={sex === "female"}
            onClick={() => changeSex("female")}
          >
            Ж
          </button>
        </div>
      </div>

      <div className="sf-dots-box">
        {dots.dots !== null && dots.mass ? (
          <>
            <div className="sf-dots-numbers">
              <strong className="sf-dots-score">{fmt(dots.dots)}<small> DOTS</small></strong>
              {dots.wilks !== null && <span className="sf-dots-sub-pill">Wilks (классический): {fmt(dots.wilks)}</span>}
            </div>
            <p>Сумма расчётных 1ПМ: <b>{fmt(total.totalKg)} кг</b>. Вес из журнала: {fmtMass(dots.mass.weightKg)} кг · {DateText.day(dots.mass.date)}.</p>
            {dots.dotsBodyMassKg !== null && dots.dotsBodyMassKg !== dots.mass.weightKg && (
              <p>Масса для формулы DOTS ограничена: {fmtMass(dots.dotsBodyMassKg)} кг.</p>
            )}
            {dots.wilksBodyMassKg !== null && dots.wilksBodyMassKg !== dots.mass.weightKg && (
              <p>Масса для классического Wilks ограничена: {fmtMass(dots.wilksBodyMassKg)} кг.</p>
            )}
          </>
        ) : (
          <div className="sf-dots-empty">
            <Award size={18} aria-hidden="true" />
            <span>{total.missingLifts.length
              ? `Записано ${total.countedLifts} из 3 движений. Для индекса нужны: ${missingNames}.`
              : `Все три движения есть (${fmt(total.totalKg)} кг). Нет взвешивания в журнале на ${DateText.day(dots.recordCutoff!)} или раньше.`}</span>
          </div>
        )}
        <p>Лучшие расчётные 1ПМ в приседе, жиме и тяге могут быть из разных дней. Это не результат соревнований.</p>
        <details>
          <summary>Какие записи входят в оценку</summary>
          <ul>{SBD_LIFTS.map((id) => {
            const lift = total.lifts[id];
            return <li key={id}>{lift.label}: {lift.e1rmKg !== null && lift.date
              ? `${fmt(lift.e1rmKg)} кг · ${DateText.day(lift.date)}` : "нет подходящей записи"}</li>;
          })}</ul>
          <p>Для каждого движения берётся лучший рабочий подход на 1–10 повторений по формуле Эпли; для одного повтора — поднятый вес. Разминка, разгрузочные тренировки и отмеченные частичные повторы не учитываются.</p>
          <p>Для индексов берётся последнее взвешивание не позднее самого позднего из этих рекордов. Более поздний вес не меняет прежний балл.</p>
        </details>
      </div>

      {/* Выбор базового движения */}
      <div className="sf-lift-tabs" role="tablist" aria-label="Базовые движения для прогноза">
        {LIFT_ORDER.map((id) => {
          const item = report.lifts[id];
          const isSelected = id === selectedLift;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`sf-lift-tab${isSelected ? " is-selected" : ""}`}
              onClick={() => setSelectedLift(id)}
            >
              <span className="sf-lift-tab-name">{item.short}</span>
              <strong className="sf-lift-tab-val">
                {item.currentE1rm !== null ? `${fmt(item.currentE1rm)}` : "—"}
              </strong>
              <span className={`sf-lift-tab-eta is-${item.status}`}>
                {item.status === "achieved"
                  ? "по оценке"
                  : item.etaRange && item.etaWeeks !== null
                    ? `~${item.etaWeeks} нед.`
                    : item.status === "plateau"
                      ? "нет роста"
                      : "без срока"}
              </span>
            </button>
          );
        })}
      </div>

      {/* Детали выбранного движения + настройка цели */}
      <div className="sf-detail">
        <GoalDetails lift={activeLift} onTarget={value => save(selectedLift, value)} failed={failed} />

        <ForecastMiniChart lift={activeLift} today={today} />

        <div className="sf-detail-foot">
          <span className="sf-forecast-9w">
            <TrendingUp size={14} aria-hidden="true" />
            Через 9 нед. (1 мезоцикл):{" "}
            <b>
              {activeLift.projected9WeeksKg !== null
                ? `${fmt(activeLift.projected9WeeksKg)} кг`
                : "—"}
            </b>
          </span>

          {activeLift.progressKey && onOpenLift ? (
            <button
              type="button"
              className="text-button sf-open-btn"
              onClick={() => onOpenLift(activeLift.progressKey!)}
            >
              График
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
