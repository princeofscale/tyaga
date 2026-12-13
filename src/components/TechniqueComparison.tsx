import { SlidersHorizontal } from "lucide-react";
import { ANATOMICAL_MUSCLES } from "../data/muscles";
import { quantity } from "../lib/quantity";
import type { AgentResolveResponse, ClarifyingChip, KinematicDescriptor } from "../domain/KinematicTypesV4";

type Comparison = {
  title: string;
  original: string;
  variants: ClarifyingChip[];
};

const GRIPS = {
  supinated: "Снизу",
  neutral: "Нейтральный",
  pronated: "Сверху",
};

// Only expose controls that make sense for this movement. For example, a
// pullover isn't a row, and a bodyweight squat has no foot platform.
function choices({ actions: a, geometry: g, profile: p }: KinematicDescriptor): Comparison | null {
  if ((a.shoulder_horizontal_adduction ?? 0) >= 0.7 && (a.elbow_extension ?? 0) >= 0.4 &&
      p.implement !== "bodyweight" && p.supportType !== "free_standing") {
    return {
      title: "Наклон спинки",
      original: `${g.benchAngleDeg}°`,
      variants: [0, 30, 60].filter((angle) => angle !== g.benchAngleDeg)
        .map((angle) => ({ id: `bench-${angle}`, label: `${angle}°`, executionPatch: { benchAngle: angle } })),
    };
  }
  if ((a.elbow_flexion ?? 0) >= 0.4 && (a.scapular_retraction ?? 0) >= 0.4 &&
      (a.shoulder_extension_sagittal ?? 0) + (a.shoulder_horizontal_abduction ?? 0) >= 0.4) {
    return {
      title: "Положение локтей и хват",
      original: `${g.shoulderPlaneDeg}° · ${GRIPS[g.forearmRotation].toLowerCase()}`,
      variants: [
        { id: "tucked", label: "15° · нейтральный", executionPatch: { grip: "narrow neutral tucked 15°" } },
        { id: "flared", label: "75° · сверху", executionPatch: { grip: "wide pronated flared 75°" } },
      ].filter(({ id }) => id === "tucked"
        ? g.shoulderPlaneDeg !== 15 || g.forearmRotation !== "neutral"
        : g.shoulderPlaneDeg !== 75 || g.forearmRotation !== "pronated"),
    };
  }
  if ((a.elbow_flexion ?? 0) >= 0.8 && (a.shoulder_extension_sagittal ?? 0) < 0.4 &&
      (a.shoulder_adduction_frontal ?? 0) < 0.4 && (a.scapular_retraction ?? 0) < 0.4) {
    return {
      title: "Хват при сгибании",
      original: GRIPS[g.forearmRotation].toLowerCase(),
      variants: Object.entries(GRIPS).filter(([id]) => id !== g.forearmRotation)
        .map(([grip, label]) => ({ id: grip, label, executionPatch: { grip } })),
    };
  }
  if ((a.knee_extension ?? 0) >= 0.6 && (a.hip_extension ?? 0) >= 0.35 &&
      p.implement === "machine" && p.supportType === "machine_guided") {
    const height = { low: "низко", mid: "по центру", high: "высоко" };
    const width = { narrow: "узко", shoulder: "на ширине плеч", wide: "широко" };
    const original = `${height[g.stanceFootHeight]} · ${width[g.stanceWidth]}`;
    return {
      title: "Стопы на платформе",
      original,
      variants: [
        { id: "low", label: "Низко · узко", executionPatch: { stance: "low narrow" } },
        { id: "mid", label: "По центру · на ширине плеч", executionPatch: { stance: "mid shoulder" } },
        { id: "high", label: "Высоко · широко", executionPatch: { stance: "high wide" } },
      ].filter(({ label }) => label.toLowerCase() !== original),
    };
  }
  return null;
}

function role(result: AgentResolveResponse, id: string) {
  const has = (muscles: readonly string[]) => muscles.includes(id);
  if (has(result.solved.primaryMuscles)) return "основная";
  if (has(result.solved.assistantMuscles)) return "вспомогательная";
  if (has(result.solved.stabilizerMuscles)) return "стабилизатор";
  return "не указана";
}

export default function TechniqueComparison({
  original, current, selected, onSelect,
}: {
  original: AgentResolveResponse;
  current: AgentResolveResponse;
  selected: ClarifyingChip | null;
  onSelect: (chip: ClarifyingChip | null) => void;
}) {
  const options = choices(original.descriptor);
  if (!options) return null;
  const changes = selected && current.verification.passed
    ? ANATOMICAL_MUSCLES.map(({ id, name }) => ({ id, name, from: role(original, id), to: role(current, id) }))
      .filter(({ from, to }) => from !== to)
    : [];
  return (
    <div className="bma-live-exec" role="group" aria-label="Сравнить технику">
      <span className="bma-live-label">
        <SlidersHorizontal size={15} aria-hidden="true" />
        {options.title}
      </span>
      <div className="bma-clarify-chips">
        <button type="button" className="bma-exec-chip" aria-pressed={!selected} onClick={() => onSelect(null)}>
          Исходный · {options.original}
        </button>
        {options.variants.map((chip) => (
          <button type="button" className="bma-exec-chip" key={chip.id}
            aria-pressed={selected?.id === chip.id} onClick={() => onSelect(chip)}>
            {chip.label}
          </button>
        ))}
      </div>
      <div role="status" aria-atomic="true">
        {!selected ? "Выбери вариант, чтобы сравнить роли мышц."
          : !current.verification.passed ? "Не удалось оценить этот вариант. Вернись к исходному."
          : changes.length === 0 ? "Роли мышц не изменились."
          : `Роли изменились у ${quantity(changes.length, "мышцы", "мышц", "мышц")}.`}
      </div>
      {changes.length ? (
        <details className="bma-details">
          <summary>Что изменилось</summary>
          <dl className="bma-diff">
            {changes.map(({ id, name, from, to }) => (
              <div key={id}><dt>{name}</dt><dd>{from} → {to}</dd></div>
            ))}
          </dl>
        </details>
      ) : null}
    </div>
  );
}
