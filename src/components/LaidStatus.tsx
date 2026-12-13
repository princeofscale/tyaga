import { LaidDupPlan } from "../domain/LaidDupPlan";
import { addCalendarDays, dateLabel } from "../lib/calendar";
import type { Routine, Workout } from "../lib/types";

type StatusState = ReturnType<typeof LaidDupPlan.dayStatus>;

const statusText = (s: StatusState) =>
  s.state === "done"
    ? `Сделана ${dateLabel(s.date!)}`
    : s.state === "missed"
      ? "Пропущена"
      : s.state === "ended"
        ? "Цикл закончен"
        : "Впереди";

/** Отметка дня: цвет и текст вместе, чтобы не полагаться на один цвет. */
export function LaidStatus({ status, isToday }: { status: StatusState; isToday?: boolean }) {
  return <span className={`laid-status ${status.state}${isToday ? " is-today" : ""}`}>{isToday ? "Сегодня" : statusText(status)}</span>;
}

/** Дополняет статус только тем, что известно о плановой дате или разовой правке. */
export function LaidDayCalendarNote({ routine, status, week, today }: {
  routine: Routine;
  status: StatusState;
  week: number;
  today: string;
}) {
  const p = LaidDupPlan.periodizationOf(routine);
  if (!p || today < p.startMonday || LaidDupPlan.usesRollingWeek(p) || status.state === "done" || status.state === "ended")
    return null;

  // Как в dayStatus: когда у одного дня несколько слотов, пропуск определяется по последнему.
  const planned = routine.days.length ? addCalendarDays(p.startMonday, week * 7 + Math.max(...routine.days)) : null;
  const change = routine.occurrenceOverrides?.find((entry) => entry.from === planned);
  let note: string | null = null;
  if (change?.to === null) {
    note = "Пропуск отмечен в календаре.";
  } else if (change?.to) {
    note = status.state === "missed"
      ? `После переноса на ${dateLabel(change.to)} записи нет.`
      : `Перенесена на ${dateLabel(change.to)}.`;
  } else if (status.state === "missed") {
    note = planned ? `В плане на ${dateLabel(planned)}, записи нет.` : "Записи о тренировке нет.";
  }
  return note ? <p className="laid-day-calendar-note">{note}</p> : null;
}

/** Строка программы Лейда на её карточке в «Сохранённых программах»: неделя, план дня, отметка. */
export function LaidRoutineLine({
  routine,
  workouts,
  today,
  dueToday,
}: {
  routine: Routine;
  workouts: Workout[];
  today: string;
  dueToday?: boolean;
}) {
  const plan = LaidDupPlan.planFor(routine, today, { workouts });
  if (!plan) return null;
  const p = routine.periodization!;
  const totalWeeks = LaidDupPlan.totalWeeks(p);
  const statusWeek = Math.max(0, Math.min(totalWeeks - 1, plan.position.raw));
  const status = LaidDupPlan.dayStatus(routine, workouts, statusWeek, today);
  return (
    <div className="laid-routine-line">
      <p>
        {plan.position.beforeStart
          ? `Старт ${dateLabel(p.startMonday)}`
          : LaidDupPlan.weekLabel(plan.position, { isDeload: plan.isDeload, totalWeeks, version: p.version })}
        {" · "}
        <LaidStatus status={status} isToday={dueToday && status.state === "ahead" && !plan.position.finished} />
      </p>
      <p className="laid-plan-line">{LaidDupPlan.line(plan)}</p>
    </div>
  );
}
