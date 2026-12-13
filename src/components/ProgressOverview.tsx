import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ProgressOverview as Overview, OVERVIEW_PERIODS, type OverviewPeriod } from "../domain/ProgressOverview";
import { browserTimeZone } from "../lib/calendar";
import { StrengthTotal } from "../domain/StrengthTotal";
import { DAY_NAMES } from "../domain/TrainingProgram";
import { DateText } from "../domain/DateText";
import { VolumeLabel } from "../domain/VolumeLabel";
import { CalendarDays, Dumbbell, Layers3, TrendingUp } from "lucide-react";
import { JournalMarker } from "./JournalMarker";
import TrainingCalendarCard from "./TrainingCalendarCard";
import WeeklyTrendChart from "./WeeklyTrendChart";
import StrengthTotalCard from "./StrengthTotalCard";
import StrengthForecastCard from "./StrengthForecastCard";
import WeakLinkRadarCard from "./WeakLinkRadarCard";
import HypertrophyAuditCard from "./HypertrophyAuditCard";
import { quantity } from "../lib/quantity";
import type { Workout, Settings, Routine } from "../lib/model";

function AnalysisSection({
  title,
  hint,
  initiallyOpen = false,
  children,
}: {
  title: string;
  hint?: string;
  initiallyOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const summary = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!initiallyOpen) return;
    setOpen(true);
    const id = requestAnimationFrame(() => {
      summary.current?.focus({ preventScroll: true });
      summary.current?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(id);
  }, [initiallyOpen]);

  return (
    <details className="progress-disclosure" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary ref={summary}>
        {hint ? (
          <>
            <span>{title}</span>
            <small>{hint}</small>
          </>
        ) : (
          title
        )}
      </summary>
      {open ? <div className="tel-panel progress-analysis-body">{children}</div> : null}
    </details>
  );
}

const compactPeriod: Record<OverviewPeriod, string> = {
  "4w": "4 нед",
  "8w": "8 нед",
  "12w": "12 нед",
  "6m": "6 мес",
  year: "Год",
  all: "Всё",
};

const percent = (value: number) => (value > 0 ? "+" : "") + value + "%";
const signedInt = (value: number) => (value > 0 ? `+${value}` : `${value}`);

