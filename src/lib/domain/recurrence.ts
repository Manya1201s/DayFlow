import { addDays, atMinutes, diffDays, weekday, zoned } from "./time.ts";

export type Recurrence = "daily" | "weekdays" | "weekly" | "monthly";

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The month occurrence `n` months after `anchor`, clamped to the month's length. */
export function addMonths(anchor: string, n: number): string {
  const [y, m, d] = anchor.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const day = Math.min(d, daysInMonth(year, month));
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function occursOn(anchor: string, rule: Recurrence, date: string): boolean {
  if (date < anchor) return false;
  if (rule === "daily") return true;
  if (rule === "weekdays") return weekday(date) >= 1 && weekday(date) <= 5;
  if (rule === "weekly") return diffDays(anchor, date) % 7 === 0;
  const months = (Number(date.slice(0, 4)) - Number(anchor.slice(0, 4))) * 12
    + Number(date.slice(5, 7)) - Number(anchor.slice(5, 7));
  return addMonths(anchor, months) === date;
}

/** The next due date of a recurring task after `date`. */
export function nextDate(date: string, rule: Recurrence): string {
  if (rule === "monthly") return addMonths(date, 1);
  if (rule === "weekly") return addDays(date, 7);
  let next = addDays(date, 1);
  if (rule === "weekdays") while (weekday(next) === 0 || weekday(next) === 6) next = addDays(next, 1);
  return next;
}

export interface EventRow {
  id: string;
  title: string;
  location: string;
  starts_at: string;
  ends_at: string;
  recurrence: Recurrence | null;
  recurrence_until: string | null;
  reminder_minutes: number | null;
}

export interface Occurrence extends EventRow {
  /** Local date of this occurrence in the user's time zone. */
  day: string;
}

/**
 * Expands events into the occurrences that overlap [from, to). Recurring events
 * keep their wall-clock time across daylight-saving changes.
 */
export function expandEvents(events: EventRow[], from: Date, to: Date, timeZone: string): Occurrence[] {
  const out: Occurrence[] = [];
  for (const event of events) {
    const start = new Date(event.starts_at);
    const length = new Date(event.ends_at).getTime() - start.getTime();
    const anchor = zoned(start, timeZone);
    if (!event.recurrence) {
      if (start < to && start.getTime() + length > from.getTime()) out.push({ ...event, day: anchor.date });
      continue;
    }
    // Start early enough to catch long occurrences that spill into the range.
    let day = zoned(new Date(from.getTime() - length), timeZone).date;
    if (day < anchor.date) day = anchor.date;
    const lastDay = zoned(to, timeZone).date;
    for (; day <= lastDay; day = addDays(day, 1)) {
      if (event.recurrence_until && day > event.recurrence_until) break;
      if (!occursOn(anchor.date, event.recurrence, day)) continue;
      const s = atMinutes(day, anchor.minutes, timeZone);
      const e = new Date(s.getTime() + length);
      if (s < to && e > from) {
        out.push({ ...event, day, starts_at: s.toISOString(), ends_at: e.toISOString() });
      }
    }
  }
  return out.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}
