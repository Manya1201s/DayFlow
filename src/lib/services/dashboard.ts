import { today, zoned, zonedToUtc } from "../domain/time.ts";
import { getProfile, type Ctx } from "./common.ts";
import { activeSession, focusToday } from "./focus.ts";
import { listHabits } from "./habits.ts";
import { getSchedule } from "./planner.ts";

export async function dashboard(ctx: Ctx) {
  const profile = await getProfile(ctx);
  const tz = profile.timezone;
  const day = today(tz, ctx.now);
  const now = zoned(ctx.now, tz);
  const midnight = zonedToUtc(day, "00:00", tz).toISOString();
  const open = await ctx.q<{ id: string; title: string; priority: number; due_date: string | null; due_time: string | null; status: string }>(
    "select id, title, priority, due_date, due_time, status from tasks where status <> 'done' and archived_at is null order by priority desc, due_date nulls last, created_at");
  const completedToday = await ctx.q<{ id: string; title: string }>("select id, title from tasks where completed_at >= $1 order by completed_at desc", [midnight]);
  const isOverdue = (t: (typeof open)[number]) => !!t.due_date && (t.due_date < day || (t.due_date === day && !!t.due_time && t.due_time < now.time));
  const overdue = open.filter(isOverdue);
  const dueToday = open.filter((t) => t.due_date === day && !isOverdue(t));
  const schedule = await getSchedule(ctx, day);
  const habits = await listHabits(ctx);
  const focusSeconds = (await focusToday(ctx)).seconds;

  // Today's plate: finished today, plus everything open that is due or overdue.
  // Progress = finished today / (finished today + due today + overdue). Open tasks with no date or a later
  // date are deliberately outside it; they are reported separately as `elsewhere`.
  const total = completedToday.length + dueToday.length + overdue.length;

  const briefing: string[] = [];
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const important = [...overdue, ...dueToday].filter((t) => t.priority >= 3).length;
  if (important) briefing.push(`You have ${plural(important, "high-priority task")} due or overdue.`);
  if (overdue.length) briefing.push(`${plural(overdue.length, "task")} past the deadline — worth rescheduling or trimming.`);
  const nextEvent = schedule.events.find((e) => Date.parse(e.ends_at) > ctx.now.getTime());
  if (nextEvent) {
    briefing.push(`"${nextEvent.title}" ${Date.parse(nextEvent.starts_at) <= ctx.now.getTime() ? "is happening now" : `is at ${zoned(nextEvent.starts_at, tz).time}`}.`);
  }
  const slot = schedule.free.find((s) => Date.parse(s.end) - Date.parse(s.start) >= 30 * 60_000);
  if (slot) briefing.push(`Open time from ${zoned(slot.start, tz).time} to ${zoned(slot.end, tz).time}.`);
  const deadline = open.find((t) => t.due_date && t.due_date > day && Date.parse(t.due_date) - Date.parse(day) <= 3 * 86_400_000);
  if (deadline) briefing.push(`Deadline approaching: "${deadline.title}" on ${deadline.due_date}.`);
  if (!briefing.length) briefing.push(open.length ? "Nothing urgent today. A good moment to move something forward." : "No open tasks yet. Add one to start planning.");

  return {
    name: profile.name, day, timeZone: tz,
    counts: { completed: completedToday.length, pending: open.length, overdue: overdue.length, dueToday: dueToday.length },
    progress: total ? completedToday.length / total : null,
    plate: { done: completedToday.length, total, elsewhere: open.length - dueToday.length - overdue.length },
    focusSeconds, focusMinutes: Math.round(focusSeconds / 60),
    attention: [...overdue, ...dueToday].slice(0, 8),
    completedToday: completedToday.slice(0, 5),
    schedule,
    habits: habits.habits.filter((h) => h.due_today).map((h) => ({ id: h.id, name: h.name, done: h.history.includes(day) })),
    session: (await activeSession(ctx)).session,
    briefing,
  };
}
