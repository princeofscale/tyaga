import { CalendarDays, Copy, Eye, Pencil, Play, Trash2 } from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import { LaidDupPlan } from "../domain/LaidDupPlan";
import { type ScheduledTraining } from "../domain/TrainingCalendar";
import { programDateLabel } from "../features/programs/programDates";
import { PlanLine } from "../domain/PlanLine";
import { DAY_NAMES, TrainingProgram, weightSourceSummary } from "../domain/TrainingProgram";
import { entryName, exerciseForEntry, fmt } from "../lib/model";
import { quantity } from "../lib/quantity";
import type { Routine, Workout } from "../lib/types";
import { LaidRoutineLine } from "./LaidDupPanel";

type Props = {
  routine: Routine;
  workouts: Workout[];
  timeZone: string;
  today: string;
  deload: boolean;
  dueToday?: boolean;
  nextSlot?: ScheduledTraining;
  onStart: () => void;
  onPreview?: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onDelete: () => void;
};

export default function ProgramRoutineCard({ routine, workouts, timeZone, today, deload, dueToday, nextSlot, onStart, onPreview, onEdit, onCopy, onDelete }: Props) {
  const reduceMotion = useReducedMotion();
  const program = new TrainingProgram(routine);
  const periodization = LaidDupPlan.periodizationOf(routine);
  const laidLift =
    periodization &&
    LaidDupPlan.dayLiftExerciseId(
      periodization.day,
      periodization.substitutions,
      periodization.version,
    );
  const days = routine.days.length ? routine.days.map((day) => DAY_NAMES[day]).join(" · ") : "Без расписания";
  const visibleExercises = 3;
  const remaining = routine.exercises.length - visibleExercises;
  return (
    <m.article
      className={`routine-card${dueToday ? " is-today" : ""}`}
      layout={reduceMotion ? false : "position"}
      transition={{ layout: { type: "spring", stiffness: 420, damping: 38 } }}
    >
      <header className="routine-card-top">
        <div>
          <h3>{routine.name}</h3>
        </div>
        <button type="button" className="icon-button routine-edit" aria-label={`Редактировать программу ${routine.name}`} onClick={onEdit}>
          <Pencil size={16} aria-hidden="true" />
          <span aria-hidden="true">Править</span>
        </button>
      </header>
      <div className="routine-schedule">
        {nextSlot ? (
          <p className="routine-next">
            <CalendarDays size={14} aria-hidden="true" />
            <strong>{dueToday ? "Сегодня" : "По плану"}</strong>
            <time dateTime={nextSlot.date}>{programDateLabel(nextSlot.date, today)}</time>
            {nextSlot.originalDate !== nextSlot.date ? <span>· перенос с <time dateTime={nextSlot.originalDate}>{programDateLabel(nextSlot.originalDate, today)}</time></span> : null}
          </p>
        ) : null}
        <p className="routine-days">
          <span>{nextSlot && routine.days.length ? `Обычно: ${days}` : days}</span>
          {dueToday && !nextSlot ? <strong>Сегодня</strong> : null}
        </p>
      </div>
      <p className="routine-summary">
        {quantity(routine.exercises.length, "упражнение", "упражнения", "упражнений")}
        {" · "}{quantity(program.workingSets, "рабочий подход", "рабочих подхода", "рабочих подходов")}
      </p>
      {periodization ? <LaidRoutineLine routine={routine} workouts={workouts} today={today} dueToday={dueToday} /> : null}
      {deload ? <p className="routine-deload">Разгрузочная неделя · половина подходов, 70% веса</p> : null}
      {routine.exercises.length ? (
        <ul className="routine-exercise-names" role="list" aria-label="Упражнения программы">
          {routine.exercises.slice(0, visibleExercises).map((entry, index) => (
            <li key={`${entry.exerciseId}:${index}`}>
              <span>{entryName(entry)}</span>
              {entry.exerciseId !== laidLift && exerciseForEntry(entry)?.recording.type !== "duration" ? <b>{PlanLine.sets(entry)}</b> : null}
            </li>
          ))}
          {remaining > 0 ? <li className="routine-extra">Ещё {quantity(remaining, "упражнение", "упражнения", "упражнений")}</li> : null}
        </ul>
      ) : null}
      <small className="routine-weight-notes">
        {routine.progression === "double" ? `${routine.repMin}–${routine.repMax} повт. · шаг ${fmt(routine.incrementKg)} кг · ` : null}
        {weightSourceSummary(program.weightSources(workouts, timeZone, today))}
      </small>
      <footer className="routine-card-actions">
        <m.button type="button" className="button secondary routine-start" whileTap={reduceMotion ? undefined : { scale: 0.98 }} onClick={onStart}>
          <Play size={16} fill="currentColor" aria-hidden="true" />
          Начать
        </m.button>
        {onPreview ? (
          <button type="button" className="icon-button" aria-label={`Превью программы ${routine.name}`} title="Превью мышц и объёма" onClick={onPreview}>
            <Eye size={16} aria-hidden="true" />
          </button>
        ) : null}
        <button type="button" className="icon-button" aria-label={`Копировать программу ${routine.name}`} onClick={onCopy}>
          <Copy size={16} aria-hidden="true" />
        </button>
        <button type="button" className="icon-button routine-delete" aria-label={`Удалить программу ${routine.name}`} onClick={onDelete}>
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </footer>
    </m.article>
  );
}
