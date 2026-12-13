import type { ScheduledTraining } from "../../domain/TrainingCalendar";
import type { Routine, RoutineOccurrenceOverride, Workout } from "../../lib/types";

export type WeekDay = {
  day: string;
  date: string;
  slots: { slot: ScheduledTraining; done?: Workout }[];
  adjustments: { routine: Routine; override: RoutineOccurrenceOverride }[];
  recorded: Workout[];
};

export type WeekDayDescription = { planned: number; logged: number; moved: number; skipped: number; description: string; kinds: number };

export function describeDay({ slots, adjustments, recorded }: WeekDay, past: boolean): WeekDayDescription {
  const planned = slots.filter(({ done }) => !done).length;
  const logged = slots.length - planned + recorded.length;
  const moved = adjustments.filter(({ override }) => override.to !== null).length;
  const skipped = adjustments.length - moved;
  const parts = [
    planned && `${past ? "не записано" : "в плане"} ${planned}`, logged && `записано ${logged}`,
    moved && `перенесено ${moved}`, skipped && `пропущено ${skipped}`,
  ].filter(Boolean);
  return { planned, logged, moved, skipped, description: parts.join(", "), kinds: parts.length };
}
