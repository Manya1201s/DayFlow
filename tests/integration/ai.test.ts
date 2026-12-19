// CONTRACT TEST against a local stand-in for the OpenAI Responses API.
// It verifies DayFlow's tool loop, approval gate and data isolation. It does NOT
// prove that the live OpenAI service accepts these requests.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createUser, testDb } from "./helpers.ts";
import type { Db } from "../../src/lib/db/core.ts";
import * as ai from "../../src/lib/services/ai.ts";
import { createEvent } from "../../src/lib/services/events.ts";
import { getSchedule, proposeSchedule, saveSchedule } from "../../src/lib/services/planner.ts";
import { createTask, deleteTask, getTask, listTasks, updateTask } from "../../src/lib/services/tasks.ts";
import { eventInput, taskCreate, taskQuery } from "../../src/lib/schemas.ts";

type Reply = (body: Record<string, any>) => Record<string, any>;
let server: Server;
let script: Reply[] = [];
const requests: Record<string, any>[] = [];
let db: Db;

const response = (output: unknown[]) => ({
  id: "resp_test", object: "response", created_at: 0, status: "completed", model: "test", output, parallel_tool_calls: true,
  tool_choice: "auto", tools: [], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
});
const text = (value: string) => response([{ type: "message", id: "m", role: "assistant", status: "completed", content: [{ type: "output_text", text: value, annotations: [] }] }]);
const call = (name: string, args: object) => response([{ type: "function_call", id: "fc", call_id: `call_${name}`, name, arguments: JSON.stringify(args), status: "completed" }]);

before(async () => {
  db = await testDb();
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      requests.push(body);
      const reply = script.shift();
      res.setHeader("content-type", "application/json");
      const { httpStatus, ...payload }: Record<string, any> = reply ? reply(body) : text("(script exhausted)");
      res.statusCode = httpStatus ?? 200;
      res.end(JSON.stringify(payload));
    });
  }).listen(0);
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
after(async () => { server.close(); await db.close(); });

const config = { apiKey: "sk-test", model: "test-model" };
const newTask = (title: string) => taskCreate.parse({ title });

