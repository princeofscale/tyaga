import { ArrowDownRight, ArrowUpRight, CalendarClock, Check, Circle, Minus, Play, SlidersHorizontal } from "lucide-react";
import { LaidDupPlan } from "../domain/LaidDupPlan";
import { TrainingCalendar, type ScheduledTraining } from "../domain/TrainingCalendar";
import { dateLabel } from "../lib/calendar";
import { quantity } from "../lib/quantity";
import { type WeekDay, type WeekDayDescription } from "../features/programs/weekDayModel";
import type { Routine, Workout } from "../lib/types";

export function WeekDayMarks({ summary, past }: { summary: WeekDayDescription; past: boolean }) {
  const { planned, logged, moved, skipped, description } = summary;
  // Leave room for all status symbols on the 44px date target. When a day
  // is busy, the precise counts are still in its accessible name and list.
  const count = (n: number) => summary.kinds === 1 && n > 1 ? n : null;
  return (
    <span className="calendar-day-marks" data-kinds={summary.kinds} aria-hidden="true">
      {planned > 0 ? <span className={past ? "mark-unrecorded" : "mark-planned"}><Circle size={7} fill={past ? "none" : "currentColor"} />{count(planned)}</span> : null}
      {logged > 0 ? <span><Check size={11} />{count(logged)}</span> : null}
      {moved > 0 ? <span><ArrowUpRight size={11} />{count(moved)}</span> : null}
      {skipped > 0 ? <span><Minus size={11} />{count(skipped)}</span> : null}
      {!description ? <span className="mark-empty"><span>·</span></span> : null}
    </span>
  );
}

type Props = {
  entry: WeekDay;
  id: string;
  today: string;
  workouts: readonly Workout[];
  laidCycles: ReadonlyMap<string, Routine[]>;
  onAdjust: (routine: Routine, originalDate: string) => void;
  onPreviewDay?: (slot: ScheduledTraining) => void;
  onStart: (routine: Routine, slot: ScheduledTraining) => void;
  onOpenWorkout?: (workout: Workout) => void;
  onJump: (date: string) => void;
};

