import type { z } from "zod";
import { expandEvents, type EventRow } from "../domain/recurrence.ts";
import { addDays, atMinutes } from "../domain/time.ts";
import type { eventInput } from "../schemas.ts";
import { getProfile, notFound, type Ctx } from "./common.ts";

type Input = z.infer<typeof eventInput>;

const values = (e: Input) => [e.title, e.location, e.startsAt, e.endsAt, e.recurrence, e.recurrenceUntil, e.reminderMinutes];

export async function createEvent(ctx: Ctx, input: Input) {
  const [row] = await ctx.q<EventRow>(
    "insert into events (user_id, title, location, starts_at, ends_at, recurrence, recurrence_until, reminder_minutes) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *",
    [ctx.userId, ...values(input)]);
  return { event: row, conflicts: await conflictsFor(ctx, row) };
}

export async function updateEvent(ctx: Ctx, id: string, input: Input) {
  const [row] = await ctx.q<EventRow>(
    "update events set title=$2, location=$3, starts_at=$4, ends_at=$5, recurrence=$6, recurrence_until=$7, reminder_minutes=$8 where id=$1 returning *",
    [id, ...values(input)]);
  if (!row) throw notFound("Event");
  return { event: row, conflicts: await conflictsFor(ctx, row) };
}

export async function deleteEvent(ctx: Ctx, id: string) {
  const rows = await ctx.q("delete from events where id = $1 returning id", [id]);
  if (!rows.length) throw notFound("Event");
}

export async function getEvent(ctx: Ctx, id: string) {
  const [row] = await ctx.q<EventRow>("select * from events where id = $1", [id]);
  if (!row) throw notFound("Event");
  return row;
}

export async function occurrencesBetween(ctx: Ctx, from: Date, to: Date, timeZone: string) {
  const rows = await ctx.q<EventRow>(
    "select * from events where starts_at < $2 and (recurrence is not null or ends_at > $1)",
    [from.toISOString(), to.toISOString()]);
  return expandEvents(rows, from, to, timeZone);
}

/** Titles of other events overlapping the first occurrence of `event`. */
async function conflictsFor(ctx: Ctx, event: EventRow) {
  const { timezone } = await getProfile(ctx);
  const others = await occurrencesBetween(ctx, new Date(event.starts_at), new Date(event.ends_at), timezone);
  return [...new Set(others.filter((o) => o.id !== event.id).map((o) => o.title))];
}

export interface BlockRow {
  id: string; schedule_id: string; task_id: string | null; kind: "task" | "break"; title: string;
  starts_at: string; ends_at: string; task_status: string | null;
}

/** Everything the calendar shows between two local dates, inclusive. */
export async function agenda(ctx: Ctx, from: string, to: string) {
  const { timezone } = await getProfile(ctx);
  const start = atMinutes(from, 0, timezone);
  const end = atMinutes(addDays(to, 1), 0, timezone);
  const events = await occurrencesBetween(ctx, start, end, timezone);
  const blocks = await ctx.q<BlockRow>(
    `select b.*, t.status as task_status from schedule_blocks b
     join schedules s on s.id = b.schedule_id and s.active
     left join tasks t on t.id = b.task_id
     where b.starts_at >= $1 and b.starts_at < $2 order by b.starts_at`,
    [start.toISOString(), end.toISOString()]);
  const due = await ctx.q(
    "select id, title, due_date, due_time, priority, status from tasks where archived_at is null and due_date between $1::date and $2::date order by due_date, due_time nulls last",
    [from, to]);
  return { events, blocks, due, timeZone: timezone };
}