describe("assistant", () => {
  it("refuses to run without an API key", async () => {
    const u = await createUser(db, "nokey@example.test");
    await assert.rejects(ai.chat({ apiKey: "", model: "x" }, ai.runner(db, u.id), null, "hi"), /OPENAI_API_KEY/);
  });

  it("reads real data through tools and sends nothing sensitive", async () => {
    const u = await createUser(db, "reader@example.test");
    const other = await createUser(db, "other@example.test");
    await u.as((c) => createTask(c, newTask("Finish thesis")));
    await other.as((c) => createTask(c, newTask("Someone else's secret")));
    requests.length = 0;
    script = [() => call("list_tasks", { view: "all", search: null }), () => text("You have one task: Finish thesis.")];

    const out = await ai.chat(config, ai.runner(db, u.id), null, "Show my pending tasks");
    assert.equal(out.reply, "You have one task: Finish thesis.");

    const second = JSON.stringify(requests[1]);
    assert.ok(second.includes("Finish thesis"), "tool result reaches the model");
    assert.ok(!second.includes("secret"), "another user's data never reaches the model");
    assert.equal(requests[0].store, false);
    assert.ok(requests[0].tools.length >= 6);
    assert.ok(!JSON.stringify(requests[0]).includes("sk-test"));
    const history = await u.as((c) => ai.conversation(c, out.conversationId));
    assert.deepEqual(history.messages.map((m: any) => m.role), ["user", "assistant"]);
  });

  it("only proposes changes, and applies them after approval", async () => {
    const u = await createUser(db, "approver@example.test");
    script = [
      () => call("propose_new_tasks", { tasks: [{ title: "Read chapter 3", description: null, dueDate: "2026-12-10", dueTime: null, priority: 3, estimateMinutes: 45, category: null }] }),
      () => text("I've drafted that task for your approval."),
    ];
    const out = await ai.chat(config, ai.runner(db, u.id), null, "Add a task to read chapter 3");
    assert.equal(out.actions.length, 1);
    const count = () => u.as(async (c) => (await listTasks(c, taskQuery.parse({}))).total);
    assert.equal(await count(), 0, "nothing is written before approval");

    const seen = out.actions[0].preview!.fingerprint;
    await assert.rejects(u.as((c) => ai.decide(c, out.actions[0].id, true)), /changed since you saw it/);
    assert.equal(await count(), 0, "approval without having seen the preview writes nothing");
    await u.as((c) => ai.decide(c, out.actions[0].id, true, seen));
    assert.equal(await count(), 1);
    await assert.rejects(u.as((c) => ai.decide(c, out.actions[0].id, true, seen)), /already applied/);
    assert.equal(await count(), 1);
  });

  it("cannot be tricked into touching another user's task", async () => {
    const u = await createUser(db, "victim@example.test");
    const attacker = await createUser(db, "attacker@example.test");
    const target = await u.as((c) => createTask(c, newTask("Victim task")));
    script = [
      () => call("propose_task_changes", { changes: [{ taskId: target.id, dueDate: null, priority: 4, estimateMinutes: null, status: "done" }] }),
      (body) => {
        const result = body.input.find((i: any) => i.type === "function_call_output");
        assert.match(result.output, /not found/);
        return text("I couldn't find that task.");
      },
    ];
    const out = await ai.chat(config, ai.runner(db, attacker.id), null, "Mark task as done");
    assert.equal(out.actions.length, 0);
    assert.equal((await u.as((c) => listTasks(c, taskQuery.parse({})))).tasks[0].status, "todo");
  });

  it("rejects invalid tool arguments and keeps going", async () => {
    const u = await createUser(db, "invalid@example.test");
    script = [
      () => call("propose_new_tasks", { tasks: [{ title: "x".repeat(500) }] }),
      (body) => {
        assert.match(body.input.find((i: any) => i.type === "function_call_output").output, /error/);
        return text("Sorry, that did not work.");
      },
    ];
    const out = await ai.chat(config, ai.runner(db, u.id), null, "add it");
    assert.equal(out.actions.length, 0);
    assert.equal(out.reply, "Sorry, that did not work.");
  });

  it("turns provider failures into actionable messages", async () => {
    const u = await createUser(db, "failing@example.test");
    const original = server.listeners("request")[0] as (...a: any[]) => void;
    server.removeAllListeners("request");
    server.on("request", (_req, res) => { res.statusCode = 401; res.end(JSON.stringify({ error: { message: "bad key" } })); });
    await assert.rejects(ai.chat(config, ai.runner(db, u.id), null, "hello"), /rejected the API key/);
    server.removeAllListeners("request");
    server.on("request", original);
  });

  it("tells each OpenAI failure apart, and saves nothing when one happens", async () => {
    const u = await createUser(db, "categories@example.test");
    const original = server.listeners("request")[0] as (...a: any[]) => void;
    let calls = 0;
    const failWith = (status: number, error: object) => {
      server.removeAllListeners("request");
      server.on("request", (req, res) => {
        calls++;
        req.resume();
        res.setHeader("content-type", "application/json");
        res.setHeader("retry-after-ms", "1"); // keeps the SDK's single retry fast
        res.statusCode = status;
        res.end(JSON.stringify({ error }));
      });
    };
    const cases: [number, object, RegExp, string][] = [
      [401, { message: "Incorrect API key provided", type: "invalid_request_error", code: "invalid_api_key" }, /invalid_api_key/, "rejected the API key"],
      [429, { message: "You exceeded your current quota", type: "insufficient_quota", code: "insufficient_quota" }, /insufficient_quota/, "no API credit"],
      [429, { message: "Credit balance exhausted", type: "requests", code: "credit_balance_exhausted" }, /insufficient_quota/, "no API credit"],
      [429, { message: "Rate limit reached for requests", type: "requests", code: "rate_limit_exceeded" }, /rate_limit_exceeded/, "too many requests"],
      [404, { message: "The model does not exist", type: "invalid_request_error", code: "model_not_found" }, /model_not_found/, "OPENAI_MODEL"],
      [403, { message: "Project does not have access", type: "invalid_request_error", code: null }, /permission denied/, "refused access"],
      [500, { message: "The server had an error", type: "server_error", code: null }, /could not complete/, "Try again"],
    ];
    try {
      for (const [status, error, pattern, words] of cases) {
        failWith(status, error);
        await assert.rejects(ai.chat(config, ai.runner(db, u.id), null, "hello"), (e: Error & { status?: number }) => {
          assert.match(e.message, pattern);
          assert.ok(e.message.includes(words), `${status} ${JSON.stringify(error)} → ${e.message}`);
          assert.equal(e.status, 502);
          return true;
        });
        await assert.rejects(ai.coachReview(config, ai.runner(db, u.id), "weekly"), pattern, "Coach uses the same handling");
      }
    } finally {
      server.removeAllListeners("request");
      server.on("request", original);
    }
    assert.ok(calls >= cases.length * 2);
    assert.deepEqual(await stored(u), { conversations: 0, messages: 0, actions: 0 }, "a failed request leaves no half-saved conversation");
  });

  it("continues an existing conversation and keeps its history in order", async () => {
    const u = await createUser(db, "continue@example.test");
    script = [() => text("First answer.")];
    const first = await ai.chat(config, ai.runner(db, u.id), null, "First question");
    requests.length = 0;
    script = [() => text("Second answer.")];
    const second = await ai.chat(config, ai.runner(db, u.id), first.conversationId, "Second question");
    assert.equal(second.conversationId, first.conversationId);
    // The earlier turns are sent back to the model as context.
    assert.deepEqual(requests[0].input.map((m: any) => m.content), ["First question", "First answer.", "Second question"]);
    const history = await u.as((c) => ai.conversation(c, first.conversationId));
    assert.deepEqual(history.messages.map((m: any) => m.content), ["First question", "First answer.", "Second question", "Second answer."]);
    // Another user can neither read nor continue it.
    const other = await createUser(db, "continue-other@example.test");
    await assert.rejects(ai.chat(config, ai.runner(db, other.id), first.conversationId, "hi"), /not found/);
    assert.deepEqual((await other.as((c) => ai.conversation(c, first.conversationId))).messages, []);
  });
});

