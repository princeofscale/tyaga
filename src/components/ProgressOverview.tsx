import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ProgressOverview as Overview, OVERVIEW_PERIODS, type OverviewPeriod } from "../domain/ProgressOverview";
import { browserTimeZone } from "../lib/calendar";
import type { BodyweightEntry } from "../domain/BodyweightTracker";
import type { WeakLinkSource } from "../domain/WeakLinkAnalyzer";
import { StrengthTotal } from "../domain/StrengthTotal";
import { DAY_NAMES } from "../domain/TrainingProgram";
import { DateText } from "../domain/DateText";
import { VolumeLabel } from "../domain/VolumeLabel";
import { SeriesGoalsOverview } from "../features/progress/SeriesGoalCard";
import { ProgressCalendar } from "../features/progress/ProgressCalendar";
import { PersonalTrends } from "../features/progress/PersonalTrends";
import { ExerciseChanges } from "../features/progress/ExerciseChanges";
import WeeklyTrendChart from "./WeeklyTrendChart";
import StrengthTotalCard from "./StrengthTotalCard";
import StrengthForecastCard from "./StrengthForecastCard";
import WeakLinkRadarCard from "./WeakLinkRadarCard";
import HypertrophyAuditCard from "./HypertrophyAuditCard";
import { quantity } from "../lib/quantity";
import { fmt, type Workout, type Settings, type Routine } from "../lib/model";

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

function PeriodMuscles({ current, timeZone, now }: { current: Workout[]; timeZone: string; now: Date }) {
  const { groups, unmarkedSets } = useMemo(
    () => Overview.muscleVolume(current, timeZone, now), [current, timeZone, now],
  );
  return (
    <div className="overview-muscles">
      {groups.length ? (
        <>
          <p className="progress-caption">
            Прямой подход даёт 1, косвенный — 0,5. Стабилизация не входит в объём.
            Один подход может задействовать несколько групп.
          </p>
          <dl>
            {groups.map(({ muscle, muscleName, actualSets, directSets, indirectSets }) => (
              <div key={muscle}>
                <dt>{muscleName}</dt>
                <dd><strong>{fmt(actualSets)} экв. подх.</strong></dd>
                <dd className="progress-caption">Прямых: {directSets} · косвенных: {indirectSets}</dd>
              </div>
            ))}
          </dl>
          <p className="progress-caption">Здесь — весь выбранный период. Во вкладке «Мышцы» цели учитывают только прямые подходы за календарную неделю.</p>
        </>
      ) : <p className="progress-caption">Нет подходов с разметкой мышц за этот период.</p>}
      {unmarkedSets > 0 && <p className="progress-caption">Без разметки мышц: {quantity(unmarkedSets, "подход", "подхода", "подходов")}. В сводке они учтены.</p>}
    </div>
  );
}

const percent = (value: number) => (value > 0 ? "+" : "") + value + "%";
const signedInt = (value: number) => (value > 0 ? `+${value}` : `${value}`);

