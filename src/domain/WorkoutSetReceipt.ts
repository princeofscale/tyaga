import { exerciseForEntry, recordsLoadedPlates } from "../lib/catalog";
import type { Draft } from "../lib/draft";
import type { SetEntry, WorkoutExercise } from "../lib/types";
import { SetCompleteness } from "./SetCompleteness";
import type { WorkoutFlow, WorkoutSetPosition } from "./WorkoutFlow";

type Measurement = "weight" | "assistanceKg" | "reps" | "durationSeconds" | "rir" | "distanceKm";
export type SetCorrectionValues = Partial<Record<Measurement, string>>;
export type SetCorrectionField = {
  key: Measurement;
  label: string;
  min: number;
  max: number;
  integer?: true;
  optional?: true;
};

type Correction = { draft: Draft } | { error: string };
const fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format;

/** A live receipt for a recorded set, not a way to re-complete it or use its numbers as a plan. */
export class WorkoutSetReceipt {
  static recorded(draft: Draft, flow: WorkoutFlow): WorkoutSetPosition | undefined {
    const marker = draft.lastCompletedSet;
    return marker && flow.positions.find(({ entry, set }) => set.done && set.id === marker.setId &&
      (!marker.exerciseId || entry.exerciseId === marker.exerciseId));
  }

  static upcoming(flow: WorkoutFlow, selected: string | null, recorded: WorkoutSetPosition | undefined): WorkoutSetPosition | undefined {
    const explicit = selected ? flow.positions.find(({ set }) => set.id === selected && !set.done) : undefined;
    return explicit ?? (recorded ? flow.after(recorded.set.id)?.position : flow.positions.find(({ set }) => !set.done));
  }

  static restAfter(next: WorkoutSetPosition | undefined, now: number, seconds: number): Pick<Draft, "restFocus" | "restUntil" | "pausedRest"> {
    return next
      ? { restFocus: { exerciseId: next.entry.exerciseId, setId: next.set.id }, restUntil: now + seconds * 1000, pausedRest: null }
      : { restFocus: undefined, restUntil: null, pausedRest: null };
  }

  static setNumber({ set, number, count }: WorkoutSetPosition): string {
    const title = set.warmup ? "разминка" : set.kind === "dropset" ? "дропсет" : set.kind === "myorep" ? "мио-повторы" : "подход";
    return `${title} ${number}/${count}`;
  }

  static amount({ entry, set }: WorkoutSetPosition, planned = false): string {
    const spec = exerciseForEntry(entry)?.recording;
    if (!spec) return "";
    const perSide = spec.repsMode === "per_side" ? " / ст." : "";
    const load = spec.loadMode === "assisted_bodyweight"
      ? typeof set.assistanceKg === "number" ? `${fmt(set.assistanceKg)} кг помощи` : ""
      : spec.loadMode !== "bodyweight" && set.weight > 0 ? `${fmt(set.weight)} ${this.weightUnit(entry)}` : "";
    if (spec.type === "duration") {
      const seconds = SetCompleteness.validDuration(set.durationSeconds) ? `${fmt(set.durationSeconds)} с${perSide}` : "";
      const distance = spec.allowDistance !== false && set.distanceKm !== undefined ? `${fmt(set.distanceKm)} км` : "";
      return [load, seconds, distance].filter(Boolean).join(" · ");
    }
    const target = planned && !set.warmup && entry.repMin !== undefined && entry.repMax !== undefined
      ? entry.repMin === entry.repMax ? String(entry.repMin) : `${entry.repMin}–${entry.repMax}`
      : "";
    const reps = set.reps > 0 ? String(set.reps) : target;
    if (!reps) return load;
    return load ? `${load} × ${reps}${perSide}` : `${reps} повт.${perSide}`;
  }

  private static weightUnit(entry: WorkoutExercise): string {
    switch (exerciseForEntry(entry)?.recording.loadMode) {
      case "per_implement": return "кг одной гантели";
      case "machine_stack": return recordsLoadedPlates(entry.exerciseId) ? "кг блинов" : "кг на стеке";
      case "added_bodyweight": return "кг доп. веса";
      default: return "кг";
    }
  }

  static fields(entry: WorkoutExercise): SetCorrectionField[] {
    const exercise = exerciseForEntry(entry);
    if (!exercise) return [];
    const { recording: spec } = exercise;
    const perSide = spec.repsMode === "per_side" ? " на сторону" : "";
    const fields: SetCorrectionField[] = [];
    if (spec.loadMode === "assisted_bodyweight") fields.push({ key: "assistanceKg", label: "Помощь, кг", min: 0, max: 1000 });
    else if (spec.loadMode !== "bodyweight") fields.push({ key: "weight", label: `Вес, ${this.weightUnit(entry)}`, min: 0, max: 1000 });
    if (spec.type === "duration") {
      fields.push({ key: "durationSeconds", label: `Секунды${perSide}`, min: 1, max: SetCompleteness.MAX_DURATION_SECONDS, integer: true });
      if (spec.allowDistance !== false) fields.push({ key: "distanceKm", label: "Дистанция, км", min: 0, max: 1000, optional: true });
    } else {
      fields.push({ key: "reps", label: `Повторы${perSide}`, min: 1, max: 200, integer: true });
      fields.push({ key: "rir", label: "RIR", min: 0, max: 10, optional: true });
    }
    return fields;
  }

  static correct(draft: Draft, setId: string, values: SetCorrectionValues): Correction {
    const marker = draft.lastCompletedSet;
    if (draft.editing || draft.retro || marker?.setId !== setId) return { error: "Этот подход больше нельзя исправить здесь." };
    const entryIndex = draft.workout.exercises.findIndex((entry) => (!marker.exerciseId || entry.exerciseId === marker.exerciseId) &&
      entry.sets.some((set) => set.id === setId && set.done));
    const entry = draft.workout.exercises[entryIndex];
    const exercise = entry && exerciseForEntry(entry);
    if (!entry || !exercise) return { error: "Этот подход больше нельзя исправить здесь." };
    const setIndex = entry.sets.findIndex((set) => set.id === setId && set.done);
    const recorded = entry.sets[setIndex];
    const next: SetEntry = { ...recorded };
    const fields = this.fields(entry);
    for (const { key, label, min, max, integer, optional } of fields) {
      const raw = values[key];
      if (raw === undefined) continue;
      const value = raw.trim() === "" ? undefined : Number(raw);
      if (value === undefined && optional) {
        if (key === "rir") next.rir = null;
        if (key === "distanceKm") delete next.distanceKm;
        continue;
      }
      if (value === undefined || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value)))
        return { error: `Проверь поле «${label}».` };
      next[key] = value;
    }
    const missing = SetCompleteness.missing(exercise, next);
    if (missing) {
      const field = fields.find(({ key }) => (missing === "duration" ? "durationSeconds" : missing) === key);
      return { error: `Проверь поле «${field?.label ?? "Подход"}».` };
    }
    if (fields.every(({ key }) => next[key] === recorded[key])) return { draft };
    const sets = entry.sets.map((set, index) => index === setIndex ? next : set);
    const exercises = draft.workout.exercises.map((other, index) => index === entryIndex ? { ...entry, sets } : other);
    return { draft: { ...draft, workout: { ...draft.workout, exercises } } };
  }
}
