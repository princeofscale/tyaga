import { calendarWeek, dateLabel, localDate, trailingWindow } from "../lib/calendar";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ChevronDown, Layers, Sparkles } from "lucide-react";
import {
  AUDITED_REGIONS,
  type AuditedHypertrophyRegion,
} from "../domain/BiomechanicsCatalogV3";
import { BiomechanicsProfileStore } from "../domain/BiomechanicsProfile";
import { HypertrophyAuditEngine } from "../domain/HypertrophyAuditEngine";
import { JointGuardEngine, JointPainStore } from "../domain/JointGuardEngine";
import { WeakLinkAnalyzer } from "../domain/WeakLinkAnalyzer";
import { exerciseById, fmt, type Routine, type Workout } from "../lib/model";

import RegionalVolumeList from "./RegionalVolumeList";

type AuditSource = "week" | "program";

function mapWeakLinksToRegions(workouts: Workout[], timeZone?: string, bodyMassKg?: number | null, longLevers = false): AuditedHypertrophyRegion[] {
  const wl = new WeakLinkAnalyzer(workouts, { timeZone, bodyMassKg, longLevers }).build();
  const out = new Set<AuditedHypertrophyRegion>();
  for (const axis of wl.axes) {
    if (axis.status !== "lagging") continue;
    if (axis.id === "row_vs_bench" || axis.id === "row_vs_ohp") {
      out.add("upper_back");
      out.add("delt_rear");
    } else if (axis.id === "vpull_vs_bench") {
      out.add("lats");
    } else if (axis.id === "ohp_vs_bench") {
      out.add("chest_upper");
      out.add("delt_mid");
    } else if (axis.id === "squat_vs_bench") {
      out.add("quads_vasti");
      out.add("quads_rectus_femoris");
    } else if (axis.id === "hinge_vs_squat") {
      out.add("hams_hinge");
      out.add("hams_knee_flexion");
    }
  }
  return [...out];
}

type Props = {
  accountId?: string;
  workouts: Workout[];
  routines?: Routine[];
  today?: string;
  timeZone?: string;
  bodyMassKg?: number | null;
  onOpenExerciseDetail?: (exerciseId: string) => void;
};

