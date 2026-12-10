import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { plan, reschedule, type Block, type PlanInput, type SchedulerPrefs, type SchedulerTask } from "../../src/lib/domain/scheduler.ts";

const prefs: SchedulerPrefs = {
  workDays: [1, 2, 3, 4, 5], workStart: "09:00", workEnd: "17:00", wakeTime: "07:00", sleepTime: "23:00",
  focusMinutes: 50, breakMinutes: 10, planningStyle: "balanced",
};
const day = "2026-12-08"; // Tuesday
const at = (time: string, date = day) => new Date(`${date}T${time}:00Z`);
const task = (id: string, over: Partial<SchedulerTask> = {}): SchedulerTask =>
  ({ id, title: id, priority: 2, dueDate: null, dueTime: null, minutes: 30, dependsOn: [], ...over });
const input = (over: Partial<PlanInput> = {}): PlanInput =>
  ({ days: [day], timeZone: "UTC", now: at("06:00"), prefs, busy: [], tasks: [], ...over });

function assertNoOverlap(blocks: Block[]) {
  const sorted = [...blocks].sort((a, b) => a.start.getTime() - b.start.getTime());
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].start >= sorted[i - 1].end, "blocks overlap");
}
const taskBlocks = (blocks: Block[], id: string) => blocks.filter((b) => b.taskId === id);
const minutes = (blocks: Block[]) => blocks.reduce((s, b) => s + (b.end.getTime() - b.start.getTime()) / 60_000, 0);

describe("plan", () => {
  it("splits long tasks into focus blocks with breaks", () => {
    const out = plan(input({ tasks: [task("big", { minutes: 120 })] }));
    assert.deepEqual(out.blocks.map((b) => b.kind), ["task", "break", "task", "break", "task"]);
    assert.equal(minutes(taskBlocks(out.blocks, "big")), 120);
    assert.equal(out.blocks[0].start.toISOString(), at("09:00").toISOString());
  });
  it("schedules around commitments without overlaps and inside working hours", () => {
    const busy = [{ start: at("09:30"), end: at("11:00"), title: "Class" }, { start: at("13:00"), end: at("14:00"), title: "Lunch" }];
    const out = plan(input({ busy, tasks: [task("a", { minutes: 100 }), task("b", { minutes: 90 })] }));
    assertNoOverlap([...out.blocks, ...busy.map((b) => ({ ...b, taskId: null, kind: "break" as const, title: b.title }))]);
    assert.ok(out.blocks.every((b) => b.start >= at("09:00") && b.end <= at("17:00")));
    assert.equal(out.unscheduled.length, 0);
  });
  it("puts urgent work first and honours the planning style", () => {
    const tasks = [task("later", { priority: 4 }), task("today", { priority: 2, dueDate: day })];
    assert.equal(plan(input({ tasks })).blocks[0].taskId, "today");
    assert.equal(plan(input({ tasks, prefs: { ...prefs, planningStyle: "priority" } })).blocks[0].taskId, "later");
  });
  it("never starts a task before its prerequisite finishes", () => {
    const out = plan(input({ tasks: [task("report", { priority: 4, dependsOn: ["research"] }), task("research", { priority: 1, minutes: 80 })] }));
    assert.ok(taskBlocks(out.blocks, "report")[0].start >= taskBlocks(out.blocks, "research").at(-1)!.end);
  });
  it("explains what did not fit and flags deadlines", () => {
    const out = plan(input({ tasks: [task("huge", { minutes: 600, dueDate: day }), task("blocked", { dependsOn: ["huge"] })] }));
    assert.deepEqual(out.unscheduled.map((u) => u.taskId), ["huge", "blocked"]);
    assert.match(out.unscheduled[1].reason, /prerequisite/);
    assert.ok(out.warnings.some((w) => w.includes("huge")));
  });
  it("does not plan in the past", () => {
    const out = plan(input({ now: at("14:02"), tasks: [task("a")] }));
    assert.equal(out.blocks[0].start.toISOString(), at("14:05").toISOString());
  });
  it("skips non-working days unless asked", () => {
    const saturday = { days: ["2026-12-12"], tasks: [task("a")] };
    assert.equal(plan(input(saturday)).blocks.length, 0);
    assert.equal(plan(input({ ...saturday, includeNonWorkDays: true })).blocks.length, 1);
  });
  it("spreads work over a week and is deterministic", () => {
    const week = input({ days: [day, "2026-12-09"], tasks: [task("big", { minutes: 600 }), task("b"), task("c")] });
    const out = plan(week);
    assert.equal(out.unscheduled.length, 0);
    assert.deepEqual(plan(week), out);
  });
  it("uses the user's time zone for the working window", () => {
    const out = plan(input({ timeZone: "Asia/Kolkata", now: new Date("2026-12-07T20:00:00Z"), tasks: [task("a")] }));
    assert.equal(out.blocks[0].start.toISOString(), "2026-12-08T03:30:00.000Z");
  });
});

describe("reschedule", () => {
  const block = (id: string, start: string, end: string): Block => ({ taskId: id, kind: "task", title: id, start: at(start), end: at(end) });
  const base = { days: [day], timeZone: "UTC", prefs, tasks: [task("a"), task("b"), task("c")], doneTaskIds: new Set<string>() };

  it("moves only missed work and keeps the rest", () => {
    const blocks = [block("a", "09:00", "09:30"), block("b", "14:00", "14:30")];
    const out = reschedule({ ...base, now: at("11:00"), busy: [], blocks });
    assert.equal(out.changes.length, 1);
    assert.equal(out.changes[0].title, "a");
    assert.match(out.changes[0].reason, /passed/);
    assert.ok(out.blocks.some((b) => b.taskId === "b" && b.start.getTime() === at("14:00").getTime()));
    assert.ok(out.changes[0].to! >= at("11:00"));
    assertNoOverlap(out.blocks);
  });
  it("moves blocks that now collide with a commitment", () => {
    const out = reschedule({ ...base, now: at("08:00"), busy: [{ start: at("14:00"), end: at("15:00"), title: "Dentist" }], blocks: [block("b", "14:00", "14:30")] });
    assert.match(out.changes[0].reason, /Dentist/);
    assert.ok(out.blocks[0].end <= at("14:00") || out.blocks[0].start >= at("15:00"));
  });
  it("proposes nothing when the plan is still valid or the work is done", () => {
    const out = reschedule({ ...base, now: at("11:00"), busy: [], blocks: [block("a", "09:00", "09:30")], doneTaskIds: new Set(["a"]) });
    assert.equal(out.changes.length, 0);
  });
});
