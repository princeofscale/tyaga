import type { Exercise, Workout } from "../lib/types";
import { AnalyticsFacts } from "./AnalyticsFacts";
import { MuscleParticipation } from "./MuscleParticipation";
import { resolveMuscleMapping, targetVolumeRoles } from "./TargetVolumeRoles";
import type { AnalysisOptions } from "./TrainingAnalytics";

export type UnmarkedExercise = { exerciseId: string; name: string; sets: number; exercise?: Exercise };
export type CoverageReport = { exercises: number; sets: number; items: UnmarkedExercise[] };

/**
 * Какие подходы «Мышцы» не могут учесть: у упражнения нет ни разметки каталога, ни выбранных групп мышц.
 * Именно из-за них «Пресс 0» при трёх упражнениях на пресс — экран должен говорить об этом, а не молчать.
 */
export class MuscleCoverage {
  /** Нет мышц ни в самом упражнении, ни в отмеченных владельцем группах. */
  static unmarked(exercise: Exercise | undefined) {
    const { primary, secondary } = targetVolumeRoles(exercise);
    return primary.length === 0 && secondary.length === 0;
  }

  /** Есть зоны (например, архивный каталог v1), но нет детальной анатомической разметки мышц для карты тела. */
  static anatomicallyUnmapped(exercise: Exercise | undefined): boolean {
    if (!exercise || this.unmarked(exercise)) return false;
    return MuscleParticipation.roles(exercise).length === 0;
  }

  /** Упражнения «Мои» без разметки — то, что массовая разметка предлагает выбрать первым. */
  static unmarkedPersonal(personal: Exercise[]) {
    return personal.filter((e) => this.unmarked(e));
  }

  /** Упражнения каталога (не «Мои») без мышц, которые есть в журнале: их размечают своей копией. */
  static catalogGaps(workouts: Workout[], options: AnalysisOptions = {}) {
    return this.report(workouts, options).items.filter((i) => i.exercise && !i.exercise.custom).map((i) => i.exercise!);
  }

  /** Подходы выбранных тренировок (те же, что идут в «Мышцы»), которые попали в упражнения без разметки. */
  static report(workouts: Workout[], options: AnalysisOptions = {}, nameOf?: (id: string, fallback: string) => string): CoverageReport {
    const byId = new Map<string, UnmarkedExercise>();
    for (const fact of new AnalyticsFacts(workouts, options).sets()) {
      const exercise = resolveMuscleMapping(fact, options.mapping);
      if (!this.unmarked(exercise)) continue;
      const fallbackName = fact.entry.displayNameSnapshot ?? exercise?.name ?? fact.entry.exerciseId;
      const row = byId.get(fact.entry.exerciseId) ?? {
        exerciseId: fact.entry.exerciseId,
        name: nameOf?.(fact.entry.exerciseId, fallbackName) ?? fallbackName,
        sets: 0,
        exercise,
      };
      row.sets += 1;
      byId.set(fact.entry.exerciseId, row);
    }
    const items = [...byId.values()].sort((a, b) => b.sets - a.sets);
    return { exercises: items.length, sets: items.reduce((n, i) => n + i.sets, 0), items };
  }
}
