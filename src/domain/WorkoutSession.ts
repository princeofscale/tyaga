import { AnalyticsFacts } from "./AnalyticsFacts";
import { SetCompleteness } from "./SetCompleteness";
import { exerciseForEntry } from "../lib/catalog";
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
    // Неотмеченные пустые строки не должны попадать в запрос: для удержания сервер проверяет секунды, не повторы.
    const exercises = performed.map((e) => {
      const timed = exerciseForEntry(e)?.recording.type === "duration";
      const kept = e.sets.filter((s) => s.done || (timed ? SetCompleteness.validDuration(s.durationSeconds) : s.reps >= 1));
      return kept.length === e.sets.length ? e : { ...e, sets: kept };
    });
    return {
      workout: exercises.length === this.workout.exercises.length && exercises.every((e, i) => e === performed[i]) ? this.workout : { ...this.workout, exercises },
      removed: this.workout.exercises.length - exercises.length,
    };
  }
  completedWithDuration(minutes: number): Workout {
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
    };
  }
}
