import { useMemo, useState } from "react";
import { m, useReducedMotion } from "motion/react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Brain,
  CheckCircle2,
  ChevronRight,
  Flame,
  Info,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import {
  SmartCoach,
  type CoachActionV2,
  type CoachInsightCategory,
  type CoachStateV2,
} from "../domain/SmartCoach";
import { MuscleReadiness } from "../domain/MuscleReadiness";
import { VolumeLandmarksCalculator } from "../domain/VolumeLandmarks";
import type { VolumeReferenceOverrides } from "../domain/VolumeReferences";
import { addCalendarDays, dateWindowLabel, trailingWindow } from "../lib/calendar";
import type { DeloadPlanRecord } from "../domain/DeloadPlan";
import { fmt, localDate, type Routine, type Workout } from "../lib/model";
import { useSeriesGoals } from "../hooks/useSeriesGoals";
import { useLiveClock, useStorageRevision } from "../lib/useNow";
import "../styles/progress.css";

const FILTERS: Array<{ id: "all" | CoachInsightCategory; label: string }> = [
  { id: "all", label: "Все" },
  { id: "overload", label: "Изменения нагрузки" },
  { id: "underload", label: "Объём" },
  { id: "progress", label: "Прогресс" },
  { id: "balance", label: "Баланс" },
];

const CATEGORY_LABEL: Record<CoachInsightCategory, string> = {
  overload: "Изменения нагрузки",
  underload: "Объём",
  progress: "Прогресс",
  balance: "Баланс",
};

const STATE_TONE: Record<CoachStateV2, string> = {
  PEAK_PROGRESSIVE: "is-peak",
  NO_DATA: "is-nodata",
  MANAGE_FATIGUE: "is-manage",
  DELOAD_ACTIVE: "is-deload",
  OVERLOAD_WARNING: "is-overload",
};

function ActionKindIcon({ kind }: { kind: CoachActionV2["kind"] }) {
  switch (kind) {
    case "deload":
      return <ShieldAlert size={16} aria-hidden="true" />;
    case "detraining":
      return <RefreshCw size={16} aria-hidden="true" />;
    case "plateau":
      return <Flame size={16} aria-hidden="true" />;
    case "progression":
    case "tm_update":
    default:
      return <TrendingUp size={16} aria-hidden="true" />;
  }
}

