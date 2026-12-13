import { useId, useMemo, useState } from "react";
import { ArrowDown, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { quantity } from "../../lib/quantity";
import { profileRhythm, profileWeekLabel, profileShortDate, type ProfileWeek } from "./profileRhythm";

const fullDate = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeZone: "UTC" });
const asDate = (date: string) => new Date(date + "T12:00:00Z");
const countLabel = (n: number) => quantity(n, "тренировка", "тренировки", "тренировок");

export function ProfileRhythm({ today, sessionDates, onShowWeek }: {
  today: string;
  sessionDates: readonly string[];
  onShowWeek: (week: ProfileWeek) => void;
}) {
  const titleId = useId();
  const weeks = useMemo(() => profileRhythm(today, sessionDates), [today, sessionDates]);
  const [offset, setOffset] = useState(0);
  const index = weeks.length - 1 - offset;
  const week = weeks[index];
  const active = weeks.filter((item) => item.count > 0).length;
  return (
    <section className="ath-panel ath-rhythm" aria-labelledby={titleId}>
      <div className="ath-rhythm-heading">
        <div>
          <div className="ath-kicker">Последние 12 недель</div>
          <h2 id={titleId}>Ритм тренировок</h2>
        </div>
        <span className="ath-stamp"><CalendarDays size={16} aria-hidden="true" /> Активных недель: {active} из 12</span>
      </div>
      {active ? (
        <div className="ath-rhythm-body">
          <div>
            <div className="ath-rhythm-chart" aria-hidden="true">
              <div className="ath-rhythm-axis">
                {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((day) => <span key={day}>{day}</span>)}
              </div>
              <div className="ath-rhythm-weeks">
                {weeks.map(({ from, days }, i) => (
                  <div key={from} className={i === index ? "is-selected" : undefined}>
                    {days.map(({ date, count, future }) => (
                      <span
                        key={date}
                        title={`${fullDate.format(asDate(date))}: ${future ? "будущий день" : countLabel(count)}`}
                        className={future ? "is-future" : count > 1 ? "is-many" : count ? "is-active" : undefined}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
            <p className="ath-rhythm-legend"><span aria-hidden="true" /> День с тренировкой</p>
          </div>
          <div className="ath-rhythm-week">
            <div className="ath-rhythm-picker">
              <button type="button" aria-label="Предыдущая неделя" disabled={index === 0} onClick={() => setOffset(offset + 1)}><ChevronLeft size={17} aria-hidden="true" /></button>
              <p aria-live="polite">
                <strong>{profileWeekLabel(week)}</strong>
                <span>{countLabel(week.count)}{offset === 0 ? " · эта неделя" : ""}</span>
              </p>
              <button type="button" aria-label="Следующая неделя" disabled={offset === 0} onClick={() => setOffset(offset - 1)}><ChevronRight size={17} aria-hidden="true" /></button>
            </div>
            <p className="ath-rhythm-days">
              {week.count > 0 ? week.days.filter((day) => day.count).map((day) => profileShortDate.format(asDate(day.date))).join(" · ") : "На этой неделе нет записей"}
            </p>
            {week.count > 0 && (
              <button className="button secondary ath-rhythm-show" type="button" onClick={() => onShowWeek(week)}>
                Показать в ленте <ArrowDown size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      ) : <p className="ath-rhythm-empty">Здесь отмечаются дни с выполненными рабочими подходами. Пока за этот период записей нет.</p>}
    </section>
  );
}
