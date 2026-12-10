import type { z } from "zod";
import { dayWindow, freeSlots, overlaps, plan, reschedule, type Block, type SchedulerPrefs, type SchedulerTask } from "../domain/scheduler.ts";
import { addDays, atMinutes, today, zoned } from "../domain/time.ts";
import type { planRequest, saveSchedules } from "../schemas.ts";
import { AppError, getPreferences, getProfile, type Ctx, type Preferences } from "./common.ts";
import { occurrencesBetween, type BlockRow } from "./events.ts";
import { notify } from "./notifications.ts";

export const schedulerPrefs = (p: Preferences): SchedulerPrefs => ({
  workDays: p.work_days, workStart: p.work_start, workEnd: p.work_end, wakeTime: p.wake_time,
  sleepTime: p.sleep_time, focusMinutes: p.focus_minutes, breakMinutes: p.break_minutes, planningStyle: p.planning_style,
});

/** Open tasks with the work still to do, minus time already booked outside [start, end). */
async function openTasks(ctx: Ctx, start: Date, end: Date): Promise<SchedulerTask[]> {
  const rows = await ctx.q<{
    id: string; title: string; priority: number; due_date: string | null; due_time: string | null;
    estimate_minutes: number; focused: number; booked: number; depends_on: string[];
  }>(
    `select t.id, t.title, t.priority, t.due_date, t.due_time, t.estimate_minutes,
       coalesce((select sum(f.duration_seconds)::int / 60 from focus_sessions f where f.task_id = t.id and f.kind = 'focus'), 0) as focused,
       coalesce((select (sum(extract(epoch from (b.ends_at - b.starts_at))) / 60)::int from schedule_blocks b
                 join schedules s on s.id = b.schedule_id and s.active
                 where b.task_id = t.id and b.ends_at > $1 and (b.starts_at < $2 or b.starts_at >= $3)), 0) as booked,
       coalesce((select array_agg(d.depends_on_id::text) from task_dependencies d
                 join tasks p on p.id = d.depends_on_id and p.status <> 'done' and p.archived_at is null
                 where d.task_id = t.id), '{}') as depends_on
     from tasks t where t.status <> 'done' and t.archived_at is null`,
    [ctx.now.toISOString(), start.toISOString(), end.toISOString()]);

  return rows.flatMap((r) => {
    // Time already tracked counts against the estimate; an unfinished task keeps at least 15 minutes.
    const left = Math.max(r.estimate_minutes - r.focused, Math.min(15, r.estimate_minutes)) - r.booked;
    if (left <= 0) return [];
    return [{ id: r.id, title: r.title, priority: r.priority, dueDate: r.due_date, dueTime: r.due_time, minutes: left, dependsOn: r.depends_on }];
  });
}

async function planningContext(ctx: Ctx, days: string[]) {
  const { timezone } = await getProfile(ctx);
  const prefs = schedulerPrefs(await getPreferences(ctx));
  const start = atMinutes(days[0], 0, timezone);
  const end = atMinutes(addDays(days.at(-1)!, 1), 0, timezone);
  const events = await occurrencesBetween(ctx, start, end, timezone);
  const busy = events.map((e) => ({ start: new Date(e.starts_at), end: new Date(e.ends_at), title: e.title }));
  return { timeZone: timezone, prefs, start, end, events, busy };
}

const serialize = (b: Block) => ({ taskId: b.taskId, kind: b.kind, title: b.title, start: b.start.toISOString(), end: b.end.toISOString() });

/** Builds a proposal. Nothing is saved until the user accepts it. */
export async function proposeSchedule(ctx: Ctx, request: z.infer<typeof planRequest>) {
  const days = Array.from({ length: request.span }, (_, i) => addDays(request.day, i));
  const c = await planningContext(ctx, days);
  if (request.day < today(c.timeZone, ctx.now)) throw new AppError(400, "Schedules can only be generated for today or later");
  const tasks = await openTasks(ctx, c.start, c.end);
  const result = plan({
    days, timeZone: c.timeZone, now: ctx.now, prefs: c.prefs, busy: c.busy, tasks,
    includeNonWorkDays: request.includeNonWorkDays,
  });
  const conflicts: string[] = [];
  for (let i = 0; i < c.busy.length; i++) {
    for (let j = i + 1; j < c.busy.length; j++) {
      if (overlaps(c.busy[i], c.busy[j])) conflicts.push(`"${c.busy[i].title}" overlaps "${c.busy[j].title}"`);
    }
  }
  return {
    timeZone: c.timeZone,
    schedules: days.map((day) => ({ day, blocks: result.blocks.filter((b) => zoned(b.start, c.timeZone).date === day).map(serialize) })),
    unscheduled: result.unscheduled,
    warnings: result.warnings,
    conflicts: [...new Set(conflicts)],
    freeMinutes: Math.round(result.free.reduce((sum, s) => sum + (s.end.getTime() - s.start.getTime()) / 60_000, 0)),
    taskCount: tasks.length,
  };
}

