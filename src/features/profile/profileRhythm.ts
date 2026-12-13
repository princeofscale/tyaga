import { addCalendarDays, calendarWeek, isCalendarDate } from "../../lib/calendar";

export type ProfileWeek = { from: string; through: string };
export const profileShortDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
export function profileWeekLabel({ from, through }: ProfileWeek) {
  return profileShortDate.formatRange(new Date(from + "T12:00:00Z"), new Date(through + "T12:00:00Z"));
}

export function profileRhythm(today: string, sessionDates: readonly string[]) {
  const first = addCalendarDays(calendarWeek(today).from, -77);
  const sessions = new Map<string, number>();
  for (const date of sessionDates) {
    if (date < first || date > today || !isCalendarDate(date)) continue;
    sessions.set(date, (sessions.get(date) ?? 0) + 1);
  }
  return Array.from({ length: 12 }, (_, week) => {
    const days = Array.from({ length: 7 }, (_, weekday) => {
      const date = addCalendarDays(first, week * 7 + weekday);
      return { date, count: sessions.get(date) ?? 0, future: date > today };
    });
    return {
      from: days[0].date,
      through: days[6].date,
      days,
      count: days.reduce((sum, day) => sum + day.count, 0),
    };
  });
}
