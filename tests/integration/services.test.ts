// Runs the real services against real Postgres (PGlite) with RLS enforced.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createUser, testDb } from "./helpers.ts";
import { migrate, type Db } from "../../src/lib/db/core.ts";
import { taskCreate, taskQuery, eventInput, habitInput } from "../../src/lib/schemas.ts";
import * as tasks from "../../src/lib/services/tasks.ts";
import * as events from "../../src/lib/services/events.ts";
import * as planner from "../../src/lib/services/planner.ts";
import * as focus from "../../src/lib/services/focus.ts";
import * as habits from "../../src/lib/services/habits.ts";
import * as account from "../../src/lib/services/account.ts";
import { generateReminders, listNotifications, markRead } from "../../src/lib/services/notifications.ts";
import { analytics } from "../../src/lib/services/analytics.ts";
import { dashboard } from "../../src/lib/services/dashboard.ts";
import { elapsedSeconds, remainingSeconds } from "../../src/lib/domain/timer.ts";

let db: Db;
let alice: Awaited<ReturnType<typeof createUser>>;
let bob: Awaited<ReturnType<typeof createUser>>;
// A fixed Tuesday morning; services take `now` as a parameter.
const NOW = new Date("2026-12-08T07:00:00Z");
const newTask = (v: object) => taskCreate.parse(v);
const list = (v: object = {}) => taskQuery.parse(v);

before(async () => {
  db = await testDb();
  alice = await createUser(db, "alice@example.test", NOW);
  bob = await createUser(db, "bob@example.test", NOW);
});
after(() => db.close());

describe("migrations", () => {
  it("are idempotent", async () => {
    assert.deepEqual(await migrate(db, process.cwd(), true), []);
  });
  it("enable RLS on every table in public", async () => {
    const open = await db.asSystem((q) => q("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity"));
    assert.deepEqual(open, []);
  });
});

describe("tasks", () => {
  it("creates, filters, searches, updates and records history", async () => {
    await alice.as(async (ctx) => {
      const t = await tasks.createTask(ctx, newTask({ title: "Write 50% report", dueDate: "2026-12-08", priority: 4, tags: ["work", "q4"], category: "Work", subtasks: ["Outline", "Draft"] }));
      assert.equal(t.subtask_total, 2);
      assert.deepEqual(t.tags, ["work", "q4"]);
      await tasks.createTask(ctx, newTask({ title: "Old thing", dueDate: "2026-12-01" }));
      assert.equal((await tasks.listTasks(ctx, list({ view: "today" }))).total, 1);
      assert.equal((await tasks.listTasks(ctx, list({ view: "overdue" }))).total, 1);
      assert.equal((await tasks.listTasks(ctx, list({ q: "50%" }))).total, 1);
      assert.equal((await tasks.listTasks(ctx, list({ q: "q4" }))).total, 1);
      assert.equal((await tasks.listTasks(ctx, list({ priority: "4", category: "Work" }))).total, 1);
      await tasks.updateTask(ctx, t.id, { title: "Write report", status: "done" });
      assert.equal((await tasks.listTasks(ctx, list({ view: "completed" }))).total, 1);
      await tasks.updateTask(ctx, t.id, { status: "todo" });
      const detail = await tasks.getTaskDetail(ctx, t.id);
      assert.equal(detail.task.completed_at, null);
      assert.deepEqual(detail.history.map((h) => h.action), ["reopened", "completed", "created"]);
      const copy = await tasks.duplicateTask(ctx, t.id);
      assert.equal(copy.subtask_total, 2);
      await tasks.updateTask(ctx, copy.id, { archived: true });
      assert.equal((await tasks.listTasks(ctx, list({ view: "archived" }))).total, 1);
      await tasks.deleteTask(ctx, copy.id);
    });
  });
  it("creates exactly one next instance of a recurring task", async () => {
    await alice.as(async (ctx) => {
      const t = await tasks.createTask(ctx, newTask({ title: "Water plants", dueDate: "2026-12-08", recurrence: "weekly" }));
      const { next } = await tasks.updateTask(ctx, t.id, { status: "done" });
      assert.equal(next?.due_date, "2026-12-15");
      await tasks.updateTask(ctx, t.id, { status: "todo" });
      assert.equal((await tasks.updateTask(ctx, t.id, { status: "done" })).next, null);
      await tasks.deleteTask(ctx, t.id);
      await tasks.deleteTask(ctx, next!.id);
    });
  });
  it("rejects dependency loops", async () => {
    await alice.as(async (ctx) => {
      const a = await tasks.createTask(ctx, newTask({ title: "A" }));
      const b = await tasks.createTask(ctx, newTask({ title: "B", dependsOn: [a.id] }));
      assert.equal(b.blocked, true);
      await assert.rejects(tasks.updateTask(ctx, a.id, { dependsOn: [b.id] }), /loop/);
    });
  });
});

