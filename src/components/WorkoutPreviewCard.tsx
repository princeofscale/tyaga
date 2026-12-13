import { useMemo, useState } from "react";
import { Activity, ChevronDown, Flame, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { WorkoutPreview, type PreviewMuscleImpact } from "../domain/WorkoutPreview";
import { fmt, localDate, type Muscle, type Workout } from "../lib/model";
import { useLiveClock, useStorageRevision } from "../lib/useNow";
import { MiniBodySilhouette } from "./MiniBodySilhouette";

function phaseTone(phase: PreviewMuscleImpact["phaseAfter"]): string {
  if (phase === "optimal_growth" || phase === "min_growth") return "is-growth";
  if (phase === "overreaching") return "is-over";
  if (phase === "high_volume") return "is-high";
  return "is-base";
}

export default function WorkoutPreviewCard({
  planned,
  history,
  today,
  timeZone,
  now,
  accountId,
  bodyMassKg,
  selectedMuscle = null,
  onSelectMuscle,
}: {
  planned: Workout;
  history: Workout[];
  today: string;
  timeZone?: string;
  now?: Date;
  accountId?: string;
  bodyMassKg?: number | null;
  selectedMuscle?: Muscle | null;
  onSelectMuscle?: (muscle: Muscle | null) => void;
}) {
  const [showAllMuscles, setShowAllMuscles] = useState(false);
  const liveNow = useLiveClock(60_000, !now);
  const bioRev = useStorageRevision(["tyaga:biomechanics-profile-change"]);
  const effectiveNow = now ?? (localDate(liveNow, timeZone) === today ? liveNow : undefined);

  const analysis = useMemo(() => {
    void bioRev;
    return WorkoutPreview.analyze(planned, history, today, timeZone, {
      bodyMassKg,
      now: effectiveNow,
      accountId,
    });
  }, [planned, history, today, timeZone, bodyMassKg, effectiveNow, accountId, bioRev]);

  if (analysis.muscles.length === 0) return null;

  const visibleMuscles = showAllMuscles ? analysis.muscles : analysis.muscles.slice(0, 4);
  const hiddenCount = analysis.muscles.length - visibleMuscles.length;

  return (
    <div className="wprev-card" aria-label="Превью тренировки: мышцы и недельный объём">
      <div className="wprev-top">
        <MiniBodySilhouette bodyMap={analysis.bodyMap} />
        <div className="wprev-summary">
          <div className="wprev-eyebrow">
            <Sparkles size={13} aria-hidden="true" />
            <span>Превью нагрузки</span>
          </div>
          <div className="wprev-chips">
            <span className={`wprev-chip tier-${analysis.axialTier}`}>
              <Activity size={13} aria-hidden="true" />
              Осевая {analysis.axialBeforePct}% → {analysis.axialAfterPct}%
            </span>
            {analysis.estimatedTonnageKg >= 400 ? (
              <span className="wprev-chip">
                <Zap size={13} aria-hidden="true" />
                ~{fmt(Math.round(analysis.estimatedTonnageKg / 100) / 10)} т
                {analysis.tonnageComparison ? ` · ${analysis.tonnageComparison}` : ""}
              </span>
            ) : (
              <span className="wprev-chip">
                <Flame size={13} aria-hidden="true" />
                ~{analysis.estKcal} ккал · база {analysis.compoundSharePct}%
              </span>
            )}
            <span
              className={`wprev-chip${
                !analysis.hasTargetReadinessData
                  ? ""
                  : analysis.lowestTargetReadiness
                    ? " is-caution"
                    : " is-ready"
              }`}
            >
              <ShieldCheck size={13} aria-hidden="true" />
              {!analysis.hasTargetReadinessData
                ? "Нет данных по готовности"
                : analysis.lowestTargetReadiness
                  ? `${analysis.lowestTargetReadiness.name} ${analysis.lowestTargetReadiness.pct}%`
                  : `Индекс целевых · ${analysis.avgTargetReadinessPct}%`}
            </span>
          </div>
          <p className="wprev-sub">
            {analysis.axialTierLabel} · ~{analysis.estKcal} ккал · база {analysis.compoundSharePct}%
          </p>
        </div>
      </div>

      <div className="wprev-muscles" role="list" aria-label="Вклад в недельный объём по мышцам">
        {visibleMuscles.map((m) => {
          const scaleMax = Math.max(m.mrv, m.afterSets, 12);
          const beforePct = Math.min(100, (m.beforeSets / scaleMax) * 100);
          const addedPct = Math.min(100 - beforePct, (m.addedSets / scaleMax) * 100);
          const mevPct = Math.min(96, (m.mev / scaleMax) * 100);
          const isSelected = selectedMuscle === m.muscle;
          const interactive = Boolean(onSelectMuscle);
          return (
            <div
              key={m.muscle}
              className={`wprev-muscle-row${interactive ? " is-interactive" : ""}${isSelected ? " is-selected" : ""}`}
              role="listitem"
              onClick={
                interactive
                  ? () => onSelectMuscle?.(isSelected ? null : m.muscle)
                  : undefined
              }
              onKeyDown={
                interactive
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectMuscle?.(isSelected ? null : m.muscle);
                      }
                    }
                  : undefined
              }
              tabIndex={interactive ? 0 : undefined}
              aria-pressed={interactive ? isSelected : undefined}
              title={interactive ? "Нажми, чтобы подсветить упражнения на эту мышцу" : undefined}
            >
              <div className="wprev-muscle-head">
                <span className="wprev-muscle-name">
                  <b>{m.name}</b>
                  {m.role === "secondary" ? <small>помощь</small> : null}
                  {m.hasReadinessData && m.readinessPct < 75 ? (
                    <small className="is-tired">{m.readinessPct}%</small>
                  ) : null}
                </span>
                <span className="wprev-muscle-nums">
                  <em className="wprev-added">+{fmt(m.addedSets)}</em>
                  <span>
                    {fmt(m.beforeSets)} → <b>{fmt(m.afterSets)}</b>/{m.mavHigh}
                  </span>
                  <span className={`wprev-phase ${phaseTone(m.phaseAfter)}`}>
                    {m.phaseLabelAfter}
                  </span>
                </span>
              </div>
              <div className="wprev-bar-track" aria-hidden="true">
                <span className="wprev-bar-before" style={{ width: `${beforePct}%` }} />
                <span
                  className={`wprev-bar-added ${phaseTone(m.phaseAfter)}`}
                  style={{ left: `${beforePct}%`, width: `${addedPct}%` }}
                />
                <span
                  className="wprev-bar-mev"
                  style={{ left: `${mevPct}%` }}
                  title={`MEV ${m.mev} подх./нед`}
                />
              </div>
            </div>
          );
        })}
      </div>

      {hiddenCount > 0 || showAllMuscles ? (
        <button
          type="button"
          className="text-button wprev-toggle"
          aria-expanded={showAllMuscles}
          onClick={() => setShowAllMuscles((v) => !v)}
        >
          <span>{showAllMuscles ? "Свернуть мышцы" : `Ещё ${hiddenCount} мышц в работе`}</span>
          <ChevronDown
            size={15}
            aria-hidden="true"
            style={{
              transform: showAllMuscles ? "rotate(180deg)" : undefined,
              transition: "transform 160ms ease",
            }}
          />
        </button>
      ) : null}
    </div>
  );
}