export default function ProgressOverview({
  accountId,
  workouts,
  routines,
  today,
  settings,
  bodyMassKg,
  onStrength,
  onOpenExerciseDetail,
  openAnalysis,
  coach,
}: {
  accountId: string;
  workouts: Workout[];
  routines: Routine[];
  today: string;
  settings: Settings;
  bodyMassKg: number | null;
  onStrength: (key: string) => void;
  onOpenExerciseDetail: (exerciseId: string) => void;
  openAnalysis: boolean;
  coach: ReactNode;
}) {
  const [period, setPeriod] = useState<OverviewPeriod>("4w");
  const [compareOpen, setCompareOpen] = useState(false);
  const zone = settings.timeZone ?? browserTimeZone();
  const summary = useMemo(() => {
    const now = new Date();
    const days = Overview.days(period, workouts, zone, now, today);
    const data = Overview.calculate(workouts, days, zone, now, today);
    const buckets = data.workouts ? Overview.weekly(data.current, data.start, data.end, zone, now) : [];
    const pulse = StrengthTotal.weekdayPulse(data.current, zone, now);
    return { data, buckets, pulse };
  }, [period, workouts, zone, today]);
  const { data, buckets, pulse } = summary;
  const total = useMemo(() => StrengthTotal.fromWorkouts(workouts, zone, bodyMassKg), [workouts, zone, bodyMassKg]);
  const selectedPeriod = OVERVIEW_PERIODS.find((p) => p.id === period)!;
  const periodLabel = period === "all" ? "За всё время" : "За " + selectedPeriod.label.toLowerCase();

  return (
    <div className="progress-overview tel-panel journal-in">
      <section className="progress-summary" aria-label="Сводка прогресса">
        <header className="progress-summary-head">
          <div>
            <h2>Сводка за период</h2>
            <p className="overview-period progress-caption">
              {periodLabel}: <time dateTime={data.start}>{DateText.day(data.start)}</time> —{" "}
              <time dateTime={data.end}>{DateText.day(data.end)}</time>
            </p>
          </div>
          <div className="journal-switch compact progress-period" role="group" aria-label="Период прогресса">
            {OVERVIEW_PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-label={p.label}
                aria-pressed={p.id === period}
                onClick={() => setPeriod(p.id)}
              >
                {p.id === period && <JournalMarker id="progress-period" />}
                <span className="period-full">{p.label}</span>
                <span className="period-short">{compactPeriod[p.id]}</span>
              </button>
            ))}
          </div>
        </header>

        {data.workouts ? (
          <dl key={period} className="progress-metrics journal-in">
            <div>
              <dt>
                <CalendarDays size={16} aria-hidden="true" />
                Тренировки
              </dt>
              <dd>{data.workouts}</dd>
              <dd className="progress-caption">
                Активных недель: {data.activeWeeks} из {data.totalWeeks}
              </dd>
            </div>
            <div>
              <dt>
                <Layers3 size={16} aria-hidden="true" />
                Рабочие подходы
              </dt>
              <dd>{data.sets}</dd>
              <dd className="progress-caption">
                {data.workloadChange !== null && period !== "all"
                  ? `${percent(data.workloadChange)} к прошлому периоду`
                  : `В среднем ${(data.sets / data.workouts).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} за тренировку`}
              </dd>
            </div>
            <div>
              <dt>
                <Dumbbell size={16} aria-hidden="true" />
                Тоннаж
              </dt>
              <dd>{data.volumeKg < 1000 ? VolumeLabel.kilograms(data.volumeKg) : VolumeLabel.short(data.volumeKg)}</dd>
              <dd className="progress-caption">
                {data.volumeKg >= 1000 && (
                  <>{VolumeLabel.kilograms(data.volumeKg)} · </>
                )}
                {VolumeLabel.overviewCaption(data.volumeKg, data.volumeUnknown)}
              </dd>
            </div>
            <div>
              <dt>
                <TrendingUp size={16} aria-hidden="true" />
                {period === "all" ? "Дни тренировок" : "Изменение 1ПМ"}
              </dt>
              {period === "all" ? (
                <>
                  <dd>{new Set(data.current.map((workout) => workout.date)).size}</dd>
                  <dd className="progress-caption">За весь журнал</dd>
                </>
              ) : (
                <>
                  <dd>{data.strengthChange === null ? "—" : percent(data.strengthChange)}</dd>
                  <dd className="progress-caption">
                    {data.comparedLifts
                      ? "К прошлому периоду · " + quantity(data.comparedLifts, "упражнение", "упражнения", "упражнений")
                      : "Нет сопоставимых записей"}
                  </dd>
                </>
              )}
            </div>
          </dl>
        ) : (
          <p className="progress-caption">За этот период нет рабочих подходов.</p>
        )}
        {period !== "all" && (data.workouts > 0 || data.previousWorkouts > 0) ? (
          <details
            className="progress-disclosure progress-period-compare"
            open={compareOpen}
            onToggle={(event) => setCompareOpen(event.currentTarget.open)}
          >
            <summary>Сравнить с прошлым периодом</summary>
            {compareOpen ? (
              <div className="progress-compare-body journal-in">
                <p className="progress-caption">
                  Текущий: {DateText.day(data.start)} — {DateText.day(data.end)} · Прошлый:{" "}
                  {DateText.day(data.previousStart)} — {DateText.day(data.previousEnd)}
                </p>
                <div className="progress-compare-table" role="table" aria-label="Сравнение периодов">
                  <div className="progress-compare-row is-head" role="row">
                    <span role="columnheader">Показатель</span>
                    <span role="columnheader">Текущий</span>
                    <span role="columnheader">Прошлый</span>
                    <span role="columnheader">Дельта</span>
                  </div>
                  <div className="progress-compare-row" role="row">
                    <span role="rowheader">Тренировки</span>
                    <span role="cell">{data.workouts}</span>
                    <span role="cell">{data.previousWorkouts}</span>
                    <span role="cell">{signedInt(data.workouts - data.previousWorkouts)}</span>
                  </div>
                  <div className="progress-compare-row" role="row">
                    <span role="rowheader">Подходы</span>
                    <span role="cell">{data.sets}</span>
                    <span role="cell">{data.previousSets}</span>
                    <span role="cell">{data.workloadChange !== null ? percent(data.workloadChange) : "—"}</span>
                  </div>
                  <div className="progress-compare-row" role="row">
                    <span role="rowheader">Тоннаж</span>
                    <span role="cell">{VolumeLabel.kilograms(data.volumeKg)}</span>
                    <span role="cell">{VolumeLabel.kilograms(data.previousVolumeKg)}</span>
                    <span role="cell">{data.volumeChange !== null ? percent(data.volumeChange) : "—"}</span>
                  </div>
                  <div className="progress-compare-row" role="row">
                    <span role="rowheader">1ПМ</span>
                    <span role="cell">{data.comparedLifts ? `${data.comparedLifts} упр.` : "—"}</span>
                    <span role="cell">—</span>
                    <span role="cell">{data.strengthChange !== null ? percent(data.strengthChange) : "—"}</span>
                  </div>
                </div>
              </div>
            ) : null}
          </details>
        ) : null}
      </section>

      <div className="progress-board">
        {buckets.length > 0 && (
          <div className="progress-distribution">
            <WeeklyTrendChart buckets={buckets} />
            <section className="pulse-strip" aria-label="Дни тренировок">
              <h2>По дням недели</h2>
              <dl className="pulse-days">
                {DAY_NAMES.map((day, index) => {
                  const count = pulse.counts[index];
                  return (
                    <div className="pulse-day" key={day}>
                      <dt>{day}</dt>
                      <dd>
                        {count}
                        <span className="pulse-day-track" aria-hidden="true">
                          <span
                            className="pulse-day-bar"
                            style={{ height: `${count ? (count / pulse.max) * 100 : 0}%` }}
                          />
                        </span>
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          </div>
        )}
        <StrengthTotalCard summary={total} bodyMassKg={bodyMassKg} onOpenLift={onStrength} />
      </div>

      <TrainingCalendarCard workouts={workouts} today={today} timeZone={zone} />

      <section className="progress-analysis-accordion" aria-label="Дополнительный анализ">
        <AnalysisSection title="Дополнительный анализ" initiallyOpen={openAnalysis}>
          {coach}
        </AnalysisSection>
        <AnalysisSection title="Разряд DOTS и прогноз целей" hint="Присед, жим, тяга">
          <StrengthForecastCard
            accountId={accountId}
            workouts={workouts}
            today={today}
            timeZone={zone}
            bodyMassKg={bodyMassKg}
            onOpenLift={onStrength}
          />
        </AnalysisSection>
        <AnalysisSection title="Пропорции силы и слабые звенья" hint="6 осей баланса">
          <WeakLinkRadarCard
            accountId={accountId}
            workouts={workouts}
            today={today}
            timeZone={zone}
            bodyMassKg={bodyMassKg}
            onOpenExerciseDetail={onOpenExerciseDetail}
          />
        </AnalysisSection>
        <AnalysisSection title="Аудит гипертрофии" hint="Регионы мышц и безопасность">
          <HypertrophyAuditCard
            accountId={accountId}
            workouts={workouts}
            routines={routines}
            today={today}
            timeZone={zone}
            bodyMassKg={bodyMassKg}
            onOpenExerciseDetail={onOpenExerciseDetail}
          />
        </AnalysisSection>
      </section>
    </div>
  );
}