describe("isolation between users", () => {
  let aliceTask = "";
  before(async () => {
    aliceTask = (await alice.as((ctx) => tasks.createTask(ctx, newTask({ title: "Secret plan" })))).id;
  });

  it("hides, and protects from changes, another user's records", async () => {
    await bob.as(async (ctx) => {
      assert.equal((await tasks.listTasks(ctx, list())).total, 0);
      await assert.rejects(tasks.getTask(ctx, aliceTask), /not found/);
      await assert.rejects(tasks.deleteTask(ctx, aliceTask), /not found/);
      assert.deepEqual(await ctx.q("update tasks set title = 'x' returning id"), []);
      const dump = await account.exportData(ctx, "bob@example.test");
      assert.deepEqual(dump.tasks, []);
      assert.equal((dump.profiles as unknown[]).length, 1);
    });
  });
  it("stops rows that point at another user's task", async () => {
    // Each attempt needs its own transaction: a failed statement aborts it.
    await assert.rejects(bob.as((ctx) => ctx.q("insert into subtasks (user_id, task_id, title) values ($1, $2, 'x')", [bob.id, aliceTask])), /foreign key/);
    await assert.rejects(bob.as((ctx) => focus.startSession(ctx, { taskId: aliceTask, kind: "focus", minutes: 25, requestId: crypto.randomUUID() })), /not found/);
    await assert.rejects(bob.as((ctx) => ctx.q("insert into tasks (user_id, title) values ($1, 'planted')", [alice.id])), /row-level security/);
  });
  it("keeps server-only tables out of reach", async () => {
    await assert.rejects(bob.as((ctx) => ctx.q("select * from rate_limits")), /permission denied/);
    await assert.rejects(bob.as((ctx) => ctx.q("select * from local_auth.credentials")), /permission denied/);
    await assert.rejects(bob.as((ctx) => ctx.q("delete from audit_logs")), /permission denied/);
  });
});

