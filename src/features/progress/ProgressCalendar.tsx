import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DateText } from "../../domain/DateText";
import { progressCalendar, type CalendarPeriod } from "../../domain/ProgressCalendar";
import { DAY_NAMES } from "../../domain/TrainingProgram";
import type { WeakLinkSource } from "../../domain/WeakLinkAnalyzer";
import type { DateWindow } from "../../lib/calendar";
import { quantity, workingSets } from "../../lib/quantity";
import type { Workout } from "../../lib/types";

function range({ from, through }: DateWindow) {
  if (from === through) return DateText.day(from);
  const start = DateText.monthKey(from) === DateText.monthKey(through)
    ? Number(from.slice(-2)) : DateText.dayInYear(from, through.slice(0, 4));
  return `${start}–${DateText.day(through)}`;
}
const sessions = (n: number) => quantity(n, "тренировка", "тренировки", "тренировок");
const metrics = [["activeDays", "Дни с тренировкой"], ["workouts", "Тренировки"], ["sets", "Рабочие подходы"]] as const;

function Comparison({ data }: { data: ReturnType<typeof progressCalendar> }) {
  const { before, after } = data.comparison;
  return <div className="pc-compare">
    <p>{data.partial ? `С начала каждого периода: ${quantity(after.days, "день", "дня", "дней")}` : "Полные периоды"}</p>
    <p>{range(before)} → {range(after)}</p>
    {before.workouts ? <dl>{metrics.map(([key, title]) => {
      const delta = after[key] - before[key];
      return <div key={key}>
        <dt>{title}</dt>
        <dd>{before[key]} → <b>{after[key]}</b> ({delta > 0 ? "+" : ""}{delta})</dd>
      </div>;
    })}</dl> : <p>За прошлые даты нет рабочих подходов для сравнения.</p>}
  </div>;
}

export function ProgressCalendar({ workouts, today, timeZone, onOpen }: {
  workouts: Workout[]; today: string; timeZone: string; onOpen: (source: WeakLinkSource) => void;
}) {
  const [period, setPeriod] = useState<CalendarPeriod>("week");
  const [anchor, setAnchor] = useState<string>();
  const [choice, setChoice] = useState<string>();
  const days = useRef<HTMLDivElement>(null);
  const data = useMemo(() => progressCalendar(workouts, { today, timeZone, period, anchor }),
    [workouts, today, timeZone, period, anchor]);
  const { calendar, current, best, next, firstWeekday } = data;
  const selected = calendar.find(day => day.date === choice && day.date <= today) ?? calendar[current.days - 1];
  const week = period === "week";
  const navigate = (date?: string) => {
    setAnchor(date);
    setChoice(undefined);
  };
  const select = (date: string) => {
    setChoice(date);
    days.current?.querySelector<HTMLButtonElement>(`button[data-date="${date}"]`)?.focus();
  };
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -index, End: current.days - 1 - index };
    if (event.altKey || event.ctrlKey || event.metaKey || offsets[event.key] === undefined) return;
    event.preventDefault();
    const target = index + offsets[event.key];
    if (target >= 0 && target < current.days) select(calendar[target].date);
  };

  return <section className="progress-calendar" aria-label="Активность по датам">
    <div className="pc-modes" role="group" aria-label="Масштаб календаря">
      {(["week", "month"] as const).map(mode => <button key={mode} type="button" aria-pressed={mode === period}
        onClick={() => { setPeriod(mode); setAnchor(selected.date); setChoice(selected.date); }}>
        {mode === "week" ? "Неделя" : "Месяц"}
      </button>)}
    </div>
    <div className="pc-nav">
      <button type="button" aria-label={week ? "Предыдущая неделя" : "Предыдущий месяц"} onClick={() => navigate(data.back)}>
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <button type="button" onClick={() => navigate()}>Сегодня</button>
      <button type="button" aria-label={week ? "Следующая неделя" : "Следующий месяц"} disabled={!next} onClick={() => next && navigate(next)}>
        <ChevronRight size={20} aria-hidden="true" />
      </button>
    </div>
    <div className="pc-summary" aria-live="polite" aria-atomic="true">
      <strong>{week ? range(data.window) : DateText.month(current.from)}</strong>
      <p>{data.partial && `По ${DateText.day(current.through)} · `}{sessions(current.workouts)} · {workingSets(current.sets)}</p>
      <p>Регулярность: дней с тренировкой {current.activeDays} из {current.days}
        {!week && ` · недель ${data.activeWeeks} из ${data.elapsedWeeks}`}</p>
    </div>
    <Comparison data={data} />
    {best && <button className="pc-best" type="button" onClick={() => select(best.date)}>
      <strong>Лучший день · {DateText.day(best.date)}</strong>
      <span>Максимум рабочих подходов: {best.sets}. При равенстве — более поздний день.</span>
    </button>}
    <div className="pc-days" ref={days} role="toolbar" aria-label="Дни периода. Стрелки влево и вправо — день, вверх и вниз — неделя">
      {calendar.map((day, index) => {
        const weekday = (firstWeekday + index) % 7;
        const chosen = day === selected;
        const future = day.date > today;
        const info = future ? "день ещё не наступил" : day.sets ? `${sessions(day.sessions.length)}, ${workingSets(day.sets)}` : "нет рабочих подходов";
        return <button type="button" key={day.date} data-date={day.date} data-weekday={weekday} data-active={!!day.sets}
          aria-label={`${DAY_NAMES[weekday]}, ${DateText.day(day.date)}: ${info}`} aria-pressed={chosen}
          aria-current={day.date === today ? "date" : undefined} disabled={future} tabIndex={chosen ? 0 : -1}
          onClick={() => setChoice(day.date)} onKeyDown={event => move(event, index)}>
          <span>{DAY_NAMES[weekday]}</span><b>{Number(day.date.slice(-2))}</b>
        </button>;
      })}
    </div>
    <p className="pc-legend">● День с тренировкой</p>
    <div className="pc-sources">
      <p role="status">{DateText.day(selected.date)} · {selected.sets ? workingSets(selected.sets) : "Нет рабочих подходов"}</p>
      {selected.sessions.map(({ source, sets }, index) => {
        const title = `${selected.sessions.length > 1 ? `${index + 1}. ` : ""}${source.workout.name}`;
        return <button key={source.workout.id} type="button" onClick={() => onOpen(source)}
          aria-label={`Открыть тренировку: ${title}, ${workingSets(sets)}`}>
          <span><b>{title}</b><small>{workingSets(sets)}</small></span><ChevronRight size={18} aria-hidden="true" />
        </button>;
      })}
    </div>
  </section>;
}