export default function ProgressOverview({
  demo,
  accountId,
  workouts,
  routines,
  today,
  settings,
  bodyMassKg,
  weighIns,
  onStrength,
  onOpenExerciseDetail,
  onOpenWorkoutSource,
  openAnalysis,
  coach,
}: {
  demo?: boolean;
  accountId: string;
  workouts: Workout[];
  routines: Routine[];
  today: string;
  settings: Settings;
  bodyMassKg: number | null;
  weighIns?: readonly BodyweightEntry[];
  onStrength: (key: string) => void;
  onOpenExerciseDetail: (exerciseId: string) => void;
  onOpenWorkoutSource: (source: WeakLinkSource) => void;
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
    return { data, buckets, pulse, now };
  }, [period, workouts, zone, today]);
  const { data, buckets, pulse } = summary;
  const total = useMemo(() => StrengthTotal.fromWorkouts(workouts, zone, bodyMassKg), [workouts, zone, bodyMassKg]);
  const selectedPeriod = OVERVIEW_PERIODS.find((p) => p.id === period)!;
  const periodLabel = period === "all" ? "За всё время" : "За " + selectedPeriod.label.toLowerCase();

  return (
    <div className="progress-overview tel-panel">
      {!demo && <SeriesGoalsOverview accountId={accountId} workouts={workouts} timeZone={zone} today={today} onStrength={onStrength} />}
      <section className="progress-analysis-accordion progress-insights" aria-label="Календарь и анализ прогресса">
        <AnalysisSection title="Календарь прогресса" hint="Недели, месяцы и регулярность">
          <ProgressCalendar workouts={workouts} today={today} timeZone={zone} onOpen={onOpenWorkoutSource} />
        </AnalysisSection>
        <AnalysisSection title="Где замедлился прогресс" hint="Упражнения и группы мышц">
          <PersonalTrends workouts={workouts} today={today} timeZone={zone} onStrength={onStrength} onOpen={onOpenWorkoutSource} />
        </AnalysisSection>
      </section>
      <div className="progress-overview-main">
        {buckets.length > 0 && (
          <section className="progress-activity" aria-label="Динамика нагрузки">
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
          </section>
        )}

        <div className="overview-strength-history">
          <h2>Сила за всё время</h2>
          <p className="progress-caption">В каждом движении 1ПМ — оценка максимума на один повтор. Под оценкой — вес × повторы и дата из журнала.</p>
          <StrengthTotalCard summary={total} bodyMassKg={bodyMassKg} onOpenLift={onStrength} />
        </div>
      </div>

      <section className="tel-card progress-summary" aria-label="Сводка прогресса">
        <header className="progress-summary-head">
          <div>
            <h2>Сводка за период</h2>
            <p className="overview-period progress-caption">
              {periodLabel}: <time dateTime={data.start}>{DateText.day(data.start)}</time> —{" "}
              <time dateTime={data.end}>{DateText.day(data.end)}</time>
            </p>
          </div>
          <div className="tel-pill-row progress-periods" role="group" aria-label="Период прогресса">
            {OVERVIEW_PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="tel-pill-btn"
                aria-pressed={p.id === period}
                aria-label={p.id === "6m" ? p.label : undefined}
                onClick={() => setPeriod(p.id)}
              >
                {p.id === "6m" ? (
                  <>
                    <span className="progress-period-long">{p.label}</span>
                    <span className="progress-period-short" aria-hidden="true">6 мес.</span>
                  </>
                ) : p.label}
              </button>
            ))}
          </div>
        </header>

        {data.workouts ? (
          <div className="overview-recorded">
            <h3>Записанная работа</h3>
            <dl className="progress-metrics">
              <div>
                <dt>Тренировки</dt>
                <dd>{data.workouts}</dd>
                <dd className="progress-caption">Активных недель: {data.activeWeeks} из {data.totalWeeks}</dd>
              </div>
              <div>
                <dt>Рабочие подходы</dt>
                <dd>{data.sets}</dd>
                {data.workloadChange !== null && (
                  <dd className="progress-caption">{percent(data.workloadChange)} к прошлому периоду</dd>
                )}
              </div>
              <div>
                <dt>Тоннаж</dt>
                <dd>{VolumeLabel.short(data.volumeKg)}</dd>
                <dd className="progress-caption">{VolumeLabel.overviewCaption(data.volumeKg, data.volumeUnknown)}</dd>
              </div>
              <div>
                <dt>RIR указан</dt>
                <dd>{data.knownRirSets} из {data.sets}</dd>
                <dd className="progress-caption">
                  {data.avgRir === null ? "Нет данных о запасе" : `Средний RIR: ${fmt(data.avgRir)}`}
                </dd>
              </div>
            </dl>
            <p className="progress-caption">
              Разминка не входит в сводку. RIR — запас повторений.
              {data.unknownRirSets > 0 && ` Пропуск не означает отказ. Без RIR: ${data.unknownRirSets}. Эти подходы учтены${data.knownRirSets ? ", но не входят в среднее" : ""}.`}
            </p>
          </div>
        ) : <p className="progress-caption">За этот период нет рабочих подходов.</p>}
        {period !== "all" && (data.workouts > 0 || data.previousWorkouts > 0) ? (
          <details
            className="progress-disclosure progress-period-compare"
            open={compareOpen}
            onToggle={(event) => setCompareOpen(event.currentTarget.open)}
          >
            <summary><span>Сравнить с прошлым периодом</span></summary>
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
                </div>
              </div>
            ) : null}
          </details>
        ) : null}
        {data.workouts >= 2 && <ExerciseChanges key={period} workouts={workouts} from={data.start} through={data.end}
          timeZone={zone} now={summary.now} onStrength={onStrength} />}
        {data.workouts > 0 && (
          <div className="overview-calculations">
            <h3>Расчёты за период</h3>
            {period !== "all" && (
              <div className="overview-strength-change">
                <strong>Расчётный 1ПМ</strong>
                <b>{data.strengthChange === null ? "—" : percent(data.strengthChange)}</b>
                <p className="progress-caption">
                  {data.comparedLifts
                    ? `Среднее изменение лучших оценок к прошлому периоду · ${quantity(data.comparedLifts, "упражнение", "упражнения", "упражнений")}.`
                    : "Для сравнения нужны оценки одного и того же упражнения в обоих периодах."}
                </p>
              </div>
            )}
            <AnalysisSection title="Объём по мышцам за период">
              <PeriodMuscles current={data.current} timeZone={zone} now={summary.now} />
            </AnalysisSection>
          </div>
        )}
      </section>

      <section className="progress-analysis-accordion" aria-label="Дополнительный анализ">
        <AnalysisSection title="Дополнительный анализ" initiallyOpen={openAnalysis}>
          {coach}
        </AnalysisSection>
        <AnalysisSection title="Тренировочный DOTS и прогноз целей" hint="По расчётным 1ПМ: присед, жим, тяга">
          <StrengthForecastCard
            accountId={accountId}
            workouts={workouts}
            today={today}
            timeZone={zone}
            weighIns={weighIns}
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
            onOpenWorkoutSource={onOpenWorkoutSource}
          />
        </AnalysisSection>
        <AnalysisSection title="Аудит гипертрофии" hint="Покрытие 18 областей по разметке упражнений">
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