describe("planning", () => {
  let user: Awaited<ReturnType<typeof createUser>>;
  before(async () => { user = await createUser(db, "plan@example.test", NOW); });

  it("proposes without saving, then saves, edits and undoes", async () => {
    await user.as(async (ctx) => {
      await tasks.createTask(ctx, newTask({ title: "Study", estimateMinutes: 90, priority: 3 }));
      await events.createEvent(ctx, eventInput.parse({ title: "Meeting", startsAt: "2026-12-08T09:00:00Z", endsAt: "2026-12-08T10:00:00Z" }));
      const proposal = await planner.proposeSchedule(ctx, { day: "2026-12-08", span: 1, includeNonWorkDays: false });
      assert.equal((await planner.getSchedule(ctx, "2026-12-08")).blocks.length, 0);
      assert.equal(proposal.schedules[0].blocks[0].start, "2026-12-08T10:00:00.000Z");

      await planner.saveSchedule(ctx, { schedules: proposal.schedules, reason: "generated" });
      const first = await planner.getSchedule(ctx, "2026-12-08");
      assert.equal(first.blocks.length, proposal.schedules[0].blocks.length);

      const moved = proposal.schedules[0].blocks.slice(0, 1).map((b) => ({ ...b, start: "2026-12-08T15:00:00Z", end: "2026-12-08T15:30:00Z" }));
      await planner.saveSchedule(ctx, { schedules: [{ day: "2026-12-08", blocks: moved }], reason: "edited" });
      assert.equal((await planner.getSchedule(ctx, "2026-12-08")).blocks.length, 1);
      await planner.undoSchedule(ctx, "2026-12-08");
      assert.equal((await planner.getSchedule(ctx, "2026-12-08")).blocks.length, first.blocks.length);
    });
  });
  it("rejects overlapping blocks", async () => {
    await assert.rejects(user.as(async (ctx) => {
      const [t] = (await tasks.listTasks(ctx, list())).tasks;
      const b = { taskId: t.id, kind: "task" as const, title: "x", start: "2026-12-08T11:00:00Z", end: "2026-12-08T12:00:00Z" };
      await planner.saveSchedule(ctx, { schedules: [{ day: "2026-12-08", blocks: [b, b] }], reason: "edited" });
    }), /overlaps/);
  });
  it("suggests moving missed work without applying it", async () => {
    const later = new Date("2026-12-08T13:00:00Z");
    await user.as(async (ctx) => {
      const before = (await planner.getSchedule(ctx, "2026-12-08")).blocks.length;
      const suggestion = await planner.proposeReschedule(ctx, "2026-12-08");
      assert.ok(suggestion.changes.length > 0);
      assert.ok(suggestion.changes.every((c) => c.to === null || new Date(c.to) >= later));
      assert.equal((await planner.getSchedule(ctx, "2026-12-08")).blocks.length, before);
    }, later);
  });
});

