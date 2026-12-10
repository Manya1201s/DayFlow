// Deterministic scheduling engine. Given the same inputs it always produces the
// same timetable; no AI is involved in any time calculation.
import { atMinutes, diffDays, toMinutes, weekday, zoned } from "./time.ts";

const MIN = 60_000;
const MIN_CHUNK = 15;
const STEP = 5;

export type PlanningStyle = "balanced" | "deadline" | "priority" | "quick-wins";

export interface SchedulerPrefs {
  workDays: number[];
  workStart: string;
  workEnd: string;
  wakeTime: string;
  sleepTime: string;
  focusMinutes: number;
  breakMinutes: number;
  planningStyle: PlanningStyle;
}

export interface SchedulerTask {
  id: string;
  title: string;
  priority: number; // 1 low .. 4 urgent
  dueDate: string | null;
  dueTime: string | null;
  minutes: number;
  /** Ids of unfinished tasks that must be completed first. */
  dependsOn: string[];
}

export interface Interval { start: Date; end: Date; title?: string }

export interface Block {
  taskId: string | null;
  kind: "task" | "break";
  title: string;
  start: Date;
  end: Date;
}

export interface Unscheduled { taskId: string; title: string; minutes: number; reason: string }

export interface Plan {
  blocks: Block[];
  unscheduled: Unscheduled[];
  warnings: string[];
  free: Interval[];
}

export interface PlanInput {
  days: string[];
  timeZone: string;
  now: Date;
  prefs: SchedulerPrefs;
  busy: Interval[];
  tasks: SchedulerTask[];
  includeNonWorkDays?: boolean;
}

/** The working window of a day, limited to waking hours. */
export function dayWindow(day: string, prefs: SchedulerPrefs, timeZone: string): Interval | null {
  const wake = toMinutes(prefs.wakeTime);
  let sleep = toMinutes(prefs.sleepTime);
  if (sleep <= wake) sleep = 24 * 60; // bedtime after midnight
  const workStart = toMinutes(prefs.workStart);
  let workEnd = toMinutes(prefs.workEnd);
  if (workEnd <= workStart) workEnd = 24 * 60;
  const start = Math.max(wake, workStart);
  const end = Math.min(sleep, workEnd);
  if (end <= start) return null;
  return { start: atMinutes(day, start, timeZone), end: atMinutes(day, end, timeZone) };
}

export function subtract(window: Interval, busy: Interval[]): Interval[] {
  let free: Interval[] = [window];
  for (const b of busy) {
    free = free.flatMap((slot) => {
      if (b.end <= slot.start || b.start >= slot.end) return [slot];
      const parts: Interval[] = [];
      if (b.start > slot.start) parts.push({ start: slot.start, end: b.start });
      if (b.end < slot.end) parts.push({ start: b.end, end: slot.end });
      return parts;
    });
  }
  return free;
}

const roundUp = (d: Date) => new Date(Math.ceil(d.getTime() / (STEP * MIN)) * STEP * MIN);

export function freeSlots(input: Omit<PlanInput, "tasks">): Interval[] {
  const earliest = roundUp(input.now);
  return input.days.flatMap((day) => {
    if (!input.includeNonWorkDays && !input.prefs.workDays.includes(weekday(day))) return [];
    const window = dayWindow(day, input.prefs, input.timeZone);
    if (!window || window.end <= earliest) return [];
    if (window.start < earliest) window.start = earliest;
    return subtract(window, input.busy).filter((s) => s.end.getTime() - s.start.getTime() >= STEP * MIN);
  });
}

export function score(task: SchedulerTask, todayDate: string, style: PlanningStyle): number {
  let urgency = 0;
  if (task.dueDate) {
    const left = diffDays(todayDate, task.dueDate);
    urgency = left < 0 ? 100 : left === 0 ? 80 : left <= 2 ? 50 : left <= 7 ? 25 : 5;
  }
  if (style === "deadline") return urgency * 2 + task.priority * 5;
  if (style === "priority") return task.priority * 40 + urgency / 2;
  if (style === "quick-wins") return task.priority * 10 + urgency / 2 - task.minutes / 5;
  return urgency + task.priority * 15;
}

