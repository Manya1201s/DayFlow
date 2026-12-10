// Time-zone aware helpers built on Intl. Calendar days are 'YYYY-MM-DD' strings,
// wall-clock times are 'HH:MM', and instants are Date objects.

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function isValidTimeZone(timeZone: string): boolean {
  try { formatter(timeZone); return true; } catch { return false; }
}

export function zoned(instant: Date | string, timeZone: string) {
  const p: Record<string, string> = {};
  for (const part of formatter(timeZone).formatToParts(new Date(instant))) p[part.type] = part.value;
  const date = `${p.year}-${p.month}-${p.day}`;
  const time = `${p.hour}:${p.minute}`;
  return { date, time, minutes: Number(p.hour) * 60 + Number(p.minute), second: Number(p.second) };
}

function offsetMs(instant: number, timeZone: string) {
  const z = zoned(new Date(instant), timeZone);
  const asUtc = Date.parse(`${z.date}T${z.time}:${String(z.second).padStart(2, "0")}Z`);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** The instant at which the wall clock in `timeZone` shows `date` + `minutes` after midnight. */
export function atMinutes(date: string, minutes: number, timeZone: string): Date {
  const naive = Date.parse(`${date}T00:00:00Z`) + minutes * 60_000;
  const first = naive - offsetMs(naive, timeZone);
  // A second pass settles instants that fall near a daylight-saving change.
  return new Date(naive - offsetMs(first, timeZone));
}

export const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export const zonedToUtc = (date: string, hhmm: string, timeZone: string) =>
  atMinutes(date, toMinutes(hhmm), timeZone);

export const today = (timeZone: string, now: Date = new Date()) => zoned(now, timeZone).date;

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday */
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export const diffDays = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Monday of the week containing `date`. */
export const weekStart = (date: string) => addDays(date, -((weekday(date) + 6) % 7));

export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