describe("focus sessions", () => {
  it("is idempotent, allows one active session and survives retries", async () => {
    const requestId = crypto.randomUUID();
    const first = await alice.as((ctx) => focus.startSession(ctx, { taskId: null, kind: "focus", minutes: 25, requestId }));
    const again = await alice.as((ctx) => focus.startSession(ctx, { taskId: null, kind: "focus", minutes: 25, requestId }));
    assert.equal(first.id, again.id);
    await assert.rejects(alice.as((ctx) => focus.startSession(ctx, { taskId: null, kind: "focus", minutes: 25, requestId: crypto.randomUUID() })), /already active/);

    const act = (a: Parameters<typeof focus.actOnSession>[2]) => alice.as((ctx) => focus.actOnSession(ctx, first.id, a));
    assert.equal((await act("pause")).status, "paused");
    assert.equal((await act("pause")).status, "paused");
    assert.equal((await act("resume")).status, "running");
    const reset = await act("reset");
    assert.equal(reset.paused_seconds, 0);
    assert.equal(reset.status, "paused", "reset stops the countdown until the user starts it again");
    assert.equal((await act("resume")).status, "running");
    // Some time must have been focused for the session to count as completed (see consistency.test.ts for 0s).
    await alice.as((ctx) => ctx.q("update focus_sessions set started_at = clock_timestamp() - interval '5 seconds' where id = $1", [first.id]));
    const done = await act("complete");
    assert.equal(done.status, "completed");
    assert.ok(done.duration_seconds! >= 5);
    assert.equal((await act("cancel")).status, "completed");
  });
  it("reset stops the countdown at the full planned length and records nothing", async () => {
    const s = await alice.as((ctx) => focus.startSession(ctx, { taskId: null, kind: "focus", minutes: 25, requestId: crypto.randomUUID() }));
    // Ten minutes of focus, then reset.
    await alice.as((ctx) => ctx.q("update focus_sessions set started_at = clock_timestamp() - interval '10 minutes' where id = $1", [s.id]));
    const reset = await alice.as((ctx) => focus.actOnSession(ctx, s.id, "reset"));
    assert.equal(reset.status, "paused", "the countdown is stopped");
    assert.equal(reset.planned_seconds, 1500, "the configured length is kept");
    const later = new Date(Date.parse(reset.paused_at!) + 60_000);
    assert.equal(remainingSeconds(reset, later), 1500, "no time passes while it waits");
    assert.equal(elapsedSeconds(reset, later), 0);
    const [{ finished }] = await alice.as((ctx) => ctx.q<{ finished: number }>("select count(*)::int as finished from focus_sessions where id = $1 and status in ('completed', 'cancelled')", [s.id]));
    assert.equal(finished, 0, "reset never completes or cancels the session");

    // Completing straight after a reset has nothing to record, so it is never stored as a completed session.
    const done = await alice.as((ctx) => focus.actOnSession(ctx, s.id, "complete"));
    assert.equal(done.status, "cancelled");
    assert.equal(done.duration_seconds, 0);
  });

  it("pause keeps the remaining time, resume continues from it, complete records the active time", async () => {
    const s = await alice.as((ctx) => focus.startSession(ctx, { taskId: null, kind: "focus", minutes: 25, requestId: crypto.randomUUID() }));
    await alice.as((ctx) => ctx.q("update focus_sessions set started_at = clock_timestamp() - interval '90 seconds' where id = $1", [s.id]));
    const paused = await alice.as((ctx) => focus.actOnSession(ctx, s.id, "pause"));
    const left = remainingSeconds(paused, new Date());
    assert.ok(left <= 1410 && left >= 1405, `about 23.5 minutes left, got ${left}`);
    // Time spent paused does not count.
    await alice.as((ctx) => ctx.q("update focus_sessions set paused_at = paused_at - interval '5 minutes', started_at = started_at - interval '5 minutes' where id = $1", [s.id]));
    const resumed = await alice.as((ctx) => focus.actOnSession(ctx, s.id, "resume"));
    assert.equal(resumed.status, "running");
    assert.ok(Math.abs(remainingSeconds(resumed, new Date()) - left) <= 2, "resumes from the preserved remaining time");
    const done = await alice.as((ctx) => focus.actOnSession(ctx, s.id, "complete"));
    assert.equal(done.status, "completed");
    assert.ok(done.duration_seconds! >= 90 && done.duration_seconds! < 100, `records active time only, got ${done.duration_seconds}`);
  });

  it("cancel stops the session, never marks it completed, and keeps it in history", async () => {
    const s = await alice.as((ctx) => focus.startSession(ctx, { taskId: null, kind: "focus", minutes: 25, requestId: crypto.randomUUID() }));
    await alice.as((ctx) => ctx.q("update focus_sessions set started_at = clock_timestamp() - interval '2 minutes' where id = $1", [s.id]));
    const cancelled = await alice.as((ctx) => focus.actOnSession(ctx, s.id, "cancel"));
    assert.equal(cancelled.status, "cancelled");
    assert.equal((await alice.as((ctx) => focus.actOnSession(ctx, s.id, "complete"))).status, "cancelled", "a cancelled session cannot be completed later");
    assert.equal((await alice.as((ctx) => focus.activeSession(ctx))).session, null);
    assert.ok((await alice.as((ctx) => focus.recentSessions(ctx))).some((r) => r.id === s.id && r.status === "cancelled"));
  });

  it("another user cannot act on a session", async () => {
    const s = await alice.as((ctx) => focus.startSession(ctx, { taskId: null, kind: "focus", minutes: 25, requestId: crypto.randomUUID() }));
    await assert.rejects(bob.as((ctx) => focus.actOnSession(ctx, s.id, "cancel")), /not found/);
    assert.equal((await alice.as((ctx) => focus.activeSession(ctx))).session?.status, "running");
    await alice.as((ctx) => focus.actOnSession(ctx, s.id, "cancel"));
  });

  it("auto-completes an expired session and caps its duration", async () => {
    const s = await alice.as((ctx) => focus.startSession(ctx, { taskId: null, kind: "focus", minutes: 1, requestId: crypto.randomUUID() }));
    await db.asSystem((q) => q("update focus_sessions set started_at = now() - interval '3 hours' where id = $1", [s.id]));
    assert.equal((await alice.as((ctx) => focus.activeSession(ctx))).session, null);
    const [row] = await alice.as((ctx) => ctx.q<{ status: string; duration_seconds: number }>("select status, duration_seconds from focus_sessions where id = $1", [s.id]));
    assert.deepEqual([row.status, row.duration_seconds], ["completed", 60]);
  });
});

