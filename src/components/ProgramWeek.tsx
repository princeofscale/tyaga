import { useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import { LaidDupPlan } from "../domain/LaidDupPlan";
import { TrainingCalendar, type ScheduledTraining } from "../domain/TrainingCalendar";
import { DAY_NAMES } from "../domain/TrainingProgram";
import { addCalendarDays, calendarWeek, dateLabel, isCalendarDate } from "../lib/calendar";
import type { Routine, Workout } from "../lib/types";
import Modal from "./Modal";
import { describeDay, type WeekDay } from "../features/programs/weekDayModel";
import ProgramWeekDay, { WeekDayMarks } from "./ProgramWeekDay";
import "../styles/programs.css";

// Native inputs and the date-only model share a four-digit year. Keep navigation
// to complete Monday–Sunday rows, including close to the ISO date boundaries.
const FIRST_WEEK = "0001-01-01";
const LAST_WEEK = "9999-12-20";
const LAST_DAY = "9999-12-26";

export type ProgramWeekNavigation = { goToDate: (date: string) => void };
type Selection = { anchor: string | null; direction: number; focusDate?: string };

interface ProgramWeekProps {
  routines: readonly Routine[];
  workouts: readonly Workout[];
  today: string;
  notice: string;
  onUndo?: () => void;
  undoing: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  navigationRef?: Ref<ProgramWeekNavigation>;
  onAdjust: (routine: Routine, originalDate: string) => void;
  onPreviewDay?: (slot: ScheduledTraining) => void;
  onStart: (routine: Routine, slot: ScheduledTraining) => void;
  onOpenWorkout?: (workout: Workout) => void;
}

export default function ProgramWeek({
  routines, workouts, today, notice, onUndo, undoing, headingRef, navigationRef, onAdjust, onPreviewDay, onStart, onOpenWorkout,
}: ProgramWeekProps) {
  const headingId = useId();
  const weekId = useId();
  const inputId = useId();
  const hintId = useId();
  const weekFrame = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const [selection, setSelection] = useState<Selection>({ anchor: null, direction: 0 });
  const [datePicker, setDatePicker] = useState<string | null>(null);
  const [invalidDate, setInvalidDate] = useState(false);
  const currentWeek = calendarWeek(today).from;
  const anchor = selection.anchor ?? currentWeek;
  const end = addCalendarDays(anchor, 6);
  const sameMonth = anchor.slice(0, 7) === end.slice(0, 7);
  const crossYear = anchor.slice(0, 4) !== end.slice(0, 4);
  const pastWeek = end < today;
  const current = anchor === currentWeek;
  const press = reduceMotion ? undefined : { scale: 0.97, transition: { duration: 0.1 } };

  function shift(by: -1 | 1) {
    setSelection((week) => {
      const currentAnchor = week.anchor ?? currentWeek;
      if ((by < 0 && currentAnchor <= FIRST_WEEK) || (by > 0 && currentAnchor >= LAST_WEEK)) return week;
      return { anchor: addCalendarDays(currentAnchor, by * 7), direction: by };
    });
  }

  function showToday() {
    setSelection((week) => {
      const currentAnchor = week.anchor ?? currentWeek;
      if (week.anchor === null) return week;
      return { anchor: null, direction: currentAnchor === currentWeek ? 0 : currentAnchor < currentWeek ? 1 : -1 };
    });
  }

  const goToDate = useCallback((date: string) => {
    if (!isCalendarDate(date) || date < FIRST_WEEK || date > LAST_DAY) return;
    const targetWeek = calendarWeek(date).from;
    setSelection((week) => {
      const previousWeek = week.anchor ?? currentWeek;
      return { anchor: targetWeek, direction: previousWeek === targetWeek ? 0 : previousWeek < targetWeek ? 1 : -1, focusDate: date };
    });
  }, [currentWeek]);

  useImperativeHandle(navigationRef, () => ({ goToDate }), [goToDate]);

  useEffect(() => {
    if (!selection.focusDate) return;
    const target = weekFrame.current?.querySelector<HTMLElement>(`[data-date="${selection.focusDate}"]`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selection]);

  const laidCycles = useMemo(() => {
    const cycles = new Map<string, Routine[]>();
    for (const routine of routines) {
      const id = LaidDupPlan.periodizationOf(routine)?.cycleId;
      if (!id) continue;
      const cycle = cycles.get(id);
      if (cycle) cycle.push(routine);
      else cycles.set(id, [routine]);
    }
    return cycles;
  }, [routines]);
  const upcomingStart = useMemo(() => (
    LaidDupPlan.cycles([...routines]).map((cycle) => cycle[0].periodization!.startMonday)
      .filter((start) => start > end && start > today).sort()[0]
  ), [routines, end, today]);

  const weekDays = useMemo((): WeekDay[] => {
    const byDate = new Map<string, Workout[]>();
    for (const workout of workouts) {
      if (workout.date < anchor || workout.date > end) continue;
      const day = byDate.get(workout.date);
      if (day) day.push(workout);
      else byDate.set(workout.date, [workout]);
    }
    return DAY_NAMES.map((day, index) => {
      const date = addCalendarDays(anchor, index);
      const slots = TrainingCalendar.onDate(routines, date)
        .map((slot) => ({ slot, done: TrainingCalendar.completed(slot, workouts) }))
        .sort((a, b) => Number(!!a.done) - Number(!!b.done));
      const adjustments = routines.flatMap((routine) => {
        if (!TrainingCalendar.activeOn(routine, date)) return [];
        const override = routine.occurrenceOverrides?.find((item) => item.from === date);
        return override ? [{ routine, override }] : [];
      });
      const recorded = (byDate.get(date) ?? []).filter((workout) => !slots.some(({ done }) => done?.id === workout.id));
      return { day, date, slots, adjustments, recorded };
    });
  }, [anchor, end, routines, workouts]);

  const scheduled = weekDays.reduce((count, { slots }) => count + slots.length, 0);
  const logged = weekDays.reduce((count, { slots }) => count + slots.filter(({ done }) => !!done).length, 0);
  const skipped = weekDays.reduce((count, { adjustments }) => count + adjustments.filter(({ override }) => override.to === null).length, 0);
  const dayId = (date: string) => `${weekId}-${date}`;

  return (
    <section className="program-planner" aria-labelledby={headingId}>
      <header className="program-week-head">
        <div>
          <h2 id={headingId} className="program-section-anchor" ref={headingRef} tabIndex={-1}>План на неделю</h2>
          <p className="program-week-range" aria-live="polite" aria-atomic="true">
            <time dateTime={anchor}>{sameMonth ? Number(anchor.slice(-2)) : dateLabel(anchor, true)}{crossYear ? ` ${anchor.slice(0, 4)}` : null}</time>
            {sameMonth ? "–" : " — "}
            <time dateTime={end}>{dateLabel(end, true)}{crossYear || end.slice(0, 4) !== today.slice(0, 4) ? ` ${end.slice(0, 4)}` : null}</time>
          </p>
        </div>
        <div className="program-week-controls" role="group" aria-label="Неделя плана">
          <m.button type="button" aria-controls={weekId} aria-label="Предыдущая неделя плана" disabled={anchor <= FIRST_WEEK}
            whileTap={press} onClick={() => shift(-1)}>
            <ChevronLeft size={18} aria-hidden="true" />
          </m.button>
          <m.button type="button" aria-controls={weekId} aria-current={current ? "true" : undefined} whileTap={press} onClick={showToday}>
            Сегодня
          </m.button>
          <m.button type="button" aria-controls={weekId} aria-label="Следующая неделя плана" disabled={anchor >= LAST_WEEK}
            whileTap={press} onClick={() => shift(1)}>
            <ChevronRight size={18} aria-hidden="true" />
          </m.button>
          <m.button type="button" className="calendar-date-picker" aria-haspopup="dialog" whileTap={press}
            onClick={() => {
              setInvalidDate(false);
              setDatePicker(selection.focusDate ?? (current ? today : anchor));
            }}>
            <CalendarDays size={15} aria-hidden="true" />
            К дате
          </m.button>
        </div>
      </header>
      <div className="program-week-summary" role="group" aria-label="Итог недели">
        <p>{scheduled ? `Записано по плану: ${logged} из ${scheduled}` : pastWeek ? "Тренировок в плане не было" : "В плане на неделю нет тренировок"}</p>
        {skipped ? <p>Пропущено: {skipped}</p> : null}
      </div>
      <div className="calendar-feedback">
        <p className="calendar-notice" role="status">{notice}</p>
        {onUndo ? (
          <button type="button" className="calendar-undo" disabled={undoing} onClick={onUndo}>
            <RotateCcw size={15} aria-hidden="true" />
            {undoing ? "Отменяем…" : "Отменить"}
          </button>
        ) : null}
      </div>
      <div className="calendar-day-rail" role="group" aria-label="Дни выбранной недели">
        {weekDays.map((day) => {
          const past = day.date < today;
          const summary = describeDay(day, past);
          const year = day.date.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.date.slice(0, 4)}`;
          return (
            <button type="button" key={day.date} aria-current={day.date === today ? "date" : undefined}
              aria-label={`${day.day}, ${dateLabel(day.date, true)}${year}: ${summary.description || (past ? "нет записей" : "свободный день")}`}
              aria-controls={dayId(day.date)} onClick={() => goToDate(day.date)}>
              <span>{day.day} <b>{Number(day.date.slice(-2))}</b></span>
              <WeekDayMarks summary={summary} past={past} />
            </button>
          );
        })}
      </div>
      <div className="program-week-frame" id={weekId} ref={weekFrame}>
        <m.ol
          className="program-week"
          key={anchor}
          role="list"
          initial={reduceMotion || !selection.direction ? false : { x: selection.direction * 14, opacity: 0.4 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ duration: reduceMotion ? 0 : 0.19, ease: [0.22, 0.7, 0.3, 1] }}
        >
          {weekDays.map((entry) => (
            <ProgramWeekDay entry={entry} key={entry.date} id={dayId(entry.date)} today={today} workouts={workouts} laidCycles={laidCycles}
              onAdjust={onAdjust} onPreviewDay={onPreviewDay} onStart={onStart} onOpenWorkout={onOpenWorkout} onJump={goToDate} />
          ))}
        </m.ol>
      </div>
      {upcomingStart ? (
        <div className="program-week-upcoming" role="note">
          <span>
            Дэвид Лейд · DUP начнётся <b>{dateLabel(upcomingStart)}</b>
          </span>
          <button type="button" className="program-week-jump" onClick={() => goToDate(upcomingStart)}>
            К неделе старта
          </button>
        </div>
      ) : null}
      {datePicker !== null ? (
        <Modal title="Перейти к дате" onClose={() => setDatePicker(null)}>
          <form className="calendar-date-form" onSubmit={(event) => {
            event.preventDefault();
            if (!isCalendarDate(datePicker) || datePicker < FIRST_WEEK || datePicker > LAST_DAY) {
              setInvalidDate(true);
              return;
            }
            goToDate(datePicker);
            setDatePicker(null);
          }}>
            <label htmlFor={inputId}>Дата в календаре</label>
            <input id={inputId} type="date" min={FIRST_WEEK} max={LAST_DAY} required data-autofocus value={datePicker}
              onChange={(event) => { setDatePicker(event.currentTarget.value); setInvalidDate(false); }}
              aria-invalid={invalidDate || undefined} aria-describedby={hintId} />
            <p className="calendar-date-readable" aria-live="polite">
              {isCalendarDate(datePicker) ? `Выбрано: ${dateLabel(datePicker, true)} ${datePicker.slice(0, 4)}` : null}
            </p>
            <p id={hintId} className="tiny">{invalidDate ? "Введи корректную дату." : "Введи день, месяц и год или выбери дату в календаре."}</p>
            <button type="submit" className="button primary">Показать день</button>
          </form>
        </Modal>
      ) : null}
    </section>
  );
}
