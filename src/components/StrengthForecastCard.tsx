import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Minus, Plus } from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import {
  StrengthForecast,
  type BiologicalSex,
  type LiftForecast,
} from "../domain/StrengthForecast";
import { BiomechanicsProfileStore } from "../domain/BiomechanicsProfile";
import type { BigLiftId } from "../domain/StrengthTotal";
import { daysBetween } from "../lib/calendar";
import { DateText } from "../domain/DateText";
import { fmt, type Workout } from "../lib/model";
import { useStorageRevision } from "../lib/useNow";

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

function readSavedTargets(
  accountId?: string,
): Partial<Record<BigLiftId, number>> {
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

const pace = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});

function outlook(lift: LiftForecast): string {
  switch (lift.status) {
    case "achieved":
      return "Цель достигнута по расчётному 1ПМ";
    case "on_track":
      return `Около ${lift.etaWeeks} нед. · ${DateText.day(lift.etaDate!)}`;
    case "plateau":
      return (lift.weeklyRateKg ?? 0) < 0
        ? "Темп снижается · без даты"
        : "Без заметного роста · без даты";
    case "beyond_horizon":
      return "Больше двух лет · срок ненадёжен";
    case "stale":
      return "Обнови результат: прошло больше четырёх недель";
    case "unstable":
      return "Результаты слишком разнятся для прогноза";
    default:
      return "Для прогноза нужны три дня с записями за период от двух недель";
  }
}

function ForecastMiniChart({ lift }: { lift: LiftForecast }) {
  const { history, projection, targetKg } = lift;
  if (history.length < 2) return null;
  const points = [...history, ...projection];
  const first = points[0],
    last = points[points.length - 1];
  const values = points.map((p) => p.e1rm);
  const lo = Math.min(...values),
    hi = Math.max(...values);
  const margin = Math.max(2.5, (hi - lo) * 0.4);
  // Don't flatten a useful trend to accommodate a faraway target.
  const showGoal = targetKg >= lo - margin && targetKg <= hi + margin;
  const min = Math.min(lo, showGoal ? targetKg : lo) - 1,
    max = Math.max(hi, showGoal ? targetKg : hi) + 1;
  const x = (date: string) =>
    (daysBetween(first.date, date) /
      Math.max(1, daysBetween(first.date, last.date))) *
    100;
  const y = (kg: number) => 100 - ((kg - min) / (max - min)) * 100;
  const line = (data: typeof history) =>
    data.map((p) => `${x(p.date)},${y(p.e1rm)}`).join(" ");
  const latest = history[history.length - 1];
  return (
    <figure
      className="sf-plot"
      aria-label={`${lift.label}: от ${fmt(first.e1rm)} до ${fmt(latest.e1rm)} кг${projection.length ? `, прогноз ${fmt(last.e1rm)} кг` : ""}`}
    >
      <div className="sf-legend">
        <span>1ПМ, кг</span>
        {projection.length > 0 && (
          <span className="sf-prediction">Прогноз</span>
        )}
        {showGoal && <span>Цель</span>}
      </div>
      <div className="sf-chart" aria-hidden="true">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          {showGoal && (
            <line
              x1="0"
              x2="100"
              y1={y(targetKg)}
              y2={y(targetKg)}
              className="sf-target-line"
            />
          )}
          <polyline points={line(history)} className="sf-hist-line" />
          {projection.length > 0 && (
            <polyline
              points={line([latest, ...projection])}
              className="sf-proj-line"
            />
          )}
        </svg>
        {history.map((p) => (
          <i
            key={p.date}
            title={`${DateText.day(p.date)} · ${fmt(p.e1rm)} кг`}
            style={{ left: `${x(p.date)}%`, top: `${y(p.e1rm)}%` }}
          />
        ))}
        {projection.length > 0 && (
          <i
            className="sf-future"
            style={{ left: "100%", top: `${y(last.e1rm)}%` }}
          />
        )}
        <b>{fmt(max)}</b>
        <b>{fmt(min)}</b>
      </div>
      <figcaption>
        <span>{DateText.day(first.date)}</span>
        <span>{DateText.day(last.date)}</span>
      </figcaption>
    </figure>
  );
}

type Props = {
  accountId?: string;
  workouts: Workout[];
  today?: string;
  timeZone?: string;
  bodyMassKg?: number | null;
  onOpenLift?: (progressKey: string) => void;
};

/**
 * Карточка #5: индекс относительной силы DOTS / Wilks + разрядный прогресс
 * и интерактивный прогноз дат достижения целевых рекордов по базовым движениям.
 */
