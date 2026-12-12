import { AnalyticsFacts } from "./AnalyticsFacts";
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
    // Неотмеченные пустые строки не должны мешать сохранению фактов: серверу нужны
    // повторы, а для времени и помощи — явные значения соответствующего поля.
    const exercises = performed.map((e) => {
      const recording = exerciseForEntry(e)?.recording;
      const kept = e.sets.filter((s) => s.done || (s.reps >= 1 &&
        (recording?.type !== "duration" || s.durationSeconds !== undefined) &&
        (recording?.loadMode !== "assisted_bodyweight" || s.assistanceKg !== undefined)));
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