export default function HypertrophyAuditCard({
  accountId,
  workouts,
  routines = [],
  today,
  timeZone,
  bodyMassKg,
  onOpenExerciseDetail,
}: Props) {
  const hasRoutines = routines.length > 0;
  const [source, setSource] = useState<AuditSource>("week");
  const [profile, setProfile] = useState(() => BiomechanicsProfileStore.read(undefined, accountId));
  const [painLogs, setPainLogs] = useState(() => JointPainStore.read(undefined, Date.now(), accountId));

  useEffect(() => {
    const sync = () => {
      setProfile(BiomechanicsProfileStore.read(undefined, accountId));
      setPainLogs(JointPainStore.read(undefined, Date.now(), accountId));
    };
    sync();
    window.addEventListener("tyaga:biomechanics-profile-change", sync);
    window.addEventListener("tyaga:joint-pain-change", sync);
    return () => {
      window.removeEventListener("tyaga:biomechanics-profile-change", sync);
      window.removeEventListener("tyaga:joint-pain-change", sync);
    };
  }, [accountId]);

  const priorityRegions = useMemo(
    () => mapWeakLinksToRegions(workouts, timeZone, bodyMassKg, profile.longLevers),
    [workouts, timeZone, bodyMassKg, profile.longLevers],
  );

  const day = today ?? localDate(new Date(), timeZone);
  const report = useMemo(() => {
    const engine = new HypertrophyAuditEngine(new JointGuardEngine());
    if (source === "program" && hasRoutines) {
      return engine.auditRoutines(routines, {
        weekFrom: calendarWeek(day).from,
        longLevers: profile.longLevers,
        painLogs,
        weakLinks: { priorityRegions },
      });
    }
    return engine.auditWorkouts(workouts, {
      today: day,
      timeZone,
      longLevers: profile.longLevers,
      painLogs,
      weakLinks: { priorityRegions },
    });
  }, [source, hasRoutines, routines, workouts, day, timeZone, profile.longLevers, painLogs, priorityRegions]);

  const effectiveSource = source === "program" && !hasRoutines ? "week" : source;
  const range = effectiveSource === "week" ? trailingWindow(day, 7) : calendarWeek(day);
  const scoreTone =
    report.totalScore >= 85
      ? "is-good"
      : report.totalScore >= 65
        ? "is-watch"
        : "is-alert";

  return (
    <section className="tel-card ha-card" aria-label="Аудит гипертрофии">
      <div className="ha-head">
        <div className="ha-title-group">
          <h2>Подходы по мышцам</h2>
          <span className="tiny">{effectiveSource === "week" ? "Выполнено" : "По календарю"} · {dateLabel(range.from)} — {dateLabel(range.through)}</span>
        </div>

        <div className="ha-head-right">
          {profile.longLevers ? (
            <span className="wl-meta-chip is-biomech">
              <Sparkles size={12} aria-hidden="true" />
              Учёт рычагов
            </span>
          ) : null}
          {hasRoutines ? (
            <div className="sf-sex-toggle" role="group" aria-label="Источник аудита">
              <button
                type="button"
                className={effectiveSource === "week" ? "is-active" : ""}
                aria-pressed={effectiveSource === "week"}
                onClick={() => setSource("week")}
              >
                7 дн.
              </button>
              <button
                type="button"
                className={effectiveSource === "program" ? "is-active" : ""}
                aria-pressed={effectiveSource === "program"}
                onClick={() => setSource("program")}
              >
                План
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {effectiveSource === "program" && <p className="tiny">План на текущую неделю с учётом переносов и пропусков, до корректировок нагрузки.</p>}
      {!report.totalSets && !report.unmapped.length ? (
        <div className="ha-empty">
          <Layers size={18} aria-hidden="true" />
          <span>{effectiveSource === "week"
            ? "За последние 7 дней нет завершённых рабочих подходов."
            : "На эту неделю не запланированы рабочие подходы. Проверь дни в календаре."}</span>
        </div>
      ) : <RegionalVolumeList key={`volume:${effectiveSource}`} report={report} />}
      {report.totalSets > 0 && (
        <details className="ha-model" key={`model:${effectiveSource}`}>
          <summary>Оценка по модели <ChevronDown size={16} aria-hidden="true" /></summary>
          <p>Баллы не измеряют рост мышц, нагрузку на суставы или вероятность травмы. Ориентиры — не обязательные нормы.</p>
          <div className="ha-score-grid">
            <div className={`ha-total-box ${scoreTone}`}>
              <span className="ha-total-label">Балл модели</span>
              <strong className="ha-total-num">
                {fmt(report.totalScore)}
                <small>/100</small>
              </strong>
              <span className="ha-total-sub">{report.totalSets} раб. подх.</span>
            </div>

            <div className="ha-submetrics">
              <div className="ha-sub-row">
                <div className="ha-sub-meta">
                  <span>Покрытие {AUDITED_REGIONS.length} зон</span>
                  <b>{fmt(report.regionalCoverageScore)}%</b>
                </div>
                <div className="ha-bar" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, report.regionalCoverageScore)}%` }} />
                </div>
              </div>

              <div className="ha-sub-row">
                <div className="ha-sub-meta">
                  <span>Доля работы в растяжении по модели</span>
                  <b>{fmt(report.stretchStimulusShare)}%</b>
                </div>
                <div className="ha-bar" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, report.stretchStimulusShare)}%` }} />
                </div>
              </div>

              <div className="ha-sub-row">
                <div className="ha-sub-meta">
                  <span>Стимул / усталость (SFR)</span>
                  <b>{fmt(report.averageSfr)} / 10</b>
                </div>
                <div className="ha-bar" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, report.averageSfr * 10)}%` }} />
                </div>
              </div>

              <div className="ha-sub-row">
                <div className="ha-sub-meta">
                  <span>Оценка переносимости по модели</span>
                  <b>{fmt(report.jointSafetyScore)}%</b>
                </div>
                <div className="ha-bar is-safety" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, report.jointSafetyScore)}%` }} />
                </div>
              </div>
            </div>
          </div>

          {report.blindSpots.length > 0 && (
            <p>Ниже ориентира: {report.blindSpots.length} из {AUDITED_REGIONS.length} зон. Необязательно добавлять подходы во все зоны.</p>
          )}
          {!report.unmapped.length && report.recommendations.length > 0 && (
            <div className="ha-recs">
              <strong>Варианты для твоего плана</strong>
              <div className="ha-rec-list">
                {report.recommendations.map((rec, idx) => {
                  const addName = exerciseById(rec.addExerciseId)?.name ?? rec.addExerciseId;
                  const remName = rec.removeExerciseId
                    ? (exerciseById(rec.removeExerciseId)?.name ?? rec.removeExerciseId)
                    : null;
                  return (
                    <div className={`ha-rec-card is-${rec.type}`} key={`${rec.addExerciseId}-${idx}`}>
                      <div className="ha-rec-head">
                        <span className={`ha-rec-badge is-${rec.type}`}>
                          {rec.type === "joint_safety"
                            ? "Суставы"
                            : rec.type === "improve_sfr"
                              ? "SFR"
                              : "Регион"}
                        </span>
                        <div className="ha-rec-title">
                          {remName ? (
                            <>
                              <span className="ha-rec-old">{remName}</span>
                              <ArrowRight size={13} aria-hidden="true" />
                            </>
                          ) : (
                            <span className="ha-rec-plus">+ </span>
                          )}
                          {onOpenExerciseDetail ? (
                            <button
                              type="button"
                              className="ha-rec-link"
                              onClick={() => onOpenExerciseDetail(rec.addExerciseId)}
                            >
                              {addName}
                            </button>
                          ) : (
                            <strong>{addName}</strong>
                          )}
                        </div>
                      </div>
                      <p className="ha-rec-reason">{rec.reason}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </details>
      )}
    </section>
  );
}
