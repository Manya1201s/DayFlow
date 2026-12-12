// Dashboard, Focus and Analytics must agree: same definitions, same local-day boundaries.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createUser, testDb } from "./helpers.ts";
import type { Db } from "../../src/lib/db/core.ts";
import { taskCreate } from "../../src/lib/schemas.ts";
import * as tasks from "../../src/lib/services/tasks.ts";
import * as focus from "../../src/lib/services/focus.ts";
import { analytics } from "../../src/lib/services/analytics.ts";
import { dashboard } from "../../src/lib/services/dashboard.ts";
import type { Ctx } from "../../src/lib/services/common.ts";

let db: Db;
// 12:30 on Tue 8 Dec in Asia/Kolkata (UTC+5:30). Local midnight is 2026-12-07T18:30Z.
const NOW = new Date("2026-12-08T07:00:00Z");
const newTask = (v: object) => taskCreate.parse(v);

before(async () => { db = await testDb(); });
after(() => db.close());

async function kolkataUser(email: string) {
  const user = await createUser(db, email, NOW);
  await db.asSystem((q) => q("update profiles set timezone = 'Asia/Kolkata' where user_id = $1", [user.id]));
  return user;
}

const session = (ctx: Ctx, startedAt: string, status: string, seconds: number | null, kind = "focus") =>
  ctx.q(`insert into focus_sessions (user_id, kind, planned_seconds, status, started_at, ended_at, duration_seconds, request_id)
         values ($1, $2, 1500, $3, $4::timestamptz, $4::timestamptz, $5, gen_random_uuid())`, [ctx.userId, kind, status, startedAt, seconds]);

describe("dashboard progress", () => {
  it("is finished / (finished + due today + overdue) and reports tasks outside that list", async () => {
    const user = await kolkataUser("progress@example.test");
    await user.as(async (ctx) => {
      // The recorded scenario: 1 completed, 2 open without a due date.
      const done = await tasks.createTask(ctx, newTask({ title: "Done today" }));
      await ctx.q("update tasks set status = 'done', completed_at = $2 where id = $1", [done.id, "2026-12-08T05:00:00Z"]);
      await tasks.createTask(ctx, newTask({ title: "Someday A" }));
      await tasks.createTask(ctx, newTask({ title: "Someday B" }));
      let view = await dashboard(ctx);
      assert.equal(view.counts.completed, 1);
      assert.equal(view.counts.pending, 2);
      assert.equal(view.progress, 1, "100% is correct: nothing undated is on today's list");
      assert.deepEqual(view.plate, { done: 1, total: 1, elsewhere: 2 });

      await tasks.createTask(ctx, newTask({ title: "Due today", dueDate: "2026-12-08" }));
      view = await dashboard(ctx);
      assert.equal(view.progress, 0.5);
      assert.deepEqual(view.plate, { done: 1, total: 2, elsewhere: 2 });

      await tasks.createTask(ctx, newTask({ title: "Overdue", dueDate: "2026-12-01" }));
      view = await dashboard(ctx);
      assert.equal(view.progress, 1 / 3);
      assert.equal(view.plate.total, view.counts.completed + view.counts.dueToday + view.counts.overdue);
    });
  });
  it("is null, not 100%, when there is nothing on today's list", async () => {
    const user = await kolkataUser("empty@example.test");
    const view = await user.as((ctx) => dashboard(ctx));
    assert.equal(view.progress, null);
  });
});

describe("focus statistics", () => {
  it("Dashboard, Focus and Analytics agree and split days at the user's local midnight", async () => {
    const user = await kolkataUser("consistent@example.test");
    await user.as(async (ctx) => {
      await session(ctx, "2026-12-07T18:00:00Z", "completed", 600);  // 23:30 on the 7th locally: yesterday
      await session(ctx, "2026-12-07T18:45:00Z", "completed", 1500); // 00:15 on the 8th locally: today (still the 7th in UTC)
      await session(ctx, "2026-12-08T06:00:00Z", "cancelled", 40);   // counts as time, not as a completed session
      await session(ctx, "2026-12-08T06:30:00Z", "completed", 0);    // empty legacy row: no time, not a session
      await session(ctx, "2026-12-08T06:40:00Z", "completed", 300, "break"); // breaks are not focus

      const today = await focus.focusToday(ctx);
      assert.deepEqual(today, { seconds: 1540, completed: 1 });
      const dash = await dashboard(ctx);
      assert.equal(dash.focusSeconds, today.seconds);
      assert.equal(dash.focusMinutes, Math.round(today.seconds / 60));
      for (const days of [1, 7]) {
        const report = await analytics(ctx, days);
        const last = report.series.at(-1)!;
        assert.equal(last.day, "2026-12-08");
        assert.equal(last.focusSeconds, today.seconds);
        assert.equal(last.sessions, today.completed);
        if (days === 1) {
          assert.equal(report.totals.focusSeconds, today.seconds);
          assert.equal(report.totals.sessions, today.completed);
        } else {
          assert.equal(report.series.find((d) => d.day === "2026-12-07")!.focusSeconds, 600);
          assert.equal(report.totals.focusSeconds, 600 + today.seconds);
        }
      }
    });
  });
});

describe("zero-duration focus sessions", () => {
  it("are stored as cancelled, never as a completed session, and add no time", async () => {
    const user = await createUser(db, "zero@example.test", NOW);
    await user.as(async (ctx) => {
      const s = await focus.startSession(ctx, { taskId: null, kind: "focus", minutes: 25, requestId: crypto.randomUUID() });
      // Pin the start in the future so no time has elapsed, however slow the test machine is.
      await ctx.q("update focus_sessions set started_at = clock_timestamp() + interval '1 hour' where id = $1", [s.id]);
      const result = await focus.actOnSession(ctx, s.id, "complete");
      assert.equal(result.status, "cancelled");
      assert.equal(result.duration_seconds, 0);
      const real = new Date();
      const stats = await focus.focusToday({ ...ctx, now: new Date(real.getTime() + 2 * 3_600_000) });
      assert.equal(stats.completed, 0);
      assert.equal(stats.seconds, 0);
    });
  });
});

describe("weekly progress inputs", () => {
  it("reports the unfinished tasks behind each day's completion rate", async () => {
    const user = await kolkataUser("weekly@example.test");
    await user.as(async (ctx) => {
      const done = await tasks.createTask(ctx, newTask({ title: "Done", dueDate: "2026-12-08" }));
      await ctx.q("update tasks set status = 'done', completed_at = $2 where id = $1", [done.id, "2026-12-08T05:00:00Z"]);
      await tasks.createTask(ctx, newTask({ title: "Open today", dueDate: "2026-12-08" }));
      await tasks.createTask(ctx, newTask({ title: "Undated" }));
      const last = (await analytics(ctx, 7)).series.at(-1)!;
      assert.equal(last.stillOpen, 1);
      assert.equal(last.completionRate, last.completed! / (last.completed! + last.stillOpen!));
    });
  });
});
