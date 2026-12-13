import { exerciseForEntry, type SetEntry, type WorkoutExercise } from "../../lib/model";

export const GYM_MODE_KEY = "tyaga_workout_view_mode";
export const WAKE_LOCK_KEY = "tyaga_wake_lock";
const LEGACY_WAKE_LOCK_KEY = "tyaga-wake-lock";

export const gymSelectionKey = (accountId: string, workoutId: string, startedAt: number) =>
  `${GYM_MODE_KEY}:set:${JSON.stringify([accountId, workoutId, startedAt])}`;

export function workoutViewMode(saved: string | null, touchPhone: boolean): boolean {
  return saved === "gym" || (saved !== "list" && touchPhone);
}

export function savedGymMode(): boolean {
  let saved: string | null = null;
  try { saved = localStorage.getItem(GYM_MODE_KEY); } catch { /* Private storage: use the device default. */ }
  const phone = typeof matchMedia === "function" && matchMedia("(max-width: 700px) and (pointer: coarse)").matches;
  return workoutViewMode(saved, phone);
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

/** Never label a 1.25 kg step as 1.3 kg. */
export const inputNumber = (n: number) => String(n).replace(".", ",");

/** "80 × 8" for the set at the same position (working or warm-up) last time. */
export function previousLabel(entry: WorkoutExercise, previous?: SetEntry): string {
  if (!previous) return "—";
  const spec = exerciseForEntry(entry)!.recording;
  if (spec.type === "duration") return `${previous.durationSeconds ?? "—"} с`;
  if (spec.loadMode === "bodyweight") return `× ${previous.reps}`;
  if (spec.loadMode === "assisted_bodyweight") {
    return `${previous.assistanceKg == null ? "—" : inputNumber(previous.assistanceKg)} × ${previous.reps}`;
  }
  return `${inputNumber(previous.weight)} × ${previous.reps}`;
}

/** Narrow cells wrap "100 × 8" across lines before "×" instead of truncating with ellipsis. */
export const wrapSafe = (label: string) => label.replace(" × ", " ×\u00a0");