describe("provider error classification", () => {
  it("separates billing from rate limits, and names key, model and permission problems", () => {
    const c = ai.classifyProviderError;
    assert.equal(c(401, "invalid_api_key", "invalid_request_error"), "invalid_api_key");
    assert.equal(c(401, null, null), "invalid_api_key");
    assert.equal(c(429, "insufficient_quota", "insufficient_quota"), "insufficient_quota");
    assert.equal(c(429, "credit_balance_exhausted", null), "insufficient_quota");
    assert.equal(c(429, "billing_hard_limit_reached", null), "insufficient_quota");
    assert.equal(c(429, "rate_limit_exceeded", "requests"), "rate_limit_exceeded");
    assert.equal(c(429, null, null), "rate_limit_exceeded");
    assert.equal(c(404, "model_not_found", null), "model_not_found");
    assert.equal(c(400, "model_not_found", "invalid_request_error"), "model_not_found");
    assert.equal(c(403, null, null), "permission_denied");
    assert.equal(c(500, null, "server_error"), "unavailable");
    assert.equal(c(undefined, null, null), "unavailable", "network failures and timeouts");
  });
});

describe("coach", () => {
  it("sends measured facts and returns a validated review", async () => {
    const u = await createUser(db, "coach@example.test");
    await u.as((c) => createTask(c, newTask("Open task")));
    const review = { summary: "A quiet day.", observations: [{ text: "1 open task", basis: "measured" }], suggestions: ["Start with the open task"], reflection: "What matters most?" };
    requests.length = 0;
    script = [() => text(JSON.stringify(review))];
    const out = await ai.coachReview(config, ai.runner(db, u.id), "daily");
    assert.deepEqual(out, review);
    assert.ok(requests[0].input.includes("Open task"));
    assert.equal(requests[0].text.format.type, "json_schema");

    script = [() => text("not json")];
    await assert.rejects(ai.coachReview(config, ai.runner(db, u.id), "daily"), /expected format|incomplete/);
  });
});

// ------------------------------------------------------------------------------------------------
// Regression tests for the four gaps in docs/OPENAI_INTEGRATION.md section A.

type User = Awaited<ReturnType<typeof createUser>>;
// A fixed Tuesday, 07:00 UTC: before working hours, so a full day can be planned.
const MORNING = new Date("2026-12-08T07:00:00Z");

