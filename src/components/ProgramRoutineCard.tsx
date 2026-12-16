import { useState } from "react";
import { CalendarDays, ChevronDown, Copy, Eye, Pencil, Play, Trash2 } from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import { TargetMuscles } from "./MiniBodySilhouette";
import { LaidDupPlan } from "../domain/LaidDupPlan";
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
  onStart: () => void;
  onPreview?: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onDelete: () => void;
};

export default function ProgramRoutineCard({
  routine,
  workouts,
  timeZone,
  today,
  deload,
  onStart,
  onPreview,
  onEdit,
  onCopy,
  onDelete,
}: Props) {
  const reduceMotion = useReducedMotion();
  const program = new TrainingProgram(routine);
  const periodization = LaidDupPlan.periodizationOf(routine);
  const laidLift =
    periodization &&
    LaidDupPlan.dayLiftExerciseId(periodization.day, periodization.substitutions, periodization.version);
  const days = routine.eightDayCycle ? `День ${routine.eightDayCycle.day} из 8` : routine.days.length ? routine.days.map((day) => DAY_NAMES[day]).join(" · ") : "Без расписания";
  const [expanded, setExpanded] = useState(false);
  const remaining = routine.exercises.length - 4;
  return (
    <m.article
      className="routine-card"
      layout={reduceMotion ? false : "position"}
      transition={{ layout: { type: "spring", stiffness: 420, damping: 38 } }}
    >
      <header className="routine-card-top">
        <div>
          <p className="routine-days">
            <CalendarDays size={15} aria-hidden="true" />
            {days}
          </p>
          <h3>{routine.name}</h3>
        </div>
        <TargetMuscles exercises={routine.exercises.map(exerciseForEntry)} />
        <button
          type="button"
          className="icon-button"
          aria-label={`Редактировать программу ${routine.name}`}
          onClick={onEdit}
        >
          <Pencil size={17} aria-hidden="true" />
        </button>
      </header>
      <p className="routine-summary">
        {quantity(routine.exercises.length, "упражнение", "упражнения", "упражнений")}
        {" · "}
        {quantity(program.workingSets, "рабочий подход", "рабочих подхода", "рабочих подходов")}
      </p>
      {periodization ? <LaidRoutineLine routine={routine} workouts={workouts} today={today} /> : null}
      {deload ? <p className="routine-deload">Разгрузочная неделя · половина подходов, 70% веса</p> : null}
      {routine.exercises.length ? (
        <ul className="routine-exercise-names" role="list" aria-label="Упражнения программы">
          {(expanded ? routine.exercises : routine.exercises.slice(0, 4)).map((entry, index) => (
            <li key={`${entry.exerciseId}:${index}`}>
              <span className="routine-number" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span>{entryName(entry)}</span>
              {entry.exerciseId !== laidLift && exerciseForEntry(entry)?.recording.type !== "duration" ? (
                <b>{PlanLine.sets(entry)}</b>
              ) : null}
            </li>
          ))}
          {remaining > 0 && (
            <li className="routine-extra">
              <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? "Свернуть" : `Ещё ${quantity(remaining, "упражнение", "упражнения", "упражнений")}`}
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            </li>
          )}
        </ul>
      ) : null}
      <small className="routine-weight-notes">
        {routine.progression === "double"
          ? `${routine.repMin}–${routine.repMax} повт. · шаг ${fmt(routine.incrementKg)} кг · `
          : null}
        {weightSourceSummary(program.weightSources(workouts, timeZone, today))}
      </small>
      <footer className="routine-card-actions">
        <m.button
          type="button"
          className="button secondary routine-start"
          whileTap={reduceMotion ? undefined : { scale: 0.98 }}
          onClick={onStart}
        >
          <Play size={16} fill="currentColor" aria-hidden="true" />
          Начать
        </m.button>
        {onPreview ? (
          <button
            type="button"
            className="icon-button"
            aria-label={`Превью программы ${routine.name}`}
            title="Превью мышц и объёма"
            onClick={onPreview}
          >
            <Eye size={16} aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          className="icon-button"
          aria-label={`Копировать программу ${routine.name}`}
          onClick={onCopy}
        >
          <Copy size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-button routine-delete"
          aria-label={`Удалить программу ${routine.name}`}
          onClick={onDelete}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </footer>
    </m.article>
  );
}
