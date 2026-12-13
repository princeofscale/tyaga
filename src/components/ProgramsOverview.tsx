import { ArrowDown, CalendarDays, Dumbbell, Layers3 } from "lucide-react";
import { type ScheduledTraining } from "../domain/TrainingCalendar";
import { programDateLabel } from "../features/programs/programDates";
import { quantity } from "../lib/quantity";

type Props = {
  slot?: ScheduledTraining;
  today: string;
  todayCount: number;
  hasSaved: boolean;
  onCalendar: () => void;
  onLibrary: () => void;
  onTemplates: () => void;
  onSlot: (slot: ScheduledTraining) => void;
};

export default function ProgramsOverview({ slot, today, todayCount, hasSaved, onCalendar, onLibrary, onTemplates, onSlot }: Props) {
  return (
    <header className="programs-overview">
      <section className="programs-next" aria-labelledby="programs-next-title">
        <div className="programs-next-copy">
          <h2 className="programs-next-label" id="programs-next-title">
            {slot?.date === today ? "По плану сегодня" : slot ? "Ближайшая по плану" : "Расписание"}
          </h2>
          <p className="programs-next-name">{slot?.routine.name ?? (hasSaved ? "Нет запланированных тренировок" : "Пока нет программы")}</p>
          {slot ? (
            <p className="programs-next-meta">
              <time dateTime={slot.date}>{programDateLabel(slot.date, today)}</time>
              {slot.date !== slot.originalDate ? <> · перенос с <time dateTime={slot.originalDate}>{programDateLabel(slot.originalDate, today)}</time></> : null}
              {todayCount > 1 ? ` · ещё ${quantity(todayCount - 1, "тренировка", "тренировки", "тренировок")} сегодня` : null}
            </p>
          ) : (
            <p className="programs-next-meta">{hasSaved ? "Назначь дни недели в сохранённой программе." : "Выбери шаблон или создай свой план."}</p>
          )}
        </div>
        <button type="button" className="programs-next-jump" onClick={slot ? () => onSlot(slot) : hasSaved ? onLibrary : onTemplates}>
          {slot ? <CalendarDays size={16} aria-hidden="true" /> : <ArrowDown size={16} aria-hidden="true" />}
          {slot ? "В календаре" : hasSaved ? "К планам" : "Выбрать шаблон"}
        </button>
      </section>
      <div className="program-section-index" role="group" aria-label="Разделы программ">
        <button type="button" onClick={onCalendar}>
          <CalendarDays size={16} aria-hidden="true" />
          Неделя
        </button>
        <button type="button" onClick={onLibrary}>
          <Dumbbell size={16} aria-hidden="true" />
          Мои планы
        </button>
        <button type="button" onClick={onTemplates}>
          <Layers3 size={16} aria-hidden="true" />
          Шаблоны
        </button>
      </div>
    </header>
  );
}