export default function ProgramWeekDay({
  entry, id, today, workouts, laidCycles, onAdjust, onPreviewDay, onStart, onOpenWorkout, onJump,
}: Props) {
  const { day, date, slots, adjustments, recorded } = entry;
  const isToday = today === date;
  const inPast = date < today;
  const isRest = !slots.length && !adjustments.length && !recorded.length;
  const year = date.slice(0, 4) === today.slice(0, 4) ? "" : ` ${date.slice(0, 4)}`;

  return (
    <li className={`program-day${isToday ? " today" : ""}${isRest ? " is-rest" : ""}`}
      id={id} data-date={date} tabIndex={-1} aria-labelledby={`${id}-label`}>
      <time className="program-day-label" id={`${id}-label`} dateTime={date} aria-current={isToday ? "date" : undefined}
        aria-label={`${isToday ? "Сегодня" : day}, ${dateLabel(date, true)}${year}`}>
        <span>{day}</span>
        <b>{Number(date.slice(-2))}</b>
      </time>
      <div className="program-day-sessions">
        {slots.map(({ slot, done }) => {
          const { routine, originalDate } = slot;
          const moved = date !== originalDate;
          const startsToday = isToday && !done;
          const periodization = LaidDupPlan.periodizationOf(routine);
          const laidCycle = periodization ? laidCycles.get(periodization.cycleId) : undefined;
          const laid = laidCycle?.length ? LaidDupPlan.planFor(routine, originalDate, { workouts, cycle: laidCycle, today }) : null;
          const deload = !!laid?.isDeload;
          const version = laid?.version ?? periodization?.version;
          const deloadLabel = version === "v2" ? "Разгрузка · 75 % ТМ"
            : version === "v3" ? "Разгрузка · 80–82,5 % ТМ" : "Разгрузка · 55–65 %";
          const source = moved ? `С ${dateLabel(originalDate)}` : "";
          const plan = deload ? deloadLabel
            : laid ? (moved ? LaidDupPlan.compactLine(laid)
              : `Нед. ${Math.max(1, laid.position.raw + 1)} · В${laid.position.wave} · ${LaidDupPlan.compactLine(laid)}`)
            : moved ? "" : quantity(routine.exercises.length, "упражнение", "упражнения", "упражнений");
          const detail = done
            ? [done.date === date ? "Записано" : `Записано ${dateLabel(done.date)}`, source].filter(Boolean).join(" · ")
            : [startsToday ? "Начать" : inPast ? "Не записано" : "", source, plan].filter(Boolean).join(" · ");
          return (
            <div className={`calendar-slot${done ? "" : " adjustable"}`} key={`${routine.id}:${originalDate}`}>
              <button
                type="button"
                className={`day-session${done ? " completed" : ""}${startsToday ? " is-start" : ""}${deload ? " is-deload" : ""}${inPast && !done ? " is-unrecorded" : ""}`}
                disabled={!!done && !onOpenWorkout}
                aria-haspopup={!startsToday ? "dialog" : undefined}
                onClick={() => {
                  if (done) onOpenWorkout?.(done);
                  else if (isToday) onStart(routine, slot);
                  else if (laid && onPreviewDay) onPreviewDay(slot);
                  else onAdjust(routine, originalDate);
                }}
              >
                <b>{startsToday ? <Play size={11} fill="currentColor" aria-hidden="true" /> : null}{routine.name}</b>
                <small>
                  {done ? <Check size={13} aria-hidden="true" /> : null}
                  <span>{detail}</span>
                </small>
              </button>
              {!done ? (
                <button
                  type="button" className="calendar-adjust"
                  aria-label={`Правки плана: ${routine.name}, ${dateLabel(originalDate, true)}`}
                  aria-haspopup="dialog" onClick={() => onAdjust(routine, originalDate)}
                >
                  <SlidersHorizontal size={15} aria-hidden="true" />
                  <span>Правки</span>
                </button>
              ) : null}
            </div>
          );
        })}
        {adjustments.map(({ routine, override }) => {
          const destination = override.to;
          const done = TrainingCalendar.completed({ routine, date: destination ?? date, originalDate: date }, workouts);
          return (
            <div className={`calendar-slot${destination ? " adjustable" : ""}`} key={`${routine.id}:adjustment`}>
              <button type="button"
                className={`day-session calendar-adjusted${done ? " completed" : ""}${destination ? " is-moved" : " is-skipped"}`}
                disabled={!!done && !onOpenWorkout} aria-haspopup="dialog"
                onClick={() => done ? onOpenWorkout?.(done) : onAdjust(routine, date)}>
                <b>{routine.name}</b>
                <small>
                  {done ? <Check size={13} aria-hidden="true" /> : destination ? <CalendarClock size={13} aria-hidden="true" /> : <Minus size={13} aria-hidden="true" />}
                  <span>{destination ? `Перенесено на ${dateLabel(destination)}` : "Пропущено"}</span>
                </small>
              </button>
              {destination ? (
                <button type="button" className="calendar-adjust calendar-follow-move"
                  aria-label={`К новой дате: ${routine.name}, ${dateLabel(destination, true)}`}
                  onClick={() => onJump(destination)}>
                  <ArrowDownRight size={16} aria-hidden="true" />
                  <span>К дате</span>
                </button>
              ) : null}
            </div>
          );
        })}
        {isRest ? <span className="rest-day">{inPast ? "Нет записей" : "Свободный день"}</span> : null}
        {recorded.map((workout) => {
          const caption = !workout.routineId ? "Вне плана"
            : workout.programDate && workout.programDate !== workout.date ? `По плану на ${dateLabel(workout.programDate, true)}` : "Запись программы";
          const contents = <><b>{workout.name}</b><small><Check size={13} aria-hidden="true" /><span>{caption}</span></small></>;
          return onOpenWorkout
            ? <button className="day-session completed day-recorded" key={workout.id} type="button"
                aria-haspopup="dialog" onClick={() => onOpenWorkout(workout)}>{contents}</button>
            : <div className="day-session completed day-recorded" key={workout.id}>{contents}</div>;
        })}
      </div>
    </li>
  );
}
