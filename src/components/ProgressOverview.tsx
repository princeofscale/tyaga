import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ProgressOverview as Overview, OVERVIEW_PERIODS, type OverviewPeriod } from "../domain/ProgressOverview";
import { browserTimeZone } from "../lib/calendar";
import { StrengthTotal } from "../domain/StrengthTotal";
import { DAY_NAMES } from "../domain/TrainingProgram";
import { DateText } from "../domain/DateText";
import { VolumeLabel } from "../domain/VolumeLabel";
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
    <div className="progress-overview tel-panel">
      <section className="tel-card progress-summary" aria-label="Сводка прогресса">
        <header className="progress-summary-head">
          <div>
            <h2>Сводка за период</h2>
            <p className="overview-period progress-caption">
              {periodLabel}: <time dateTime={data.start}>{DateText.day(data.start)}</time> —{" "}
              <time dateTime={data.end}>{DateText.day(data.end)}</time>
            </p>
          </div>
          <div className="tel-pill-row is-wrap" role="group" aria-label="Период прогресса">
            {OVERVIEW_PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="tel-pill-btn"
                aria-pressed={p.id === period}
                onClick={() => setPeriod(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </header>

        {data.workouts ? (
          <dl className="progress-metrics">
            <div>
              <dt>Тренировки</dt>
              <dd>{data.workouts}</dd>
              <dd className="progress-caption">Активных недель: {data.activeWeeks} из {data.totalWeeks}</dd>
            </div>
            <div>
              <dt>Рабочие подходы</dt>
              <dd>{data.sets}</dd>
              {data.workloadChange !== null ? (
                <dd className="progress-caption">{percent(data.workloadChange)} к прошлому периоду</dd>
              ) : null}
            </div>
            <div>
              <dt>Тоннаж</dt>
              <dd>{VolumeLabel.short(data.volumeKg)}</dd>
              <dd className="progress-caption">
                {VolumeLabel.overviewCaption(data.volumeKg, data.volumeUnknown)}
              </dd>
            </div>
            <div>
              <dt>Изменение 1ПМ</dt>
              <dd>{data.strengthChange === null ? "—" : percent(data.strengthChange)}</dd>
              <dd className="progress-caption">
                {data.comparedLifts
                  ? "Оценка к прошлому периоду · " + quantity(data.comparedLifts, "упражнение", "упражнения", "упражнений")
                  : period === "all"
                    ? "За весь журнал"
                    : "Нет сопоставимых записей"}
              </dd>
            </div>
          </dl>
        ) : <p className="progress-caption">За этот период нет рабочих подходов.</p>}
        {period !== "all" && (data.workouts > 0 || data.previousWorkouts > 0) ? (
          <details
            className="progress-disclosure progress-period-compare"
            open={compareOpen}
            onToggle={(event) => setCompareOpen(event.currentTarget.open)}
          >
            <summary>Сравнить с прошлым периодом</summary>
            {compareOpen ? (
              <div className="progress-compare-body">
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
                    <span role="cell">
                      {data.workloadChange !== null ? percent(data.workloadChange) : "—"}
                    </span>
                  </div>
                  <div className="progress-compare-row" role="row">
                    <span role="rowheader">Тоннаж</span>
                    <span role="cell">{VolumeLabel.short(data.volumeKg)}</span>
                    <span role="cell">{VolumeLabel.short(data.previousVolumeKg)}</span>
                    <span role="cell">
                      {data.volumeChange !== null ? percent(data.volumeChange) : "—"}
                    </span>
                  </div>
                  <div className="progress-compare-row" role="row">
                    <span role="rowheader">1ПМ</span>
                    <span role="cell">{data.comparedLifts ? `${data.comparedLifts} упр.` : "—"}</span>
                    <span role="cell">—</span>
                    <span role="cell">
                      {data.strengthChange !== null ? percent(data.strengthChange) : "—"}
                    </span>
                  </div>
                </div>
              </div>
            ) : null}
          </details>
        ) : null}
      </section>

      {buckets.length ? (
        <>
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
                        <span className="pulse-day-bar" style={{ height: `${count ? (count / pulse.max) * 100 : 0}%` }} />
                      </span>
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        </>
      ) : null}

      <StrengthTotalCard summary={total} bodyMassKg={bodyMassKg} onOpenLift={onStrength} />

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