/** Runs one chat in which the model calls a single tool, and returns the proposal. */
async function proposeVia(u: User, name: string, args: object, at?: Date) {
  script = [() => call(name, args), () => text("Waiting for your approval.")];
  const run: ai.Run = (fn) => u.as(fn, at);
  const out = await ai.chat(config, run, null, "please");
  assert.equal(out.actions.length, 1);
  return { conversationId: out.conversationId, action: out.actions[0], preview: out.actions[0].preview! };
}
const aiTask = (v: Record<string, unknown>): Record<string, any> => ({ description: null, dueDate: null, dueTime: null, priority: null, estimateMinutes: null, category: null, ...v });
const change = (taskId: string, v: object) => ({ taskId, dueDate: null, priority: null, estimateMinutes: null, status: null, ...v });
const rowsOf = (item: { rows: [string, string][] }) => Object.fromEntries(item.rows);
const total = (u: User) => u.as(async (c) => (await listTasks(c, taskQuery.parse({}))).total);
const stored = async (u: User) => {
  const [row] = await u.as((c) => c.q<{ conversations: number; messages: number; actions: number }>(
    `select (select count(*) from ai_conversations)::int as conversations,
            (select count(*) from ai_messages)::int as messages,
            (select count(*) from ai_actions)::int as actions`));
  return row;
};

describe("A1: everything is visible before approval", () => {
  it("shows every field of every new task, in full, including defaults", async () => {
    const u = await createUser(db, "full-new@example.test");
    const tasks = Array.from({ length: 20 }, (_, i) => aiTask({
      title: `Task ${i} `.padEnd(199, "t") + "!", description: `Description ${i} `.padEnd(1999, "d") + "!",
    }));
    tasks[19] = aiTask({ title: "Last one", description: "d", dueDate: "2026-12-11", dueTime: "16:30", priority: 4, estimateMinutes: 90, category: "Study" });
    const { preview, conversationId } = await proposeVia(u, "propose_new_tasks", { tasks });

    assert.equal(preview.headline, "Create 20 new tasks");
    assert.equal(preview.items.length, 20);
    for (const [i, item] of preview.items.slice(0, 19).entries()) {
      assert.equal(item.heading, `${i + 1}. ${tasks[i].title}`);
      assert.deepEqual(rowsOf(item), {
        Description: tasks[i].description, "Due date": "None", "Due time": "None", Priority: "Medium",
        Estimate: "30 minutes", Category: "None", Tags: "None", Repeats: "None",
      });
    }
    assert.deepEqual(rowsOf(preview.items[19]), {
      Description: "d", "Due date": "2026-12-11", "Due time": "16:30", Priority: "Urgent",
      Estimate: "90 minutes", Category: "Study", Tags: "None", Repeats: "None",
    });
    // The same full preview comes back when the conversation is reopened, and nothing is written yet.
    assert.deepEqual((await u.as((c) => ai.conversation(c, conversationId))).actions[0].preview!.items, preview.items);
    assert.equal(await total(u), 0);
  });

  it("lists all 30 changes with old and new values, and warns about side effects", async () => {
    const u = await createUser(db, "full-change@example.test");
    const ids: string[] = [];
    for (let i = 0; i < 29; i++) ids.push((await u.as((c) => createTask(c, newTask(`A fairly long task title number ${i}`)))).id);
    const repeating = await u.as((c) => createTask(c, taskCreate.parse({ title: "Water plants", dueDate: "2026-12-08", recurrence: "daily" })));
    const changes = [...ids.map((id) => change(id, { dueDate: "2026-12-20", priority: 2 })), change(repeating.id, { status: "done" })];
    const { preview, action } = await proposeVia(u, "propose_task_changes", { changes }, MORNING);

    assert.equal(preview.headline, "Change 30 tasks");
    assert.equal(preview.items.length, 30);
    assert.deepEqual(rowsOf(preview.items[28]), { "Due date": "None → 2026-12-20", Priority: "Medium (no change)" });
    assert.equal(preview.items[29].heading, "30. Water plants");
    assert.equal(rowsOf(preview.items[29]).Status, "To do → Done");
    assert.match(rowsOf(preview.items[29]).Also, /creates a new copy due 2026-12-09/);
    assert.ok(action.summary.includes("number 28") && action.summary.includes("Water plants"), "the stored record is not cut short");

    // What was announced is what happens.
    await u.as((c) => ai.decide(c, action.id, true, preview.fingerprint), MORNING);
    const all = (await u.as((c) => listTasks(c, taskQuery.parse({ limit: 100 })))).tasks;
    assert.ok(all.some((t) => t.title === "Water plants" && t.due_date === "2026-12-09" && t.status === "todo"));
  });

  it("shows each time block and the timetable it would replace", async () => {
    const u = await createUser(db, "full-plan@example.test");
    const task = await u.as((c) => createTask(c, taskCreate.parse({ title: "Write essay", estimateMinutes: 60 })));
    await u.as((c) => saveSchedule(c, { reason: "edited", schedules: [{ day: "2026-12-09", blocks: [
      { taskId: null, kind: "break", title: "My own lunch", start: "2026-12-09T12:00:00Z", end: "2026-12-09T13:00:00Z" },
    ] }] }), MORNING);
    const { preview, action } = await proposeVia(u, "propose_plan", { day: "2026-12-08", span: 7 }, MORNING);

    assert.equal(preview.items.length, 7, "days that would be cleared are listed too");
    assert.ok(preview.items[0].rows.some(([time, what]) => /^\d\d:\d\d–\d\d:\d\d$/.test(time) && what === "Write essay"));
    assert.match(preview.items[1].heading, /2026-12-09: replaces your saved timetable \(1 block\)/);
    assert.deepEqual(preview.items[1].rows, [["New plan", "Nothing scheduled"], ["Replaces", "12:00–13:00 My own lunch"]]);
    await u.as((c) => ai.decide(c, action.id, true, preview.fingerprint), MORNING);
    assert.equal((await u.as((c) => getSchedule(c, "2026-12-08"), MORNING)).blocks[0].task_id, task.id);
  });

  it("refuses approval when the effect changed after the user looked", async () => {
    const u = await createUser(db, "stale@example.test");
    const task = await u.as((c) => createTask(c, newTask("Draft")));
    const { preview, action, conversationId } = await proposeVia(u, "propose_task_changes", { changes: [change(task.id, { priority: 4 })] });
    await u.as((c) => updateTask(c, task.id, { priority: 1 }));
    await assert.rejects(u.as((c) => ai.decide(c, action.id, true, preview.fingerprint)), /changed since you saw it/);
    assert.equal((await u.as((c) => getTask(c, task.id))).priority, 1, "nothing was applied");

    const again = (await u.as((c) => ai.conversation(c, conversationId))).actions[0].preview!;
    assert.equal(rowsOf(again.items[0]).Priority, "Low → Urgent");
    await u.as((c) => ai.decide(c, action.id, true, again.fingerprint));
    assert.equal((await u.as((c) => getTask(c, task.id))).priority, 4);
  });

  it("does not let another user approve, even with the right fingerprint", async () => {
    const u = await createUser(db, "owner@example.test");
    const intruder = await createUser(db, "intruder@example.test");
    const { preview, action } = await proposeVia(u, "propose_new_tasks", { tasks: [aiTask({ title: "Private" })] });
    await assert.rejects(intruder.as((c) => ai.decide(c, action.id, true, preview.fingerprint)), /not found/);
    assert.equal(await total(u) + await total(intruder), 0);
  });
});

