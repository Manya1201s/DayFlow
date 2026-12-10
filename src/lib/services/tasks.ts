import type { z } from "zod";
import { nextDate, type Recurrence } from "../domain/recurrence.ts";
import { today, zoned } from "../domain/time.ts";
import type { taskCreate, taskQuery, taskUpdate } from "../schemas.ts";
import { AppError, assignments, getProfile, notFound, type Ctx } from "./common.ts";

export interface Task {
  id: string; title: string; description: string; due_date: string | null; due_time: string | null;
  priority: number; category: string; tags: string[]; estimate_minutes: number;
  status: "todo" | "in_progress" | "done"; recurrence: Recurrence | null;
  completed_at: string | null; archived_at: string | null; created_at: string; updated_at: string;
  subtask_total: number; subtask_done: number; depends_on: string[]; blocked: boolean; focus_seconds: number;
}

const SELECT = `
  select t.*,
    (select count(*)::int from subtasks s where s.task_id = t.id) as subtask_total,
    (select count(*)::int from subtasks s where s.task_id = t.id and s.done) as subtask_done,
    coalesce((select array_agg(d.depends_on_id::text) from task_dependencies d where d.task_id = t.id), '{}') as depends_on,
    exists (select 1 from task_dependencies d join tasks p on p.id = d.depends_on_id
            where d.task_id = t.id and p.status <> 'done' and p.archived_at is null) as blocked,
    coalesce((select sum(f.duration_seconds)::int from focus_sessions f where f.task_id = t.id and f.kind = 'focus'), 0) as focus_seconds
  from tasks t`;

export async function listTasks(ctx: Ctx, query: z.infer<typeof taskQuery>) {
  const { timezone } = await getProfile(ctx);
  const now = zoned(ctx.now, timezone);
  const params: unknown[] = [];
  const p = (v: unknown) => `$${params.push(v)}`;
  const where: string[] = [query.view === "archived" ? "t.archived_at is not null" : "t.archived_at is null"];

  if (query.view === "today") where.push(`t.due_date = ${p(now.date)}::date`);
  if (query.view === "upcoming") where.push(`t.status <> 'done' and t.due_date > ${p(now.date)}::date`);
  if (query.view === "overdue") {
    where.push(`t.status <> 'done' and (t.due_date < ${p(now.date)}::date or (t.due_date = ${p(now.date)}::date and t.due_time < ${p(now.time)}))`);
  }
  if (query.view === "completed") where.push("t.status = 'done'");
  if (query.q) {
    const like = p(`%${query.q.replace(/[\\%_]/g, "\\$&")}%`);
    where.push(`(t.title ilike ${like} or t.description ilike ${like} or t.category ilike ${like} or array_to_string(t.tags, ' ') ilike ${like})`);
  }
  if (query.category) where.push(`t.category = ${p(query.category)}`);
  if (query.priority) where.push(`t.priority = ${p(query.priority)}::int`);

  const sorted = {
    due: "t.due_date asc nulls last, t.due_time asc nulls last, t.priority desc, t.created_at",
    priority: "t.priority desc, t.due_date asc nulls last, t.created_at",
    created: "t.created_at desc",
    title: "lower(t.title), t.created_at",
  }[query.sort];
  const order = query.view === "completed" ? "t.completed_at desc" : `(t.status = 'done'), ${sorted}`;

  const filter = where.join(" and ");
  const [{ total }] = await ctx.q<{ total: number }>(`select count(*)::int as total from tasks t where ${filter}`, params);
  const tasks = await ctx.q<Task>(`${SELECT} where ${filter} order by ${order} limit ${query.limit} offset ${query.offset}`, params);
  const categories = await ctx.q<{ category: string }>("select distinct category from tasks where category <> '' order by 1");
  return { tasks, total, categories: categories.map((c) => c.category), today: now.date, time: now.time };
}

export async function getTask(ctx: Ctx, id: string): Promise<Task> {
  const [task] = await ctx.q<Task>(`${SELECT} where t.id = $1`, [id]);
  if (!task) throw notFound("Task");
  return task;
}

export async function getTaskDetail(ctx: Ctx, id: string) {
  const task = await getTask(ctx, id);
  const subtasks = await ctx.q<{ id: string; title: string; done: boolean }>(
    "select id, title, done, position from subtasks where task_id = $1 order by position, id", [id]);
  const history = await ctx.q("select action, created_at from task_history where task_id = $1 order by id desc limit 50", [id]);
  return { task, subtasks, history };
}

async function record(ctx: Ctx, taskId: string, action: string, detail: unknown = {}) {
  await ctx.q("insert into task_history (user_id, task_id, action, detail) values ($1, $2, $3, $4::text::jsonb)",
    [ctx.userId, taskId, action, JSON.stringify(detail)]);
}

async function setDependencies(ctx: Ctx, taskId: string, dependsOn: string[]) {
  await ctx.q("delete from task_dependencies where task_id = $1", [taskId]);
  for (const dependency of new Set(dependsOn)) {
    if (dependency === taskId) throw new AppError(400, "A task cannot depend on itself");
    await getTask(ctx, dependency);
    const cycle = await ctx.q(
      `with recursive chain(id) as (
         select $1::uuid
         union select d.depends_on_id from task_dependencies d join chain c on d.task_id = c.id
       ) select 1 from chain where id = $2::uuid`, [dependency, taskId]);
    if (cycle.length) throw new AppError(400, "That dependency would create a loop");
    await ctx.q("insert into task_dependencies (user_id, task_id, depends_on_id) values ($1, $2, $3)", [ctx.userId, taskId, dependency]);
  }
}

