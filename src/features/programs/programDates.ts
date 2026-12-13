import { dateLabel } from "../../lib/calendar";

const dateWithYear = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});

/** Keep the year visible when an occurrence was moved across New Year. */
export function programDateLabel(date: string, today: string): string {
  return date.slice(0, 4) === today.slice(0, 4)
    ? dateLabel(date, true)
    : dateWithYear.format(new Date(date + "T12:00:00Z"));
}
