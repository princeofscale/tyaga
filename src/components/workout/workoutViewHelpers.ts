import { exerciseForEntry, fmt, type SetEntry, type WorkoutExercise } from "../../lib/model";

export const GYM_MODE_KEY = "tyaga_workout_view_mode";
export const WAKE_LOCK_KEY = "tyaga_wake_lock";
const LEGACY_WAKE_LOCK_KEY = "tyaga-wake-lock";

export const gymSelectionKey = (workoutId: string) => `${GYM_MODE_KEY}:set:${workoutId}`;

export function savedGymMode(): boolean | null {
  try {
    const mode = localStorage.getItem(GYM_MODE_KEY);
    return mode === "gym" ? true : mode === "list" ? false : null;
  } catch {
    return null;
  }
}

export function readWakeLock(): boolean {
  try {
    const modern = localStorage.getItem(WAKE_LOCK_KEY);
    if (modern !== null) return modern === "1";
    return localStorage.getItem(LEGACY_WAKE_LOCK_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeWakeLock(next: boolean): void {
  try {
    localStorage.setItem(WAKE_LOCK_KEY, next ? "1" : "0");
    localStorage.removeItem(LEGACY_WAKE_LOCK_KEY);
  } catch {
    /* ignore storage errors */
  }
}

/** "80 × 8" for the set at the same position (working or warm-up) last time. */
export function previousLabel(entry: WorkoutExercise, previous?: SetEntry): string {
  if (!previous) return "—";
  const spec = exerciseForEntry(entry)!.recording;
  if (spec.type === "duration") {
    const perSide = spec.allowDistance === false && spec.repsMode === "per_side";
    return `${previous.durationSeconds ?? 0} с${perSide ? " / ст." : ""}`;
  }
  if (spec.loadMode === "bodyweight") return `× ${previous.reps}`;
  if (spec.loadMode === "assisted_bodyweight") {
    return `${fmt(previous.assistanceKg ?? 0)} × ${previous.reps}`;
  }
  return `${fmt(previous.weight)} × ${previous.reps}`;
}

/** Narrow cells wrap "100 × 8" across lines before "×" instead of truncating with ellipsis. */
export const wrapSafe = (label: string) => label.replace(" × ", " ×\u00a0");