export default function SmartCoachPanel({
  workouts,
  routines,
  today,
  timeZone,
  now,
  accountId,
  bodyMassKg,
  deload,
  volumeReferences,
  demo, onStrength,
}: {
  demo?: boolean;
  onStrength?: (key: string) => void;
  workouts: Workout[];
  routines: Routine[];
  today: string;
  timeZone?: string;
  now?: Date;
  accountId?: string;
  bodyMassKg?: number | null;
  deload?: DeloadPlanRecord | null;
  volumeReferences?: VolumeReferenceOverrides;
}) {
  const reduced = useReducedMotion();
  const [filter, setFilter] = useState<"all" | CoachInsightCategory>("all");
  const liveNow = useLiveClock();
  const effectiveNow = now ?? (localDate(liveNow, timeZone) === today ? liveNow : undefined);
  const storeRev = useStorageRevision([
    "tyaga:biomechanics-profile-change",
    "tyaga:joint-pain-change",
    "tyaga:nutrition-change",
    "tyaga:avoid-exercises-change",
    "tyaga:gym-inventory-change",
  ]);

  const seriesGoals = useSeriesGoals(demo ? undefined : accountId);
  const report = useMemo(() => {
    void storeRev;
    return SmartCoach.analyze(
      workouts,
      routines,
      today,
      timeZone,
      effectiveNow,
      accountId,
      deload,
      { seriesGoals, volumeReferences, ...(bodyMassKg && bodyMassKg > 0 ? { currentBodyweightKg: bodyMassKg } : {}) },
    );
  }, [workouts, routines, today, timeZone, effectiveNow, accountId, bodyMassKg, deload, storeRev, volumeReferences, seriesGoals]);

  const v2 = report.v2;
  const { deload: ewma } = v2;
  const volume = report.volume;
  const bio = report.biomechanics;
  const effortSummary = [
    bio.knownRirSets && `RIR 0–2: ${bio.rirBands.high} из ${bio.knownRirSets} с указанным RIR`,
    bio.workingSets > bio.timedSets && `без RIR: ${bio.unknownRirSets - bio.timedSets}`,
    bio.timedSets && `на время: ${bio.timedSets} подх.`,
  ].filter(Boolean).join("; ");
  const recent = dateWindowLabel(volume.currentWindow);
  const baseline = dateWindowLabel(volume.baselineWindow);
  const recordedGroups = v2.readiness.filter(g => g.hasRecentLoad).length;

  const insightCounts = useMemo(() => {
    const attention = report.insights.filter(
      (i) => i.severity === "critical" || i.severity === "warn",
    ).length;
    const positive = report.insights.filter((i) => i.severity === "good").length;
    return { attention, positive };
  }, [report.insights]);

  const showCategoryFilters = report.insights.length > 4;
  const visibleInsights = useMemo(
    () =>
      !showCategoryFilters || filter === "all"
        ? report.insights
        : report.insights.filter((i) => i.category === filter),
    [report.insights, filter, showCategoryFilters],
  );

  return (
    <div className="coach-panel coach-v2">
      {/* Сглаженная оценка не подменяет записанные результаты ниже. */}
      <m.section
        className={`coach-v2-hero ${STATE_TONE[v2.state]}`}
        aria-label="Нагрузка по журналу"
        initial={reduced ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="coach-v2-hero-top">
          <span className={`coach-v2-state-pill ${STATE_TONE[v2.state]}`}>
            <Brain size={14} aria-hidden="true" />
            {v2.stateLabel}
          </span>
          {report.nextSession.recommendedRir !== "По плану" ? (
            <span className="coach-rir-badge">{report.nextSession.recommendedRir}</span>
          ) : null}
        </div>
        <h2 className="coach-v2-verdict">Нагрузка по журналу</h2>
        <p>{v2.verdict}</p>
        <p className="tiny coach-v2-disclaimer">Индекс записанной нагрузки — это не измерение восстановления, утомления или безопасности тренировки.</p>
        <div className="coach-ewma-bars" aria-label="Индекс записанной нагрузки EWMA">
          <p className="tiny">Сглаженная оценка (EWMA) · последние 35 календарных дней, {dateWindowLabel(trailingWindow(today, 35))}. Более свежие подходы весят больше.</p>
          {[
            { label: "Осевая нагрузка", tau: 4, estimate: ewma.ewmaAxial, reference: ewma.capAxial },
            { label: "Локальная нагрузка", tau: 10, estimate: ewma.ewmaLocal, reference: ewma.capLocal },
          ].map(row => <div key={row.label} className="coach-ewma-row"><div className="coach-ewma-head">
            <span>{row.label} <small className="coach-ewma-tau">τ {row.tau} дн.</small></span>
            <strong>{ewma.workouts35d ? `${fmt(row.estimate)} усл. ед.` : "Нет данных"}</strong>
          </div>{ewma.workouts35d > 0 && <small className="tiny">Ориентир модели: {fmt(row.reference)} усл. ед.</small>}</div>)}
          {ewma.unknownRirSets35d > 0 && <p className="tiny">В индексе для подходов без RIR использован нейтральный множитель 1. Таких подходов: {ewma.unknownRirSets35d}.</p>}
        </div>
        <div className="coach-v2-meta-strip">
          {report.planAdherence && <span><Activity size={13} aria-hidden="true" />План · {dateWindowLabel(trailingWindow(today, 14))}: {report.planAdherence.done}/{report.planAdherence.planned}</span>}
          <span><Flame size={13} aria-hidden="true" />{recent}: {effortSummary || "нет рабочих подходов"}</span>
          <span><TrendingUp size={13} aria-hidden="true" />Жим:тяга · {dateWindowLabel(trailingWindow(today, 28))}: {report.ratios.pushSets}:{report.ratios.pullSets}</span>
        </div>
      </m.section>

      <section className="coach-trends-card" aria-label="Объём и сопоставимые результаты">
        <h3>Объём и результаты — отдельно</h3>
        <p>Последние 7 дней · <b>{recent}</b>: {volume.workingSets} рабочих подх. Сравнение — с предыдущими 21 дн. · <b>{baseline}</b>.</p>
        <p>{VolumeLandmarksCalculator.describeComparison(volume.overall, "подх.")}
          {volume.overall.maxSessionSets !== null ? ` За тренировку максимум ${volume.overall.maxSessionSets} подх., тренировок: ${volume.overall.sessions}.` : ""}</p>
        <p className="tiny">Каждый рабочий подход посчитан один раз, с любым RIR или без него. Для сравнения нужны записи во всех трёх предыдущих неделях и суммарно не меньше 6 подходов; для группы — 6 экв. подх. Полнота журнала неизвестна.</p>
        <details><summary>По мышцам: ориентир, предыдущие недели и максимум за тренировку</summary>
          {volume.assessments.map(a => <p key={a.muscle}><b>{a.muscleName}</b> · {fmt(a.actualSets)} экв. подх. · {a.phaseShort} · {volumeReferences?.[a.muscle] ? "свой MRV" : "справочный MRV"} {fmt(a.bracket.mrv)}. {VolumeLandmarksCalculator.describeComparison(a.comparison, "экв. подх.")}
            {a.comparison.maxSessionSets !== null && ` Максимум за тренировку: ${fmt(a.comparison.maxSessionSets)} экв. подх.; тренировок: ${a.comparison.sessions}.`}</p>)}
          <p className="tiny">Эквиваленты: прямые + 0,5 × косвенные; стабилизация не входит. MRV — верхний ориентир, а не предел восстановления.</p>
        </details>
        {report.performanceDrops.length > 0 ? <><h4>Наблюдения в двух последних сопоставимых тренировках</h4>
          {report.performanceDrops.map((d, i) => <p key={i}><b>{d.name}</b> · {fmt(d.weight)} кг · {d.reason === "less_reserve" ? "тот же вес и повторы, меньше запас" : "тот же вес, при том же или меньшем запасе меньше повторов"}: {d.values.map(fmt).join(" → ")} {d.reason === "less_reserve" ? "RIR" : "повт."}. Даты: {d.dates.join(", ")}.</p>)}
          <p className="tiny">Это результат записанных подходов, а не оценка причины изменения.</p></> :
          <p className="tiny">Два повторных снижения при сопоставимом весе и усилии по этим записям не установлены.</p>}
      </section>

      {report.painFlagsSummary.count > 0 && (
        <div className="coach-pain-banner" role="status">
          <ShieldAlert size={15} aria-hidden="true" />
          <span>
            <b>Ограничения (боль):</b> {report.painFlagsSummary.names.slice(0, 4).join(", ")}
            {report.painFlagsSummary.count > 4 ? ` и ещё ${report.painFlagsSummary.count - 4}` : ""}. Автоповышение для них отключено.
          </span>
        </div>
      )}

      {/* Отдельные действия программы; оценка готовности не используется. */}
      {v2.actions.length > 0 && (
        <div className="coach-v2-actions-wrap">
          <section className="coach-v2-actions" aria-label="Главные действия">
            {v2.actions.map((act) => {
              return (
                <article key={act.id} className={`coach-v2-action-card kind-${act.kind}`}>
                  <div className="coach-v2-action-head">
                    <span className="coach-v2-action-title">
                      <span className={`coach-v2-action-icon kind-${act.kind}`}>
                        <ActionKindIcon kind={act.kind} />
                      </span>
                      <strong>{act.title}</strong>
                    </span>
                    {act.metric && (
                      <span className={`coach-insight-metric kind-${act.kind}`}>{act.metric}</span>
                    )}
                  </div>
                  <p>{act.detail}</p>
                  {act.exerciseKey && onStrength && <button className="text-button coach-series-link" type="button"
                    onClick={() => onStrength(act.exerciseKey!)}>Открыть цель и график</button>}
                </article>
              );
            })}
          </section>
        </div>
      )}

      <section className="coach-readiness-card" aria-label="Недавняя нагрузка по мышцам">
        <div className="coach-readiness-head"><div className="coach-readiness-title-group">
          <h3>Недавняя нагрузка по мышцам</h3><small>За последние 10 суток по {today}. {recordedGroups ? `С записями: ${recordedGroups} из ${v2.readiness.length} групп.` : "Нет данных за 10 суток."}</small>
        </div></div>
        <p className="tiny">Подходы — из журнала. Индекс — условная оценка остаточной нагрузки только по прямым и косвенным подходам. Стабилизация указана отдельно.</p>
        <div className="coach-readiness-grid">{v2.readiness.map(g => <article key={g.id} className="coach-readiness-chip">
          <div className="coach-r-chip-head"><b>{g.label}</b></div>
          {g.hasRecentLoad ? <>
            <p className="tiny">{MuscleReadiness.describeSets(g)} · последняя запись: {MuscleReadiness.describeExposure(g)}</p>
            <small>{g.residualLoadIndex === null ? "Только стабилизация: индекс не рассчитывается." : `Расчётный индекс ${fmt(g.residualLoadIndex)} усл. ед.`}
              {g.imputedRirSets10d > 0 && ` Без RIR: ${g.imputedRirSets10d}; в индексе множитель 1.`}</small>
            {MuscleReadiness.describeEmphasis(g) && <p className="tiny">{MuscleReadiness.describeEmphasis(g)}</p>}
          </> : <small>Нет данных</small>}
        </article>)}</div>
      </section>

      {/* 4. Динамика e1RM по движениям (рост / плато / спад) */}
      {report.liftTrends.length > 0 && (
        <section className="coach-trends-card" aria-label="Динамика силы по упражнениям">
          <h3>Расчётный 1ПМ: {dateWindowLabel(trailingWindow(today, 21))} против {dateWindowLabel({ from: addCalendarDays(today, -55), through: addCalendarDays(today, -21) })}</h3>
          <div className="coach-trends-list">
            {report.liftTrends.slice(0, 6).map((t) => (
              <div key={t.key} className="coach-trend-row">
                <div className="coach-trend-name">
                  <b>{t.name}{t.context ? ` · ${t.context}` : ""}</b>
                  <small>
                    e1RM: {fmt(t.priorE1rm)} → {fmt(t.recentE1rm)} кг · {t.sessionsCount} тр. ·{" "}
                    {t.confidence === "high"
                      ? "больше записей"
                      : t.confidence === "moderate"
                        ? "несколько записей"
                        : "мало записей"}
                  </small>
                </div>
                <span className={`coach-trend-badge ${t.status}`}>
                  {t.changePct > 0 ? `+${fmt(t.changePct)}%` : `${fmt(t.changePct)}%`}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Переработанный «Подробный разбор» на нативном <details> без визуального шума */}
      {report.insights.length > 0 && (
        <details className="coach-v2-disclosure">
          <summary className="coach-v2-disclosure-summary coach-details-toggle">
            <span className="coach-disclosure-main">
              <ChevronRight size={16} className="coach-disclosure-chevron" aria-hidden="true" />
              <span className="coach-disclosure-label">
                Подробный разбор ({report.insights.length})
              </span>
            </span>
            <span className="coach-disclosure-pills">
              {insightCounts.attention > 0 ? (
                <span className="coach-disc-pill is-warn">{insightCounts.attention} внимание</span>
              ) : null}
              {insightCounts.positive > 0 ? (
                <span className="coach-disc-pill is-good">{insightCounts.positive} плюс</span>
              ) : null}
            </span>
          </summary>

          <div className="coach-details-body">
            {showCategoryFilters ? (
              <div className="coach-filter-row" role="tablist" aria-label="Категории анализа">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="tab"
                    aria-selected={filter === f.id}
                    className={`coach-filter-btn${filter === f.id ? " active" : ""}`}
                    onClick={() => setFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="coach-insights-v2-list">
              {visibleInsights.length === 0 ? (
                <p className="coach-insight-detail">В этой категории нет наблюдений.</p>
              ) : (
                visibleInsights.map((insight) => (
                  <article
                    key={insight.id}
                    className={`coach-insight-v2 coach-insight-card sev-${insight.severity}`}
                  >
                    <div className="coach-insight-v2-head">
                      <div className="coach-insight-v2-left">
                        <span className={`coach-insight-v2-icon sev-${insight.severity}`}>
                          {insight.severity === "critical" || insight.severity === "warn" ? (
                            <AlertTriangle size={15} aria-hidden="true" />
                          ) : insight.severity === "good" ? (
                            <CheckCircle2 size={15} aria-hidden="true" />
                          ) : (
                            <Info size={15} aria-hidden="true" />
                          )}
                        </span>
                        <div className="coach-insight-v2-titles">
                          <span className="coach-insight-v2-cat">
                            {CATEGORY_LABEL[insight.category]}
                          </span>
                          <strong className="coach-insight-v2-title">{insight.title}</strong>
                        </div>
                      </div>
                      {insight.metric ? (
                        <span className={`coach-insight-v2-metric sev-${insight.severity}`}>
                          {insight.metric}
                        </span>
                      ) : null}
                    </div>

                    <p className="coach-insight-v2-detail">{insight.detail}</p>

                    <div className="coach-insight-v2-action">
                      <ArrowRight size={14} aria-hidden="true" />
                      <span>{insight.action}</span>
                    </div>
                  </article>
                ))
              )}
            </div>
          </div>
        </details>
      )}
    </div>
  );
}
