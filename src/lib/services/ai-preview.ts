// What approving an AI proposal will do, spelled out in full. Built from the stored
// payload (the same data that gets applied) plus the user's current records, never
// from text written by the model. Nothing here is shortened.
import { createHash } from "node:crypto";
import { z } from "zod";
import { nextDate, type Recurrence } from "../domain/recurrence.ts";
import { today, zoned } from "../domain/time.ts";
import * as schemas from "../schemas.ts";
import { AppError, getProfile, type Ctx } from "./common.ts";
import { getSchedule } from "./planner.ts";
import type { Task } from "./tasks.ts";
import { getTask } from "./tasks.ts";

/** A proposal can be approved for this long after it was made. */
export const PROPOSAL_TTL_HOURS = 24;
/** How far a proposed time block may have slipped into the past and still be saved. */
const PAST_GRACE_MS = 15 * 60_000;

export interface Preview {
  headline: string;
  items: { heading: string; rows: [label: string, value: string][] }[];
  /** Why this can no longer be approved, or null. */
  blocked: string | null;
  expiresAt: string;
  /** Approval must quote this, so what is applied is what was shown. */
  fingerprint: string;
}

/** The one reading of a stored payload, used both to preview and to apply it. */
export function parseProposal(type: string, payload: unknown) {
  if (type === "create_tasks") {
    return { type, ...z.object({ tasks: z.array(schemas.taskCreate).min(1).max(20) }).parse(payload) } as const;
  }
  if (type === "update_tasks") {
    return { type, ...z.object({ changes: z.array(z.object({ taskId: schemas.uuid, update: schemas.taskUpdate })).min(1).max(30) }).parse(payload) } as const;
  }
  if (type === "accept_schedule") {
    return { type, ...schemas.saveSchedules.parse({ ...(payload as object), reason: "generated" }) } as const;
  }
  throw new Error("Unknown proposal type");
}

const PRIORITY = ["", "Low", "Medium", "High", "Urgent"];
const STATUS: Record<string, string> = { todo: "To do", in_progress: "In progress", done: "Done" };
const LABELS: Record<string, string> = {
  title: "Title", description: "Description", dueDate: "Due date", dueTime: "Due time", priority: "Priority",
  estimateMinutes: "Estimate", category: "Category", tags: "Tags", recurrence: "Repeats", status: "Status",
  archived: "Archived", dependsOn: "Depends on", subtasks: "Subtasks",
};

function show(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) return "None";
  if (key === "priority") return PRIORITY[value as number];
  if (key === "status") return STATUS[value as string];
  if (key === "estimateMinutes") return `${value} minutes`;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return Array.isArray(value) ? value.join(", ") : String(value);
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Shown for every new task, with the value that will be stored when the AI gave none.
const NEW_TASK_DEFAULTS = { description: "", dueDate: null, dueTime: null, priority: 2, estimateMinutes: 30, category: "", tags: [], recurrence: null };

const current = (task: Task): Record<string, unknown> => ({
  title: task.title, description: task.description, dueDate: task.due_date, dueTime: task.due_time, priority: task.priority,
  estimateMinutes: task.estimate_minutes, category: task.category, tags: task.tags, recurrence: task.recurrence,
  status: task.status, archived: !!task.archived_at, dependsOn: task.depends_on,
});

/** A deleted task is an answer; any other failure is still an error. */
const findTask = (ctx: Ctx, id: string) => getTask(ctx, id).catch((error) => {
  if (error instanceof AppError && error.status === 404) return null;
  throw error;
});

type Body = Pick<Preview, "headline" | "items" | "blocked">;

