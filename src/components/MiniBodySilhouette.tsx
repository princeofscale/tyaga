import type { Exercise, Muscle } from "../lib/types";
import type { WorkoutPreviewAnalysis } from "../domain/WorkoutPreview";

type BodyMap = WorkoutPreviewAnalysis["bodyMap"];

/** A role map (not a volume estimate) for a movement or the union of a routine's movements. */
export function TargetMuscles({ exercises }: { exercises: (Exercise | undefined)[] }) {
  const bodyMap: BodyMap = {};
  for (const exercise of exercises) {
    if (!exercise) continue;
    for (const zone of exercise.secondary) bodyMap[zone] ??= { level: "secondary", intensity: 0.62 };
    for (const zone of exercise.primary) bodyMap[zone] = { level: "primary", intensity: 1 };
  }
  return Object.keys(bodyMap).length ? <MiniBodySilhouette bodyMap={bodyMap} /> : null;
}

function toneProps(bodyMap: BodyMap, muscle: Muscle) {
  const entry = bodyMap[muscle];
  if (!entry) return { className: "wprev-zone is-idle" };
  return {
    className: `wprev-zone is-${entry.level}`,
    style: { opacity: Math.max(0.38, entry.intensity) },
  };
}

/** Минималистичный силуэт спереди и сзади с подсветкой целевых и синергистских мышц тренировки. */
export function MiniBodySilhouette({ bodyMap }: { bodyMap: BodyMap }) {
  return (
    <div className="wprev-silhouettes" aria-hidden="true">
      {/* Вид спереди */}
      <svg viewBox="0 0 88 156" className="wprev-body-svg">
        {/* Голова и шея */}
        <circle cx="44" cy="14" r="9.5" className="wprev-head" />
        <rect x="39" y="23" width="10" height="7" rx="3" className="wprev-head" />
        {/* Плечи */}
        <ellipse cx="22" cy="39" rx="7.5" ry="9" {...toneProps(bodyMap, "shoulders")} />
        <ellipse cx="66" cy="39" rx="7.5" ry="9" {...toneProps(bodyMap, "shoulders")} />
        {/* Грудь */}
        <path d="M29 33 C29 31 42 31 43 34 L43 50 C36 51 29 48 29 43 Z" {...toneProps(bodyMap, "chest")} />
        <path d="M59 33 C59 31 46 31 45 34 L45 50 C52 51 59 48 59 43 Z" {...toneProps(bodyMap, "chest")} />
        {/* Пресс / корпус */}
        <rect x="33" y="52" width="22" height="26" rx="6" {...toneProps(bodyMap, "core")} />
        {/* Бицепсы + предплечья */}
        <rect x="14" y="47" width="9" height="23" rx="4.5" {...toneProps(bodyMap, "biceps")} />
        <rect x="65" y="47" width="9" height="23" rx="4.5" {...toneProps(bodyMap, "biceps")} />
        <rect x="12" y="72" width="7.5" height="20" rx="3.7" className="wprev-head" />
        <rect x="68.5" y="72" width="7.5" height="20" rx="3.7" className="wprev-head" />
        {/* Квадрицепсы */}
        <rect x="28" y="81" width="14" height="35" rx="7" {...toneProps(bodyMap, "quads")} />
        <rect x="46" y="81" width="14" height="35" rx="7" {...toneProps(bodyMap, "quads")} />
        {/* Икры спереди */}
        <rect x="30" y="119" width="10.5" height="28" rx="5" {...toneProps(bodyMap, "calves")} />
        <rect x="47.5" y="119" width="10.5" height="28" rx="5" {...toneProps(bodyMap, "calves")} />
      </svg>

      {/* Вид сзади */}
      <svg viewBox="0 0 88 156" className="wprev-body-svg">
        {/* Голова и шея */}
        <circle cx="44" cy="14" r="9.5" className="wprev-head" />
        <rect x="39" y="23" width="10" height="7" rx="3" className="wprev-head" />
        {/* Задние дельты */}
        <ellipse cx="22" cy="39" rx="7.5" ry="9" {...toneProps(bodyMap, "shoulders")} />
        <ellipse cx="66" cy="39" rx="7.5" ry="9" {...toneProps(bodyMap, "shoulders")} />
        {/* Спина (верх + широчайшие + разгибатели) */}
        <path d="M28 31 L60 31 L56 64 L32 64 Z" rx="6" {...toneProps(bodyMap, "back")} />
        {/* Трицепсы */}
        <rect x="14" y="47" width="9" height="23" rx="4.5" {...toneProps(bodyMap, "triceps")} />
        <rect x="65" y="47" width="9" height="23" rx="4.5" {...toneProps(bodyMap, "triceps")} />
        <rect x="12" y="72" width="7.5" height="20" rx="3.7" className="wprev-head" />
        <rect x="68.5" y="72" width="7.5" height="20" rx="3.7" className="wprev-head" />
        {/* Ягодицы */}
        <ellipse cx="36" cy="76" rx="9" ry="10" {...toneProps(bodyMap, "glutes")} />
        <ellipse cx="52" cy="76" rx="9" ry="10" {...toneProps(bodyMap, "glutes")} />
        {/* Бицепс бедра */}
        <rect x="28" y="86" width="14" height="30" rx="7" {...toneProps(bodyMap, "hamstrings")} />
        <rect x="46" y="86" width="14" height="30" rx="7" {...toneProps(bodyMap, "hamstrings")} />
        {/* Икры */}
        <rect x="30" y="119" width="10.5" height="28" rx="5" {...toneProps(bodyMap, "calves")} />
        <rect x="47.5" y="119" width="10.5" height="28" rx="5" {...toneProps(bodyMap, "calves")} />
      </svg>
    </div>
  );
}