describe("A2: a failure mid-conversation saves nothing", () => {
  const failure = () => ({ httpStatus: 400, error: { message: "boom" } });
  it("leaves no conversation, message or proposal behind, then works on retry", async () => {
    const u = await createUser(db, "midway@example.test");
    script = [() => call("propose_new_tasks", { tasks: [aiTask({ title: "Half done" })] }), failure];
    await assert.rejects(ai.chat(config, ai.runner(db, u.id), null, "add it"), /could not complete/);
    assert.deepEqual(await stored(u), { conversations: 0, messages: 0, actions: 0 });

    const ok = await proposeVia(u, "propose_new_tasks", { tasks: [aiTask({ title: "Half done" })] });
    assert.deepEqual(await stored(u), { conversations: 1, messages: 2, actions: 1 });

    script = [() => call("propose_new_tasks", { tasks: [aiTask({ title: "More" })] }), failure];
    await assert.rejects(ai.chat(config, ai.runner(db, u.id), ok.conversationId, "more"), /could not complete/);
    assert.deepEqual(await stored(u), { conversations: 1, messages: 2, actions: 1 }, "an existing conversation is untouched");
  });
});

describe("A3: cut-off answers are discarded", () => {
  const cutOff = (r: Record<string, unknown>) => () => ({ ...r, status: "incomplete", incomplete_details: { reason: "max_output_tokens" } });

  it("assistant: neither partial text nor a partial tool call is used", async () => {
    const u = await createUser(db, "cut-chat@example.test");
    script = [cutOff(text("Here is half of"))];
    await assert.rejects(ai.chat(config, ai.runner(db, u.id), null, "tell me"), /cut off/);
    script = [cutOff(call("propose_new_tasks", { tasks: [aiTask({ title: "Partial" })] }))];
    await assert.rejects(ai.chat(config, ai.runner(db, u.id), null, "add"), /cut off/);
    script = [() => call("propose_new_tasks", { tasks: [aiTask({ title: "Partial" })] }), cutOff(text("Done, I"))];
    await assert.rejects(ai.chat(config, ai.runner(db, u.id), null, "add"), /cut off/);
    script = [() => ({ ...text("x"), status: "failed" })];
    await assert.rejects(ai.chat(config, ai.runner(db, u.id), null, "hm"), /did not finish/);
    assert.deepEqual(await stored(u), { conversations: 0, messages: 0, actions: 0 });
  });

  it("coach and schedule explanation: report it instead of returning part or nothing", async () => {
    const u = await createUser(db, "cut-coach@example.test");
    const review = { summary: "s", observations: [], suggestions: [], reflection: "r" };
    script = [cutOff(text(JSON.stringify(review)))];
    await assert.rejects(ai.coachReview(config, ai.runner(db, u.id), "daily"), /cut off/);

    await u.as((c) => createTask(c, newTask("Plan me")));
    await u.as(async (c) => {
      const plan = await proposeSchedule(c, { day: "2026-12-08", span: 1, includeNonWorkDays: false });
      await saveSchedule(c, { schedules: plan.schedules, reason: "generated" });
    }, MORNING);
    const explain = () => ai.explainSchedule(config, ai.runner(db, u.id), "2026-12-08");
    script = [cutOff(text("Your morning"))];
    await assert.rejects(explain(), /cut off/);
    script = [() => response([])];
    await assert.rejects(explain(), /no explanation/);
  });
});