describe("habits, reminders and analytics", () => {
  let user: Awaited<ReturnType<typeof createUser>>;
  before(async () => { user = await createUser(db, "habit@example.test", NOW); });

  it("tracks check-ins and refuses future days", async () => {
    await user.as(async (ctx) => {
      const { id } = await habits.createHabit(ctx, habitInput.parse({ name: "Read", reminderTime: "06:00" }));
      await habits.logHabit(ctx, id, "2026-12-07", true);
      await habits.logHabit(ctx, id, "2026-12-07", true);
      assert.equal((await habits.listHabits(ctx)).habits[0].stats.current, 1);
      await assert.rejects(habits.logHabit(ctx, id, "2026-12-09", true), /future/);
    });
  });
  it("creates each reminder once and respects preferences", async () => {
    await user.as(async (ctx) => {
      await tasks.createTask(ctx, newTask({ title: "Late", dueDate: "2026-12-07" }));
      await tasks.createTask(ctx, newTask({ title: "Soon", dueDate: "2026-12-08", dueTime: "07:30" }));
      await generateReminders(ctx);
      await generateReminders(ctx);
      const n = await listNotifications(ctx);
      assert.deepEqual(n.items.map((i) => i.type).sort(), ["habit", "overdue", "task"]);
      await markRead(ctx, null);
      assert.equal((await listNotifications(ctx)).unread, 0);
      await account.updatePreferences(ctx, { notifyOverdue: false });
      await tasks.createTask(ctx, newTask({ title: "Also late", dueDate: "2026-12-06" }));
      await generateReminders(ctx);
      assert.equal((await listNotifications(ctx)).items.length, 3);
    });
  });
  it("separates missing data from zero", async () => {
    const report = await user.as((ctx) => analytics(ctx, 7));
    assert.equal(report.series.length, 7);
    assert.equal(report.series[0].completed, null);
    assert.equal(report.series.at(-1)!.completed, 0);
  });
  it("builds a dashboard only from stored data", async () => {
    const view = await user.as((ctx) => dashboard(ctx));
    assert.equal(view.counts.pending, 3);
    assert.equal(view.counts.overdue, 2);
    assert.ok(view.briefing.length > 0);
  });
});

describe("account", () => {
  it("normalises blocked sites and prevents duplicates", async () => {
    await alice.as((ctx) => account.addSite(ctx, { domain: "https://www.reddit.com/r/x", listName: "Default" }));
    await assert.rejects(alice.as((ctx) => account.addSite(ctx, { domain: "reddit.com", listName: "Default" })), /already/);
    assert.deepEqual((await alice.as((ctx) => account.listSites(ctx))).map((s) => s.domain), ["reddit.com"]);
  });
  it("turns onboarding commitments into recurring events", async () => {
    await bob.as(async (ctx) => {
      await account.completeOnboarding(ctx, { profile: { timezone: "Asia/Kolkata" }, preferences: { workDays: [1, 2] }, commitments: [{ title: "Gym", start: "18:00", end: "19:00", days: "daily" }] });
      const view = await events.agenda(ctx, "2026-12-09", "2026-12-10");
      assert.equal(view.events.length, 2);
      assert.equal(view.events[0].starts_at, "2026-12-09T12:30:00.000Z");
    });
  });
  it("cascades account deletion", async () => {
    const doomed = await createUser(db, "bye@example.test", NOW);
    await doomed.as((ctx) => tasks.createTask(ctx, newTask({ title: "x", subtasks: ["y"] })));
    await db.asSystem((q) => q("delete from auth.users where id = $1", [doomed.id]));
    const [{ n }] = await db.asSystem((q) => q<{ n: number }>("select count(*)::int as n from tasks where user_id = $1", [doomed.id]));
    assert.equal(n, 0);
  });
});
