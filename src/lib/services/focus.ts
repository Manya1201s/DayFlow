import type { z } from "zod";
import { elapsedSeconds, type TimerState } from "../domain/timer.ts";
import type { focusStart } from "../schemas.ts";
import { today, zonedToUtc } from "../domain/time.ts";
import { AppError, getProfile, notFound, type Ctx } from "./common.ts";
import { notify } from "./notifications.ts";

export interface Session extends TimerState {
  id: string; task_id: string | null; task_title: string | null; kind: "focus" | "break";
  duration_seconds: number | null;
}

const SELECT = "select f.*, t.title as task_title from focus_sessions f left join tasks t on t.id = f.task_id";

async function byId(ctx: Ctx, id: string) {
  const [s] = await ctx.q<Session>(`${SELECT} where f.id = $1`, [id]);
  if (!s) throw notFound("Session");
  return s;
}

const event = (ctx: Ctx, id: string, type: string) =>
  ctx.q("insert into focus_session_events (user_id, session_id, type) values ($1, $2, $3)", [ctx.userId, id, type]);

/** Database time is the only clock: client clocks are never trusted. */
async function dbNow(ctx: Ctx) {
  const [{ now }] = await ctx.q<{ now: string }>("select clock_timestamp() as now");
  return new Date(now);
}

async function finish(ctx: Ctx, s: Session, status: "completed" | "cancelled", at: Date) {
  // Time beyond the planned length (sleeping laptop, forgotten tab) is not counted.
  const duration = Math.min(elapsedSeconds(s, at), s.planned_seconds);
  // Completing a session in which no time elapsed would record an empty "completed" session and pad the
  // session count, so it is stored as cancelled (0s) instead.
  if (status === "completed" && duration === 0) status = "cancelled";
  await ctx.q("update focus_sessions set status = $2, ended_at = $3, duration_seconds = $4 where id = $1",
    [s.id, status, at.toISOString(), duration]);
  await event(ctx, s.id, status === "completed" ? "complete" : "cancel");
  if (status === "completed") {
    await notify(ctx, "focus", {
      title: s.kind === "focus" ? "Focus session complete" : "Break over",
      body: `${Math.round(duration / 60)} min${s.task_title ? ` on ${s.task_title}` : ""}`,
      link: "/focus", key: `focus:${s.id}`,
    });
  }
}

/** The running or paused session, completing it first if its time has run out. */
export async function activeSession(ctx: Ctx): Promise<{ session: Session | null; serverNow: string }> {
  const [s] = await ctx.q<Session>(`${SELECT} where f.status in ('running', 'paused') for update of f`);
  const now = await dbNow(ctx);
  if (s?.status === "running" && elapsedSeconds(s, now) >= s.planned_seconds) {
    await finish(ctx, s, "completed", new Date(Date.parse(s.started_at) + (s.paused_seconds + s.planned_seconds) * 1000));
    return { session: null, serverNow: now.toISOString() };
  }
  return { session: s ?? null, serverNow: now.toISOString() };
}

export async function startSession(ctx: Ctx, input: z.infer<typeof focusStart>): Promise<Session> {
  // Retried or double-clicked requests return the same session.
  const [existing] = await ctx.q<Session>(`${SELECT} where f.request_id = $1`, [input.requestId]);
  if (existing) return existing;
  const { session } = await activeSession(ctx);
  if (session) throw new AppError(409, "A session is already active. Finish or cancel it first.");
  if (input.taskId) {
    const found = await ctx.q("select 1 from tasks where id = $1", [input.taskId]);
    if (!found.length) throw notFound("Task");
    await ctx.q("update tasks set status = 'in_progress' where id = $1 and status = 'todo'", [input.taskId]);
  }
  const [{ id }] = await ctx.q<{ id: string }>(
    "insert into focus_sessions (user_id, task_id, kind, planned_seconds, request_id) values ($1,$2,$3,$4,$5) returning id",
    [ctx.userId, input.taskId, input.kind, input.minutes * 60, input.requestId]);
  await event(ctx, id, "start");
  return byId(ctx, id);
}

/**
 * Repeating an action that already happened is a no-op, so retries are safe.
 * Reset stops the countdown and restores the full planned length: the session waits, paused, until it is resumed.
 */
export async function actOnSession(ctx: Ctx, id: string, action: "pause" | "resume" | "complete" | "cancel" | "reset") {
  // One round trip locks the row, reads it and takes the database clock (each trip is slow against a remote database).
  const [row] = await ctx.q<Session & { db_now: string }>(
    `select f.*, t.title as task_title, clock_timestamp() as db_now
     from focus_sessions f left join tasks t on t.id = f.task_id where f.id = $1 for update of f`, [id]);
  if (!row) throw notFound("Session");
  const { db_now, ...s } = row;
  if (s.status === "completed" || s.status === "cancelled") return s as Session;
  const now = new Date(db_now);
  if (action === "pause" && s.status === "running") {
    await ctx.q("update focus_sessions set status = 'paused', paused_at = $2 where id = $1", [id, now.toISOString()]);
    await event(ctx, id, "pause");
  } else if (action === "resume" && s.status === "paused") {
    const pause = Math.max(0, Math.round((now.getTime() - Date.parse(s.paused_at!)) / 1000));
    await ctx.q("update focus_sessions set status = 'running', paused_at = null, paused_seconds = paused_seconds + $2::int where id = $1", [id, pause]);
    await event(ctx, id, "resume");
  } else if (action === "reset") {
    await ctx.q("update focus_sessions set status = 'paused', started_at = $2, paused_at = $2, paused_seconds = 0 where id = $1", [id, now.toISOString()]);
    await event(ctx, id, "reset");
  } else if (action === "complete" || action === "cancel") {
    await finish(ctx, s as Session, action === "complete" ? "completed" : "cancelled", now);
  }
  return byId(ctx, id);
}

export async function recentSessions(ctx: Ctx, limit = 20) {
  return ctx.q<Session>(`${SELECT} where f.status in ('completed', 'cancelled') order by f.started_at desc limit ${Math.min(limit, 100)}`);
}

/**
 * The single definition of "focus today", shared by Dashboard and Focus (Analytics applies the same rules per day):
 * focus-kind sessions that started on the user's local calendar day. Time counts for completed and cancelled
 * sessions alike (it is time actually spent); a session counts as completed only if it is completed and non-empty.
 */
export async function focusToday(ctx: Ctx) {
  const { timezone } = await getProfile(ctx);
  const start = zonedToUtc(today(timezone, ctx.now), "00:00", timezone).toISOString();
  const [row] = await ctx.q<{ seconds: number; completed: number }>(
    `select coalesce(sum(duration_seconds), 0)::int as seconds,
       count(*) filter (where status = 'completed' and duration_seconds > 0)::int as completed
     from focus_sessions where kind = 'focus' and duration_seconds is not null and started_at >= $1`, [start]);
  return row;
}