export async function saveSchedule(ctx: Ctx, input: z.infer<typeof saveSchedules>) {
  const { timezone } = await getProfile(ctx);
  for (const { day, blocks } of input.schedules) {
    const sorted = blocks.map((b) => ({ ...b, s: new Date(b.start), e: new Date(b.end) })).sort((a, b) => a.s.getTime() - b.s.getTime());
    for (const [i, b] of sorted.entries()) {
      if (b.e <= b.s) throw new AppError(400, `"${b.title}" ends before it starts`);
      if (zoned(b.s, timezone).date !== day) throw new AppError(400, `"${b.title}" is not on ${day}`);
      if (i > 0 && b.s < sorted[i - 1].e) throw new AppError(400, `"${b.title}" overlaps "${sorted[i - 1].title}"`);
      if (b.kind === "task" && !b.taskId) throw new AppError(400, "Task blocks need a task");
      if (b.taskId) {
        const found = await ctx.q("select 1 from tasks where id = $1", [b.taskId]);
        if (!found.length) throw new AppError(400, `"${b.title}" refers to a task that no longer exists`);
      }
    }
    await ctx.q("update schedules set active = false where day = $1::date and active", [day]);
    const [{ id }] = await ctx.q<{ id: string }>(
      "insert into schedules (user_id, day, note, created_at) values ($1, $2, $3, clock_timestamp()) returning id",
      [ctx.userId, day, input.reason]);
    for (const b of sorted) {
      await ctx.q(
        "insert into schedule_blocks (user_id, schedule_id, task_id, kind, title, starts_at, ends_at) values ($1,$2,$3,$4,$5,$6,$7)",
        [ctx.userId, id, b.taskId, b.kind, b.title, b.start, b.end]);
    }
    if (input.reason === "rescheduled") {
      await notify(ctx, "schedule", { title: "Schedule updated", body: `Your plan for ${day} was rearranged.`, link: `/planner?day=${day}`, key: `schedule:${id}` });
    }
  }
}

export async function getSchedule(ctx: Ctx, day: string) {
  const c = await planningContext(ctx, [day]);
  const [schedule] = await ctx.q<{ id: string; note: string; created_at: string }>(
    "select id, note, created_at from schedules where day = $1::date and active", [day]);
  const blocks = schedule
    ? await ctx.q<BlockRow>(
        "select b.*, t.status as task_status from schedule_blocks b left join tasks t on t.id = b.task_id where b.schedule_id = $1 order by b.starts_at",
        [schedule.id])
    : [];
  const [{ versions }] = await ctx.q<{ versions: number }>("select count(*)::int as versions from schedules where day = $1::date", [day]);
  const window = dayWindow(day, c.prefs, c.timeZone);
  const free = freeSlots({
    days: [day], timeZone: c.timeZone, now: ctx.now, prefs: c.prefs,
    busy: [...c.busy, ...blocks.map((b) => ({ start: new Date(b.starts_at), end: new Date(b.ends_at) }))],
  });
  return {
    day, timeZone: c.timeZone, schedule: schedule ?? null, blocks, events: c.events, canUndo: versions > 1 && !!schedule,
    window: window && { start: window.start.toISOString(), end: window.end.toISOString() },
    free: free.map((s) => ({ start: s.start.toISOString(), end: s.end.toISOString() })),
  };
}

/** Drops the current version of a day's schedule and restores the one before it. */
export async function undoSchedule(ctx: Ctx, day: string) {
  const versions = await ctx.q<{ id: string }>("select id from schedules where day = $1::date order by active desc, created_at desc limit 2", [day]);
  if (versions.length < 2) throw new AppError(409, "There is no earlier version to restore");
  await ctx.q("delete from schedules where id = $1", [versions[0].id]);
  await ctx.q("update schedules set active = true where id = $1", [versions[1].id]);
}

export async function proposeReschedule(ctx: Ctx, day: string) {
  const c = await planningContext(ctx, [day]);
  const current = await getSchedule(ctx, day);
  const tasks = await openTasks(ctx, c.start, c.end);
  const done = await ctx.q<{ id: string }>("select id from tasks where status = 'done' or archived_at is not null");
  const result = reschedule({
    days: [day], timeZone: c.timeZone, now: ctx.now, prefs: c.prefs, busy: c.busy, tasks,
    // The user already chose to work this day when the schedule was saved.
    includeNonWorkDays: true,
    blocks: current.blocks.map((b) => ({ taskId: b.task_id, kind: b.kind, title: b.title, start: new Date(b.starts_at), end: new Date(b.ends_at) })),
    doneTaskIds: new Set(done.map((d) => d.id)),
  });
  return {
    day,
    blocks: result.blocks.map(serialize),
    changes: result.changes.map((ch) => ({ title: ch.title, from: ch.from.toISOString(), to: ch.to?.toISOString() ?? null, reason: ch.reason })),
    unscheduled: result.unscheduled,
  };
}
