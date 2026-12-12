import { exerciseForEntry } from "../lib/catalog";
import type { RoutinePeriodization, SetEntry, WorkoutExercise } from "../lib/types";
import { LaidDupPlan, type LaidDayPlan } from "./LaidDupPlan";
import { LaidV2Log } from "./LaidV2Log";
import { SmartRestPlanner } from "./SmartRestPlanner";

export type WorkoutRestContext = {
  fallbackSeconds: number;
  inDeload: boolean;
  plan?: LaidDayPlan | null;
  periodization?: RoutinePeriodization;
};

/** A checkmark in the editor and an Android notification start precisely the same rest. */
export class WorkoutSetRest {
  static forSet(entry: WorkoutExercise, setIndex: number, shortTransition: boolean, context: WorkoutRestContext, next?: SetEntry) {
    if (shortTransition) return { seconds: 15, label: "Суперсет · 0:15" };
    const target = next && LaidV2Log.target(next);
    if (target) return { seconds: target.restSeconds, label: `План DUP · ${SmartRestPlanner.formatShort(target.restSeconds)}` };
    const set = entry.sets[setIndex];
    const { plan, periodization } = context;
    if (plan && periodization && !set.warmup) {
      const seconds = LaidDupPlan.restSecondsForSet(periodization.day, entry.exerciseId, plan, {
        isTopSet: !entry.sets.slice(0, setIndex).some((other) => !other.warmup),
        reps: set.reps || undefined,
        substitutions: periodization.substitutions,
        deload: context.inDeload,
      });
      return { seconds, label: `План DUP · ${SmartRestPlanner.formatShort(seconds)}` };
    }
    return new SmartRestPlanner(context).recommend(exerciseForEntry(entry), set);
  }
}