export async function createTask(ctx: Ctx, input: z.infer<typeof taskCreate>): Promise<Task> {
  const { dependsOn, subtasks, ...fields } = input;
  if (fields.dueTime && !fields.dueDate) throw new AppError(400, "A due time needs a due date");
  const a = assignments(fields);
  const placeholders = a.values.map((_, i) => `$${i + 2}`);
  const [{ id }] = await ctx.q<{ id: string }>(
    `insert into tasks (user_id, ${a.columns.join(", ")}) values ($1, ${placeholders.join(", ")}) returning id`,
    [ctx.userId, ...a.values]);
  for (const [position, title] of (subtasks ?? []).entries()) {
    await ctx.q("insert into subtasks (user_id, task_id, title, position) values ($1, $2, $3, $4)", [ctx.userId, id, title, position]);
  }
  if (dependsOn?.length) await setDependencies(ctx, id, dependsOn);
  await record(ctx, id, "created");
  return getTask(ctx, id);
}

export async function updateTask(ctx: Ctx, id: string, input: z.infer<typeof taskUpdate>) {
  const before = await getTask(ctx, id);
  const { dependsOn, archived, ...fields } = input;
  if (fields.dueDate === null) fields.dueTime = null;
  const dueDate = fields.dueDate !== undefined ? fields.dueDate : before.due_date;
  if (fields.dueTime && !dueDate) throw new AppError(400, "A due time needs a due date");

  const a = assignments(fields, 2);
  const sets = [a.sql, "updated_at = now()"].filter(Boolean);
  const completing = fields.status === "done" && before.status !== "done";
  if (completing) sets.push("completed_at = now()");
  if (fields.status && fields.status !== "done") sets.push("completed_at = null");
  if (archived !== undefined) sets.push(archived ? "archived_at = now()" : "archived_at = null");
  await ctx.q(`update tasks set ${sets.join(", ")} where id = $1`, [id, ...a.values]);
  if (dependsOn) await setDependencies(ctx, id, dependsOn);

  const action = completing ? "completed"
    : fields.status && fields.status !== "done" && before.status === "done" ? "reopened"
    : archived === true ? "archived" : archived === false ? "restored" : "updated";
  await record(ctx, id, action, input);

  let next: Task | null = null;
  const rule = fields.recurrence !== undefined ? fields.recurrence : before.recurrence;
  if (completing && rule) next = await spawnNext(ctx, id, rule);
  return { task: await getTask(ctx, id), next };
}

/** The series moves to the new instance, so reopening the old one cannot duplicate it. */
async function spawnNext(ctx: Ctx, id: string, rule: Recurrence): Promise<Task> {
  const task = await getTask(ctx, id);
  const { timezone } = await getProfile(ctx);
  const current = today(timezone, ctx.now);
  let due = nextDate(task.due_date ?? current, rule);
  while (due < current) due = nextDate(due, rule);
  const subtasks = await ctx.q<{ title: string }>("select title from subtasks where task_id = $1 order by position, id", [id]);
  await ctx.q("update tasks set recurrence = null where id = $1", [id]);
  return createTask(ctx, {
    title: task.title, description: task.description, dueDate: due, dueTime: task.due_time,
    priority: task.priority, category: task.category, tags: task.tags,
    estimateMinutes: task.estimate_minutes, recurrence: rule, subtasks: subtasks.map((s) => s.title),
  });
}

export async function duplicateTask(ctx: Ctx, id: string) {
  const { task, subtasks } = await getTaskDetail(ctx, id);
  return createTask(ctx, {
    title: `${task.title.slice(0, 193)} (copy)`, description: task.description, dueDate: task.due_date,
    dueTime: task.due_time, priority: task.priority, category: task.category, tags: task.tags,
    estimateMinutes: task.estimate_minutes, recurrence: task.recurrence,
    subtasks: subtasks.map((s) => s.title), dependsOn: task.depends_on,
  });
}

export async function deleteTask(ctx: Ctx, id: string) {
  const rows = await ctx.q("delete from tasks where id = $1 returning id", [id]);
  if (!rows.length) throw notFound("Task");
}

export async function addSubtask(ctx: Ctx, taskId: string, title: string) {
  await getTask(ctx, taskId);
  await ctx.q(
    `insert into subtasks (user_id, task_id, title, position)
     values ($1, $2::uuid, $3, (select coalesce(max(position), -1) + 1 from subtasks where task_id = $2::uuid))`,
    [ctx.userId, taskId, title]);
}

export async function updateSubtask(ctx: Ctx, id: string, done: boolean) {
  const rows = await ctx.q("update subtasks set done = $2 where id = $1 returning id", [id, done]);
  if (!rows.length) throw notFound("Subtask");
}

export async function deleteSubtask(ctx: Ctx, id: string) {
  const rows = await ctx.q("delete from subtasks where id = $1 returning id", [id]);
  if (!rows.length) throw notFound("Subtask");
}
