// Reminders are generated idempotently: each has a dedupe key that is unique per
// user, so polling, cron and multiple tabs can never create duplicates.
import { isDueOn } from "../domain/habits.ts";
import { expandEvents, type EventRow } from "../domain/recurrence.ts";
import { addDays, zoned, zonedToUtc } from "../domain/time.ts";
import { getPreferences, getProfile, type Ctx, type Preferences } from "./common.ts";
import { rule, type HabitRow } from "./habits.ts";

type Kind = "task" | "overdue" | "event" | "habit" | "focus" | "schedule";

const SETTING: Record<Kind, keyof Preferences> = {
  task: "notify_tasks", overdue: "notify_overdue", event: "notify_events",
  habit: "notify_habits", focus: "notify_focus", schedule: "notify_schedule",
};

export async function notify(ctx: Ctx, type: Kind, n: { title: string; body: string; link: string; key: string }, prefs?: Preferences) {
  const p = prefs ?? (await getPreferences(ctx));
  if (!p[SETTING[type]]) return;
  await ctx.q(
    "insert into notifications (user_id, type, title, body, link, dedupe_key) values ($1,$2,$3,$4,$5,$6) on conflict (user_id, dedupe_key) do nothing",
    [ctx.userId, type, n.title, n.body, n.link, n.key]);
}

export async function generateReminders(ctx: Ctx) {
  const prefs = await getPreferences(ctx);
  const { timezone } = await getProfile(ctx);
  const now = zoned(ctx.now, timezone);

  const tasks = await ctx.q<{ id: string; title: string; due_date: string; due_time: string | null }>(
    "select id, title, due_date, due_time from tasks where status <> 'done' and archived_at is null and due_date between $1::date and $2::date",
    [addDays(now.date, -14), addDays(now.date, 8)]);
  for (const t of tasks) {
    const due = t.due_time ? zonedToUtc(t.due_date, t.due_time, timezone) : zonedToUtc(addDays(t.due_date, 1), "00:00", timezone);
    const when = t.due_time ? `${t.due_date} ${t.due_time}` : t.due_date;
    if (due <= ctx.now) {
      await notify(ctx, "overdue", { title: `Overdue: ${t.title}`, body: `Was due ${when}`, link: "/tasks?view=overdue", key: `overdue:${t.id}:${when}` }, prefs);
      continue;
    }
    const soon = t.due_time ? due.getTime() - ctx.now.getTime() <= prefs.task_lead_minutes * 60_000 : t.due_date === now.date;
    if (soon) {
      await notify(ctx, "task", { title: `Due ${t.due_time ? "soon" : "today"}: ${t.title}`, body: when, link: "/tasks?view=today", key: `due:${t.id}:${when}` }, prefs);
    }
  }

  const events = await ctx.q<EventRow>("select * from events where reminder_minutes is not null and (recurrence is not null or starts_at > $1)", [ctx.now.toISOString()]);
  const upcoming = expandEvents(events, ctx.now, new Date(ctx.now.getTime() + 8 * 86_400_000), timezone);
  for (const e of upcoming) {
    const start = Date.parse(e.starts_at);
    if (start <= ctx.now.getTime() || start - e.reminder_minutes! * 60_000 > ctx.now.getTime()) continue;
    await notify(ctx, "event", { title: `Upcoming: ${e.title}`, body: `Starts at ${zoned(e.starts_at, timezone).time}`, link: "/calendar", key: `event:${e.id}:${e.starts_at}` }, prefs);
  }

  const habits = await ctx.q<HabitRow>(
    `select * from habits h where archived_at is null and reminder_time is not null and reminder_time <= $1
       and not exists (select 1 from habit_logs l where l.habit_id = h.id and l.day = $2::date)`,
    [now.time, now.date]);
  for (const h of habits) {
    if (!isDueOn(rule(h, timezone), now.date)) continue;
    await notify(ctx, "habit", { title: `Habit reminder: ${h.name}`, body: "Not checked in yet today.", link: "/habits", key: `habit:${h.id}:${now.date}` }, prefs);
  }
}

export async function listNotifications(ctx: Ctx, limit = 30, offset = 0) {
  const items = await ctx.q("select id, type, title, body, link, read_at, created_at from notifications order by created_at desc, id limit $1::int offset $2::int", [limit, offset]);
  const [{ unread }] = await ctx.q<{ unread: number }>("select count(*)::int as unread from notifications where read_at is null");
  return { items, unread };
}

export async function markRead(ctx: Ctx, id: string | null) {
  await ctx.q("update notifications set read_at = now() where read_at is null and ($1::uuid is null or id = $1::uuid)", [id]);
}
