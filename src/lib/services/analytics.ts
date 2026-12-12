// Every figure comes from stored records. `null` means "no data", which the UI
// shows differently from a measured zero.
import { habitStats, isDueOn } from "../domain/habits.ts";
import { addDays, atMinutes, dateRange, today, zoned } from "../domain/time.ts";
import { getProfile, type Ctx } from "./common.ts";
import { rule, type HabitRow } from "./habits.ts";

export async function analytics(ctx: Ctx, days: number) {
  const { timezone } = await getProfile(ctx);
  const [{ created_at }] = await ctx.q<{ created_at: string }>("select created_at from profiles where user_id = $1", [ctx.userId]);
  const to = today(timezone, ctx.now);
  const from = addDays(to, -(days - 1));
  const since = atMinutes(from, 0, timezone).toISOString();
  const joined = zoned(created_at, timezone).date;

  const done = await ctx.q<{ day: string; n: number }>(
    "select (completed_at at time zone $1)::date as day, count(*)::int as n from tasks where completed_at >= $2 group by 1", [timezone, since]);
  const focus = await ctx.q<{ day: string; seconds: number; sessions: number }>(
    `select (started_at at time zone $1)::date as day, sum(duration_seconds)::int as seconds,
       count(*) filter (where status = 'completed' and duration_seconds > 0)::int as sessions
     from focus_sessions where kind = 'focus' and duration_seconds is not null and started_at >= $2 group by 1`, [timezone, since]);
  const missed = await ctx.q<{ day: string; n: number }>(
    "select due_date as day, count(*)::int as n from tasks where due_date between $1::date and $2::date and status <> 'done' and archived_at is null group by 1", [from, to]);
  const habits = await ctx.q<HabitRow>("select * from habits where archived_at is null");
  const logs = await ctx.q<{ habit_id: string; day: string }>("select habit_id, day from habit_logs where day >= $1::date", [addDays(to, -400)]);

  // Records may predate the profile (e.g. back-dated habit check-ins).
  const firstData = [joined, ...done.map((d) => d.day), ...focus.map((f) => f.day), ...logs.map((l) => l.day)].sort()[0];

  const series = dateRange(from, to).map((day) => {
    if (day < firstData) return { day, completed: null, focusMinutes: null, focusSeconds: null, sessions: null, stillOpen: null, completionRate: null, habitRate: null };
    const completed = done.find((d) => d.day === day)?.n ?? 0;
    const open = missed.find((d) => d.day === day)?.n ?? 0;
    const f = focus.find((d) => d.day === day);
    const dueHabits = habits.filter((h) => h.frequency !== "weekly" && isDueOn(rule(h, timezone), day) && rule(h, timezone).createdOn <= day);
    const checked = dueHabits.filter((h) => logs.some((l) => l.habit_id === h.id && l.day === day)).length;
    return {
      day,
      completed,
      focusMinutes: Math.round((f?.seconds ?? 0) / 60),
      focusSeconds: f?.seconds ?? 0,
      sessions: f?.sessions ?? 0,
      stillOpen: open,
      completionRate: completed + open ? completed / (completed + open) : null,
      habitRate: dueHabits.length ? checked / dueHabits.length : null,
    };
  });

  const estimates = await ctx.q<{ title: string; estimate: number; actual: number }>(
    `select t.title, t.estimate_minutes as estimate, (sum(f.duration_seconds) / 60)::int as actual
     from tasks t join focus_sessions f on f.task_id = t.id and f.kind = 'focus' and f.duration_seconds > 0
     where t.completed_at >= $1 group by t.id order by max(t.completed_at) desc limit 15`, [since]);
  const byCategory = await ctx.q<{ label: string; tasks: number; minutes: number }>(
    `select coalesce(nullif(category, ''), 'Uncategorised') as label, count(*)::int as tasks, sum(estimate_minutes)::int as minutes
     from tasks where status <> 'done' and archived_at is null group by 1 order by 3 desc limit 10`);
  const byPriority = await ctx.q<{ priority: number; tasks: number }>(
    "select priority, count(*)::int as tasks from tasks where status <> 'done' and archived_at is null group by 1 order by 1 desc");
  const [{ overdue }] = await ctx.q<{ overdue: number }>(
    "select count(*)::int as overdue from tasks where status <> 'done' and archived_at is null and due_date < $1::date", [to]);

  const sum = (key: "completed" | "focusSeconds" | "sessions") => series.reduce((total, d) => total + (d[key] ?? 0), 0);
  return {
    from, to, series,
    totals: { completed: sum("completed"), focusSeconds: sum("focusSeconds"), focusMinutes: Math.round(sum("focusSeconds") / 60), sessions: sum("sessions"), overdue },
    habits: habits.map((h) => ({ name: h.name, ...habitStats(rule(h, timezone), logs.filter((l) => l.habit_id === h.id).map((l) => l.day), to) })),
    estimates, byCategory, byPriority,
  };
}