describe("A4: old or outdated proposals cannot be approved", () => {
  const hours = (n: number) => new Date(Date.now() + n * 3_600_000);

  it("expires after 24 hours, can still be rejected, and writes nothing", async () => {
    const u = await createUser(db, "expiry@example.test");
    const { action, preview, conversationId } = await proposeVia(u, "propose_new_tasks", { tasks: [aiTask({ title: "Later" })] });
    assert.equal(preview.blocked, null);
    const [old] = (await u.as((c) => ai.conversation(c, conversationId), hours(25))).actions;
    assert.match(old.preview!.blocked!, /expired/);
    await assert.rejects(u.as((c) => ai.decide(c, action.id, true, preview.fingerprint), hours(25)), /expired/);
    assert.equal(await total(u), 0);
    assert.equal((await u.as((c) => ai.decide(c, action.id, false), hours(25))).status, "rejected");
  });

  it("still applies within the 24 hours", async () => {
    const u = await createUser(db, "in-time@example.test");
    const { action, preview } = await proposeVia(u, "propose_new_tasks", { tasks: [aiTask({ title: "Soon" })] });
    await u.as((c) => ai.decide(c, action.id, true, preview.fingerprint), hours(23));
    assert.equal(await total(u), 1);
  });

  it("refuses a timetable whose times passed, that now clashes, or whose task is gone", async () => {
    const plan = async (email: string) => {
      const u = await createUser(db, email);
      const task = await u.as((c) => createTask(c, taskCreate.parse({ title: "Focus work", estimateMinutes: 60 })));
      return { u, task, ...(await proposeVia(u, "propose_plan", { day: "2026-12-08", span: 1 }, MORNING)) };
    };
    const refused = async (p: Awaited<ReturnType<typeof plan>>, reason: RegExp, at = MORNING) => {
      await assert.rejects(p.u.as((c) => ai.decide(c, p.action.id, true, p.preview.fingerprint), at), reason);
      assert.equal((await p.u.as((c) => getSchedule(c, "2026-12-08"), at)).blocks.length, 0);
    };

    await refused(await plan("late-plan@example.test"), /already passed/, new Date("2026-12-08T14:00:00Z"));

    const clash = await plan("clash-plan@example.test");
    await clash.u.as((c) => createEvent(c, eventInput.parse({ title: "Dentist", startsAt: "2026-12-08T07:00:00Z", endsAt: "2026-12-08T20:00:00Z" })), MORNING);
    await refused(clash, /overlaps the event "Dentist"/);

    const gone = await plan("gone-plan@example.test");
    await gone.u.as((c) => deleteTask(c, gone.task.id));
    await refused(gone, /finished or gone/);
  });
});
