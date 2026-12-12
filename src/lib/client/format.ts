import { zoned } from "../domain/time.ts";

export const timeOf = (instant: string | Date, timeZone: string) => zoned(instant, timeZone).time;

export function dayLabel(day: string, options: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) {
  return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}

export function minutesLabel(minutes: number) {
  const m = Math.round(minutes);
  if (m < 60) return `${m}m`;
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`;
}

/** Whole minutes from 1 minute up; seconds below that, so a short session never reads as "0m"; no time at all is "0m". */
export function durationLabel(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  return s === 0 ? "0m" : s < 60 ? `${s}s` : minutesLabel(s / 60);
}

export const PRIORITY = ["", "Low", "Medium", "High", "Urgent"];
export const PRIORITY_TONE = ["neutral", "neutral", "info", "warn", "danger"] as const;
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