async function describe(ctx: Ctx, proposal: ReturnType<typeof parseProposal>): Promise<Body> {
  let blocked: string | null = null;
  const items: Preview["items"] = [];

  if (proposal.type === "create_tasks") {
    for (const [i, task] of proposal.tasks.entries()) {
      const { title, ...rest } = task;
      const fields = { ...NEW_TASK_DEFAULTS, ...rest };
      if (fields.dueTime && !fields.dueDate) blocked = `"${title}" has a due time but no due date.`;
      items.push({
        heading: `${i + 1}. ${title}`,
        rows: Object.entries(fields).map(([key, value]) => [LABELS[key] ?? key, show(key, value)]),
      });
    }
    return { headline: `Create ${count(items.length, "new task")}`, items, blocked };
  }

  if (proposal.type === "update_tasks") {
    const { timezone } = await getProfile(ctx);
    // Later changes to the same task build on earlier ones, as they will when applied.
    const seen = new Map<string, Record<string, unknown>>();
    for (const [i, { taskId, update }] of proposal.changes.entries()) {
      const task = await findTask(ctx, taskId);
      if (!task) {
        blocked = "One of these tasks no longer exists.";
        items.push({ heading: `${i + 1}. Deleted task`, rows: [] });
        continue;
      }
      const before = seen.get(taskId) ?? current(task);
      const after = { ...before, ...update } as Record<string, unknown>;
      if (update.dueDate === null) after.dueTime = null;
      seen.set(taskId, after);
      const rows: [string, string][] = Object.keys(after)
        .filter((key) => key in update || before[key] !== after[key])
        .map((key) => {
          const [from, to] = [show(key, before[key]), show(key, after[key])];
          return [LABELS[key] ?? key, from === to ? `${to} (no change)` : `${from} → ${to}`];
        });
      const rule = after.recurrence as Recurrence | null;
      if (update.status === "done" && before.status !== "done" && rule) {
        const now = today(timezone, ctx.now);
        let due = nextDate((after.dueDate as string | null) ?? now, rule);
        while (due < now) due = nextDate(due, rule);
        rows.push(["Also", `This task repeats ${rule}, so completing it creates a new copy due ${due}.`]);
      }
      items.push({ heading: `${i + 1}. ${String(before.title)}`, rows });
    }
    return { headline: `Change ${count(items.length, "task")}`, items, blocked };
  }

  let total = 0;
  for (const { day, blocks } of proposal.schedules) {
    const saved = await getSchedule(ctx, day);
    const zone = saved.timeZone;
    const range = (from: string, to: string) => `${zoned(from, zone).time}–${zoned(to, zone).time}`;
    const rows: [string, string][] = [];
    for (const block of blocks) {
      total++;
      rows.push([range(block.start, block.end), block.kind === "break" ? `${block.title} (break)` : block.title]);
      if (Date.parse(block.start) < ctx.now.getTime() - PAST_GRACE_MS) blocked ??= "Some of these times have already passed.";
      const clash = saved.events.find((e) => Date.parse(block.start) < Date.parse(e.ends_at) && Date.parse(block.end) > Date.parse(e.starts_at));
      if (clash) blocked ??= `"${block.title}" now overlaps the event "${clash.title}".`;
      if (block.taskId) {
        const task = await findTask(ctx, block.taskId);
        if (!task || task.status === "done" || task.archived_at) blocked ??= `The task "${block.title}" is finished or gone.`;
      }
    }
    if (!blocks.length) rows.push(["New plan", "Nothing scheduled"]);
    for (const old of saved.blocks) rows.push(["Replaces", `${range(old.starts_at, old.ends_at)} ${old.title}`]);
    const effect = saved.blocks.length ? `replaces your saved timetable (${count(saved.blocks.length, "block")})` : "no saved timetable to replace";
    items.push({ heading: `${day}: ${effect}`, rows });
  }
  return { headline: `Save a timetable for ${count(items.length, "day")} with ${count(total, "block")}`, items, blocked };
}

export async function previewProposal(ctx: Ctx, action: { type: string; payload: unknown; created_at: string }): Promise<Preview> {
  const expires = Date.parse(action.created_at) + PROPOSAL_TTL_HOURS * 3_600_000;
  let body: Body;
  try {
    body = await describe(ctx, parseProposal(action.type, action.payload));
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error;
    body = { headline: "Unreadable proposal", items: [], blocked: "This proposal can no longer be read. Reject it and ask again." };
  }
  const fingerprint = createHash("sha256").update(JSON.stringify([action.payload, body.headline, body.items])).digest("hex");
  const expired = ctx.now.getTime() > expires;
  return {
    ...body,
    blocked: expired ? `This proposal expired ${PROPOSAL_TTL_HOURS} hours after it was made. Ask again for a fresh one.` : body.blocked,
    expiresAt: new Date(expires).toISOString(),
    fingerprint,
  };
}
