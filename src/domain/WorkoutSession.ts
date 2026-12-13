import { entryName, exerciseForEntry, normalizeWorkoutEntry } from "../lib/catalog";
import { AnalyticsFacts } from "./AnalyticsFacts";
import { SetCompleteness } from "./SetCompleteness";
import type { Workout, WorkoutExercise } from "../lib/types";
export class WorkoutSession {
  constructor(private workout: Workout) {}
  get completedWorkingSets() {
    return new AnalyticsFacts([this.workout]).sets().length;
  }
  add(exercise: WorkoutExercise): Workout {
    if (
      this.workout.exercises.length >= 30 ||
      this.workout.exercises.some((e) => e.exerciseId === exercise.exerciseId)
    )
      return this.workout;
    return {
      ...this.workout,
      exercises: [...this.workout.exercises, exercise],
    };
  }
  /**
   * Упражнения без единого выполненного подхода не сохраняются и не проверяются
   * (например, «укажи тренажёр» требуется только там, где подходы были).
   */
  withoutUnperformed(): { workout: Workout; removed: number } {
    const performed = this.workout.exercises.filter((e) => e.sets.some((s) => s.done));
    // Неотмеченные пустые строки не должны мешать сохранению фактов: серверу нужны
    // повторы, а для времени и помощи — явные значения соответствующего поля.
    const exercises = performed.map((entry) => {
      const definition = exerciseForEntry(entry);
      const recording = definition?.recording;
      const kept = entry.sets.filter((set) => set.done || (
        (recording?.type === "duration" ? SetCompleteness.validDuration(set.durationSeconds) : set.reps >= 1) &&
        (recording?.loadMode !== "assisted_bodyweight" || set.assistanceKg !== undefined)
      ));
      const trimmed = kept.length === entry.sets.length ? entry : { ...entry, sets: kept };
      return normalizeWorkoutEntry(trimmed, definition);
    });
    const unchanged =
      exercises.length === this.workout.exercises.length &&
      exercises.every((e, i) => e === this.workout.exercises[i]);
    return {
      workout: unchanged ? this.workout : { ...this.workout, exercises },
      removed: this.workout.exercises.length - exercises.length,
    };
  }
  completedWithDuration(minutes: number): Workout {
    // Don't discard a checked legacy row or send it to the offline queue; let the user repair it.
    for (const entry of this.workout.exercises) {
      if (exerciseForEntry(entry)?.recording.type !== "duration") continue;
      const invalid = entry.sets.findIndex((s) => s.done && !SetCompleteness.validDuration(s.durationSeconds));
      if (invalid !== -1)
        throw new Error(`${entryName(entry)}, подход ${invalid + 1}: ${SetCompleteness.message("duration")}`);
    }
    if (!this.completedWorkingSets)
      throw new Error("Отметь хотя бы один выполненный рабочий подход.");
    if (!Number.isFinite(minutes))
      throw new Error("Проверь длительность тренировки.");
    return { ...this.workout, duration: Math.max(0, Math.min(1440, minutes)) };
  }
  separateCopy(): Workout {
    return {
      ...this.workout,
      id: crypto.randomUUID(),
      revision: 0,
      createdAt: new Date().toISOString(),
      name: `${this.workout.name} (копия)`.slice(0, 120),
      exercises: this.workout.exercises.map((e) => ({
        ...e,
        sets: e.sets.map(({ laidV2: _laidV2, ...s }) => ({ ...s, id: crypto.randomUUID() })),
      })),
    };
  }
}
