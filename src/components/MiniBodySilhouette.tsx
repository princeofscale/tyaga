import atlas from "../assets/anatomy/muscle-map.json";
import { AnatomyPresenter } from "../domain/AnatomyPresenter";
import { MUSCLES } from "../data/muscles";
import type { Exercise, Muscle } from "../lib/types";
import type { WorkoutPreviewAnalysis } from "../domain/WorkoutPreview";

type BodyMap = WorkoutPreviewAnalysis["bodyMap"];

/** A role map (not a volume estimate) for a movement or the union of a routine's movements. */
export function TargetMuscles({
  exercises,
}: {
  exercises: (Exercise | undefined)[];
}) {
  const bodyMap: BodyMap = {};
  for (const exercise of exercises) {
    if (!exercise) continue;
    for (const zone of exercise.secondary)
      bodyMap[zone] ??= { level: "secondary", intensity: 0.62 };
    for (const zone of exercise.primary)
      bodyMap[zone] = { level: "primary", intensity: 1 };
  }
  return Object.keys(bodyMap).length ? (
    <MiniBodySilhouette bodyMap={bodyMap} />
  ) : null;
}

function toneProps(bodyMap: BodyMap, muscle: Muscle) {
  const entry = bodyMap[muscle];
  if (!entry) return { className: "wprev-zone is-idle" };
  return {
    className: `wprev-zone is-${entry.level}`,
    style: { opacity: Math.max(0.38, entry.intensity) },
  };
}

// Join paths once per group. Reusing the atlas avoids rendering 159 nodes per card.
const presenter = new AnatomyPresenter([]);
const figures = (["front", "back"] as const).map((side) => ({
  side,
  viewBox: atlas[side].viewBox,
  outline: atlas[side].outline,
  parts: atlas[side].parts.map((part) => ({
    slug: part.slug,
    zone: presenter.part(part.slug, side)?.zone,
    d: Object.values(part.path).flat().join(" "),
  })),
}));

export function MiniBodySilhouette({ bodyMap }: { bodyMap: BodyMap }) {
  const names = (level: string) =>
    MUSCLES.filter((m) => bodyMap[m.id]?.level === level)
      .map((m) => m.name)
      .join(", ");
  const main = names("primary"),
    other = names("secondary");
  const label = [
    main && `Основные: ${main}`,
    other && `Дополнительные: ${other}`,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <div
      className="wprev-silhouettes"
      role="img"
      title={label}
      aria-label={label || "Мышцы спереди и сзади"}
    >
      {figures.map((figure) => (
        <svg
          key={figure.side}
          viewBox={figure.viewBox}
          className="wprev-body-svg"
          aria-hidden="true"
        >
          <path d={figure.outline} className="wprev-outline" />
          {figure.parts.map(({ slug, zone, d }) => (
            <path
              key={slug}
              d={d}
              {...(zone
                ? toneProps(bodyMap, zone)
                : { className: "wprev-head" })}
            />
          ))}
        </svg>
      ))}
    </div>
  );
}
