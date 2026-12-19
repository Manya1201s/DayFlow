// Runs the same services through the `postgres` driver used with DATABASE_URL
// (Supabase), by serving an embedded Postgres over the wire protocol.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { createPostgresDb, migrate, type Db } from "../../src/lib/db/core.ts";
import { ensureProfile, type Ctx } from "../../src/lib/services/common.ts";
import { eventInput, habitInput, taskCreate, taskQuery } from "../../src/lib/schemas.ts";
import * as tasks from "../../src/lib/services/tasks.ts";
import * as events from "../../src/lib/services/events.ts";
import * as habits from "../../src/lib/services/habits.ts";
import * as planner from "../../src/lib/services/planner.ts";
import * as focus from "../../src/lib/services/focus.ts";

const PORT = 54329;
let pg: PGlite;
let socket: PGLiteSocketServer;
let db: Db;
const NOW = new Date("2026-12-08T07:00:00Z");

before(async () => {
  pg = await PGlite.create();
  socket = new PGLiteSocketServer({ db: pg, port: PORT, host: "127.0.0.1" });
  await socket.start();
  db = await createPostgresDb(`postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, { max: 1 });
  await migrate(db, process.cwd(), true);
});
after(async () => { await db.close(); await socket.stop(); await pg.close(); });

async function user(email: string) {
  const [{ id }] = await db.asSystem((q) => q<{ id: string }>("insert into auth.users (email) values ($1) returning id", [email]));
  const as = <T>(fn: (c: Ctx) => Promise<T>) => db.asUser(id, (q) => fn({ q, userId: id, now: NOW }));
  await as((c) => ensureProfile(c, "pg"));
  return { id, as };
}

describe("postgres driver", () => {
  it("returns dates and timestamps as strings and arrays as arrays", async () => {
    const u = await user("driver@example.test");
    await u.as(async (c) => {
      const t = await tasks.createTask(c, taskCreate.parse({ title: "Typed", dueDate: "2026-12-08", dueTime: "09:30", tags: ["a", "b"], subtasks: ["s"] }));
      assert.equal(t.due_date, "2026-12-08");
      assert.deepEqual(t.tags, ["a", "b"]);
      assert.match(t.created_at, /^\d{4}-\d\d-\d\dT.*Z$/);
      assert.equal(typeof t.subtask_total, "number");
      assert.equal((await tasks.listTasks(c, taskQuery.parse({ view: "today" }))).total, 1);
    });
  });
  it("enforces RLS and ownership", async () => {
    const a = await user("rls-a@example.test");
    const b = await user("rls-b@example.test");
    const t = await a.as((c) => tasks.createTask(c, taskCreate.parse({ title: "Mine" })));
    await assert.rejects(b.as((c) => tasks.getTask(c, t.id)), /not found/);
    await assert.rejects(b.as((c) => c.q("insert into tasks (user_id, title) values ($1, 'x')", [a.id])), /row-level security/);
    await assert.rejects(b.as((c) => c.q("select * from rate_limits")), /permission denied/);
  });
  it("handles json, int arrays, planning and focus", async () => {
    const u = await user("flows@example.test");
    await u.as(async (c) => {
      await habits.createHabit(c, habitInput.parse({ name: "Run", frequency: "custom", days: [1, 3, 5] }));
      assert.deepEqual((await habits.listHabits(c)).habits[0].days, [1, 3, 5]);
      await tasks.createTask(c, taskCreate.parse({ title: "Plan me", estimateMinutes: 60 }));
      await events.createEvent(c, eventInput.parse({ title: "Meet", startsAt: "2026-12-08T09:00:00Z", endsAt: "2026-12-08T10:00:00Z" }));
      const proposal = await planner.proposeSchedule(c, { day: "2026-12-08", span: 1, includeNonWorkDays: false });
      await planner.saveSchedule(c, { schedules: proposal.schedules, reason: "generated" });
      assert.ok((await planner.getSchedule(c, "2026-12-08")).blocks.length > 0);
      const [{ detail }] = await c.q<{ detail: { x: number } }>("select detail from task_history where action = 'created' limit 1");
      assert.equal(typeof detail, "object");
      const [{ id }] = await c.q<{ id: string }>("select id from tasks limit 1");
      await c.q("insert into task_history (user_id, task_id, action, detail) values ($1,$2,'x',$3::text::jsonb)", [u.id, id, JSON.stringify({ x: 1 })]);
      const s = await focus.startSession(c, { taskId: null, kind: "focus", minutes: 5, requestId: crypto.randomUUID() });
      assert.equal((await focus.actOnSession(c, s.id, "pause")).status, "paused");
    });
  });
  it("runs every focus timer control through the production driver", async () => {
    const u = await user("timer@example.test");
    const start = () => u.as((c) => focus.startSession(c, { taskId: null, kind: "focus", minutes: 25, requestId: crypto.randomUUID() }));
    const act = (id: string, a: Parameters<typeof focus.actOnSession>[2]) => u.as((c) => focus.actOnSession(c, id, a));
    const back = (id: string, seconds: number) => u.as((c) => c.q(`update focus_sessions set started_at = started_at - interval '${seconds} seconds' where id = $1`, [id]));

    const s = await start();
    assert.equal(typeof s.started_at, "string");
    assert.equal((await act(s.id, "pause")).status, "paused");
    assert.equal((await act(s.id, "resume")).status, "running");
    const reset = await act(s.id, "reset");
    assert.deepEqual([reset.status, reset.paused_seconds, reset.paused_at], ["paused", 0, reset.started_at]);
    assert.equal((await act(s.id, "resume")).status, "running");
    await back(s.id, 30);
    const done = await act(s.id, "complete");
    assert.equal(done.status, "completed");
    assert.ok(done.duration_seconds! >= 30);

    const other = await start();
    await back(other.id, 30);
    const cancelled = await act(other.id, "cancel");
    assert.equal(cancelled.status, "cancelled");
    const rows = await u.as((c) => c.q<{ status: string }>("select status from focus_sessions order by started_at"));
    assert.deepEqual(rows.map((r) => r.status).sort(), ["cancelled", "completed"], "exactly two sessions, no duplicates");
  });
});