export function plan(input: PlanInput): Plan {
  const { prefs, timeZone } = input;
  const todayDate = zoned(input.now, timeZone).date;
  const slots = freeSlots(input);
  const ranked = [...input.tasks].sort((a, b) =>
    score(b, todayDate, prefs.planningStyle) - score(a, todayDate, prefs.planningStyle)
    || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999")
    || a.id.localeCompare(b.id));

  const remaining = new Map(ranked.map((t) => [t.id, t.minutes]));
  const finishedAt = new Map<string, number>();
  const known = new Set(ranked.map((t) => t.id));
  const blocks: Block[] = [];

  const ready = (task: SchedulerTask, at: number) =>
    task.dependsOn.every((id) => known.has(id) && (finishedAt.get(id) ?? Infinity) <= at);

  for (const slot of slots) {
    let cursor = slot.start.getTime();
    const end = slot.end.getTime();
    while (cursor < end) {
      const room = Math.floor((end - cursor) / MIN);
      const task = ranked.find((t) => {
        const left = remaining.get(t.id)!;
        return left > 0 && room >= Math.min(MIN_CHUNK, left) && ready(t, cursor);
      });
      if (!task) break;
      const left = remaining.get(task.id)!;
      const length = Math.min(left, prefs.focusMinutes, room);
      const blockEnd = cursor + length * MIN;
      blocks.push({ taskId: task.id, kind: "task", title: task.title, start: new Date(cursor), end: new Date(blockEnd) });
      remaining.set(task.id, left - length);
      if (left === length) finishedAt.set(task.id, blockEnd);
      cursor = blockEnd;

      const moreWork = [...remaining.values()].some((v) => v > 0);
      const breakEnd = cursor + prefs.breakMinutes * MIN;
      if (moreWork && prefs.breakMinutes > 0 && breakEnd + MIN_CHUNK * MIN <= end) {
        blocks.push({ taskId: null, kind: "break", title: "Break", start: new Date(cursor), end: new Date(breakEnd) });
        cursor = breakEnd;
      }
    }
  }
  // A break with no work after it is noise.
  while (blocks.at(-1)?.kind === "break") blocks.pop();

  const unscheduled: Unscheduled[] = [];
  const warnings: string[] = [];
  for (const task of ranked) {
    const left = remaining.get(task.id)!;
    if (left > 0) {
      const blocked = task.dependsOn.some((id) => !finishedAt.has(id));
      unscheduled.push({
        taskId: task.id, title: task.title, minutes: left,
        reason: blocked
          ? "Waiting on a prerequisite task that does not fit in this period"
          : slots.length === 0
            ? "No free working time in this period"
            : "Not enough free time in this period",
      });
    }
    if (!task.dueDate) continue;
    const deadline = atMinutes(task.dueDate, task.dueTime ? toMinutes(task.dueTime) : 24 * 60, timeZone);
    const last = blocks.filter((b) => b.taskId === task.id).at(-1);
    if (deadline <= input.now) warnings.push(`"${task.title}" is already past its deadline.`);
    else if (last && last.end > deadline) warnings.push(`"${task.title}" is planned to finish after its deadline.`);
    else if (left > 0 && deadline <= atMinutes(input.days.at(-1)!, 24 * 60, timeZone)) warnings.push(`"${task.title}" may miss its deadline: it does not fully fit.`);
  }

  return { blocks, unscheduled, warnings, free: subtractAll(slots, blocks) };
}

function subtractAll(slots: Interval[], blocks: Block[]): Interval[] {
  return slots.flatMap((s) => subtract(s, blocks)).filter((s) => s.end.getTime() - s.start.getTime() >= MIN_CHUNK * MIN);
}

export const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;

export interface Change { title: string; from: Date; to: Date | null; reason: string }

/**
 * Replans only the work that was missed or now collides with a commitment.
 * Unaffected blocks stay where they are.
 */
export function reschedule(
  input: Omit<PlanInput, "tasks"> & { blocks: Block[]; tasks: SchedulerTask[]; doneTaskIds: Set<string> },
): { blocks: Block[]; changes: Change[]; unscheduled: Unscheduled[] } {
  const kept: Block[] = [];
  const affected: { block: Block; reason: string }[] = [];
  for (const block of input.blocks) {
    const done = block.taskId !== null && input.doneTaskIds.has(block.taskId);
    const conflict = block.end > input.now && input.busy.find((b) => overlaps(block, b));
    if (block.kind === "break") {
      if (!conflict) kept.push(block);
    } else if (done) {
      kept.push(block);
    } else if (block.end <= input.now) {
      affected.push({ block, reason: "The planned time passed and the task is not finished" });
    } else if (conflict) {
      affected.push({ block, reason: `Conflicts with ${conflict.title ? `"${conflict.title}"` : "a commitment"}` });
    } else {
      kept.push(block);
    }
  }
  if (affected.length === 0) return { blocks: input.blocks, changes: [], unscheduled: [] };

  const minutes = new Map<string, number>();
  for (const { block } of affected) {
    minutes.set(block.taskId!, (minutes.get(block.taskId!) ?? 0) + (block.end.getTime() - block.start.getTime()) / MIN);
  }
  const tasks = input.tasks
    .filter((t) => minutes.has(t.id))
    .map((t) => ({ ...t, minutes: minutes.get(t.id)!, dependsOn: t.dependsOn.filter((id) => minutes.has(id)) }));
  const next = plan({ ...input, tasks, busy: [...input.busy, ...kept.filter((b) => b.end > input.now)] });

  const used = new Set<Block>();
  const changes = affected.map(({ block, reason }) => {
    const moved = next.blocks.find((b) => b.taskId === block.taskId && !used.has(b));
    if (moved) used.add(moved);
    return { title: block.title, from: block.start, to: moved?.start ?? null, reason };
  });
  const blocks = [...kept, ...next.blocks].sort((a, b) => a.start.getTime() - b.start.getTime());
  return { blocks, changes, unscheduled: next.unscheduled };
}