export default function StrengthForecastCard({
  accountId,
  workouts,
  today,
  timeZone,
  bodyMassKg,
  onOpenLift,
}: Props) {
  const [sex, setSex] = useState<BiologicalSex>(() => readSavedSex(accountId));
  const [targets, setTargets] = useState<Partial<Record<BigLiftId, number>>>(
    () => readSavedTargets(accountId),
  );
  const [selected, setSelected] = useState<BigLiftId>();
  const reduced = useReducedMotion();

  const bioRev = useStorageRevision([
    "tyaga:biomechanics-profile-change",
    "tyaga:preferences-change",
  ]);
  useEffect(() => {
    setSex(readSavedSex(accountId));
    setTargets(readSavedTargets(accountId));
  }, [accountId, bioRev]);
  const profile = useMemo(() => {
    void bioRev;
    return BiomechanicsProfileStore.read(undefined, accountId);
  }, [accountId, bioRev]);

  const report = useMemo(
    () =>
      new StrengthForecast(workouts, {
        timeZone,
        today,
        bodyMassKg,
        sex,
        longLevers: profile.longLevers,
      }).build(targets),
    [workouts, timeZone, today, bodyMassKg, sex, profile.longLevers, targets],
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

  const selectedLift =
    selected ??
    LIFT_ORDER.find((id) => report.lifts[id].currentE1rm !== null) ??
    "bench";
  const lift = report.lifts[selectedLift];
  const { dots, total } = report;
  const last = lift.history.at(-1);
  const missing = (["squat", "bench", "deadlift"] as const).filter(
    (id) => !total.lifts[id].e1rmKg,
  );
  const updateTarget = (delta: number | null) => {
    const next = { ...targets };
    if (delta === null) delete next[selectedLift];
    else
      next[selectedLift] = Math.min(500, Math.max(20, lift.targetKg + delta));
    setTargets(next);
    try {
      localStorage.setItem(
        scopedKey(TARGETS_STORAGE_KEY, accountId),
        JSON.stringify(next),
      );
      window.dispatchEvent(new CustomEvent("tyaga:preferences-change"));
    } catch {
      /* Still usable without persistent storage. */
    }
  };
  return (
    <section
      className="strength-forecast-card"
      aria-label="Прогноз рекордов и индекс DOTS"
    >
      <header className="sf-head">
        <h2>Разряд и сроки целей</h2>
        <div className="sf-sex-toggle" role="group" aria-label="Шкала DOTS">
          {(["male", "female"] as const).map((value) => (
            <button
              type="button"
              key={value}
              aria-label={value === "male" ? "Мужская шкала" : "Женская шкала"}
              aria-pressed={sex === value}
              onClick={() => changeSex(value)}
            >
              {value === "male" ? "М" : "Ж"}
            </button>
          ))}
        </div>
      </header>
      <div className="sf-board">
        <div className="sf-index">
          {dots.tier && dots.dots !== null ? (
            <>
              <div className="sf-score">
                <strong>
                  {fmt(dots.dots)} <small>DOTS</small>
                </strong>
                <span>{dots.tier.label}</span>
              </div>
              <div className="sf-scale" aria-hidden="true">
                <m.div
                  initial={false}
                  animate={{ scaleX: dots.tier.progress }}
                  transition={{ duration: reduced ? 0 : 0.32 }}
                />
              </div>
              <div className="sf-boundaries">
                <span>{dots.tier.minDots}</span>
                {dots.tier.nextDots !== null ? (
                  <span>
                    {dots.tier.nextDots} · {dots.tier.nextLabel}
                  </span>
                ) : (
                  <span>Верхняя ступень</span>
                )}
              </div>
              {dots.tier.dotsToNext !== null && (
                <p>
                  До следующего уровня <b>{fmt(dots.tier.dotsToNext)} DOTS</b>
                </p>
              )}
            </>
          ) : (
            <div className="sf-missing">
              <strong>Для расчёта DOTS</strong>
              {missing.length > 0 && (
                <p>
                  Не хватает результатов:{" "}
                  {missing
                    .map((id) => total.lifts[id].label.toLowerCase())
                    .join(", ")}
                  .
                </p>
              )}
              {dots.bodyMassKg === null && (
                <p>Добавь замер в разделе «Вес тела».</p>
              )}
            </div>
          )}
          <dl className="sf-facts">
            {(["squat", "bench", "deadlift"] as const).map((id) => {
              const stat = total.lifts[id];
              return (
                <div key={id}>
                  <dt>{stat.label}</dt>
                  <dd>
                    {stat.e1rmKg === null ? "—" : `${fmt(stat.e1rmKg)} кг`}
                  </dd>
                </div>
              );
            })}
          </dl>
          <p>
            Лучшие 1ПМ · <b>{fmt(total.totalKg)} кг</b>
            {dots.bodyMassKg !== null && ` при весе ${fmt(dots.bodyMassKg)} кг`}
            {dots.wilks !== null && ` · Wilks ${fmt(dots.wilks)}`}
          </p>
          <details>
            <summary>Как считается уровень</summary>
            <p>
              Берём сумму лучших расчётных максимумов за всё время, даже если
              они из разных тренировок. Жим стоя в сумму не входит. DOTS
              учитывает вес тела и выбранную шкалу.{" "}
              {profile.longLevers &&
                "При длинных рычагах баллы DOTS не меняются."}
            </p>
            <p>
              Уровни «Тяги» не являются спортивными разрядами. Границы веса для
              DOTS: 40–{sex === "male" ? 210 : 150} кг. За пределами диапазона
              берём ближайшую границу.
            </p>
          </details>
        </div>
        <div className="sf-goals">
          <h3>
            Последний 1ПМ <span>кг</span>
          </h3>
          <div
            className="sf-lift-tabs"
            role="group"
            aria-label="Базовые движения для прогноза"
          >
            {LIFT_ORDER.map((id) => {
              const item = report.lifts[id];
              return (
                <button
                  type="button"
                  key={id}
                  aria-pressed={id === selectedLift}
                  onClick={() => setSelected(id)}
                >
                  <span>{item.short}</span>
                  <b>
                    {item.currentE1rm === null ? "—" : fmt(item.currentE1rm)}
                  </b>
                </button>
              );
            })}
          </div>
          <m.div
            className="sf-detail"
            key={selectedLift}
            initial={reduced ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <div className="sf-target-control">
              <div>
                <h3>Цель · {lift.label}</h3>
                <p>
                  {lift.remainingKg === null
                    ? "Нет результата"
                    : lift.remainingKg === 0
                      ? "Цель достигнута"
                      : `Осталось ${fmt(lift.remainingKg)} кг`}
                </p>
              </div>
              <div className="sf-target-stepper">
                <button
                  type="button"
                  aria-label={`Уменьшить цель ${lift.label} на 2,5 кг`}
                  disabled={lift.targetKg <= 20}
                  onClick={() => updateTarget(-2.5)}
                >
                  <Minus size={18} />
                </button>
                <strong aria-live="polite">{fmt(lift.targetKg)} кг</strong>
                <button
                  type="button"
                  aria-label={`Увеличить цель ${lift.label} на 2,5 кг`}
                  disabled={lift.targetKg >= 500}
                  onClick={() => updateTarget(2.5)}
                >
                  <Plus size={18} />
                </button>
              </div>
            </div>
            <div className="sf-summary" role="status">
              <strong>{outlook(lift)}</strong>
              {last && (
                <p>
                  {fmt(last.e1rm)} кг · {DateText.day(last.date)}
                  {lift.weeklyRateKg !== null &&
                    ` · ${pace.format(lift.weeklyRateKg)} кг/нед.`}
                </p>
              )}
              {lift.projectionRateKg !== null &&
                lift.projectionRateKg !== lift.weeklyRateKg && (
                  <p>Для прогноза темп ограничен до +3,5 кг/нед.</p>
                )}
            </div>
            <ForecastMiniChart lift={lift} />
            {lift.projected9WeeksKg !== null && (
              <p>
                Через 9 недель при том же темпе ·{" "}
                <b>≈ {fmt(lift.projected9WeeksKg)} кг</b>
              </p>
            )}
            <details>
              <summary>На чём основан прогноз</summary>
              <p>
                Дней с результатами за 180 дней: {lift.sampleCount}.{" "}
                {lift.r2 !== null &&
                  `Период: ${lift.spanDays} дн. · R² = ${pace.format(lift.r2).replace("+", "")}.`}{" "}
                График показывает до 14 последних точек и до 16 недель прогноза.
              </p>
              <p>
                1ПМ — оценка веса на один повтор по формуле Эпли. Учитываем
                лучший рабочий подход дня до 12 повторов, без разминок,
                разгрузок и частичных повторов. Свежие дни сильнее влияют на
                темп. Срок ориентировочный, не гарантия рекорда.
              </p>
            </details>
            <div className="sf-tools">
              {targets[selectedLift] !== undefined && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => updateTarget(null)}
                >
                  Сбросить цель
                </button>
              )}
              {lift.progressKey && onOpenLift && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => onOpenLift(lift.progressKey!)}
                >
                  График <ChevronRight size={16} />
                </button>
              )}
            </div>
          </m.div>
        </div>
      </div>
    </section>
  );
}
