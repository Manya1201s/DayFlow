// Assistant and Coach request flow, end to end, including every OpenAI failure the live site can meet.
// A separate DayFlow server runs with a dummy key pointed at a LOCAL stand-in for the OpenAI API: nothing is sent
// to OpenAI, so this proves DayFlow's side of the integration, not that the live OpenAI account works.
import { expect, test, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const PORT = 3102;
const BASE = `http://localhost:${PORT}`;
const DATA = "test-results/e2e-assistant-data";
let openai: Server;
let app: ChildProcess;
let page: Page;
const errors: string[] = [];

type Mode = { status: number; body: object } | { reply: string };
let mode: Mode = { reply: "" };
const seen: Record<string, unknown>[] = [];

const ok = (text: string) => ({
  id: "resp_test", object: "response", created_at: 0, status: "completed", model: "test",
  output: [{ type: "message", id: "m", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] }],
});
const failure = (status: number, code: string | null, type: string, message: string): Mode => ({ status, body: { error: { message, type, code } } });

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  openai = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      seen.push(JSON.parse(raw || "{}"));
      res.setHeader("content-type", "application/json");
      res.setHeader("retry-after-ms", "1");
      if ("status" in mode) {
        res.statusCode = mode.status;
        res.end(JSON.stringify(mode.body));
      } else res.end(JSON.stringify(ok(mode.reply)));
    });
  });
  await new Promise<void>((done) => openai.listen(0, "127.0.0.1", done));
  rmSync(DATA, { recursive: true, force: true });
  app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT), "-H", "127.0.0.1"], {
    stdio: "ignore",
    env: {
      ...process.env, APP_URL: BASE, DAYFLOW_DATA_DIR: DATA, DAYFLOW_ALLOW_LOCAL_MODE: "1", LOCAL_REQUIRE_EMAIL_VERIFICATION: "0",
      OPENAI_API_KEY: "dummy-key-for-local-stand-in", OPENAI_BASE_URL: `http://127.0.0.1:${(openai.address() as AddressInfo).port}/v1`,
      NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", DATABASE_URL: "", NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  await expect.poll(() => fetch(`${BASE}/api/health`).then((r) => r.status, () => 0), { timeout: 60_000 }).toBe(200);

  const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
  page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/register");
  await page.getByLabel("Name", { exact: true }).fill("Ari");
  await page.getByLabel("Email").fill("assistant@example.test");
  await page.getByLabel("Password").fill("password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/dashboard/);
});
test.afterAll(async () => {
  await page?.context().close();
  app?.kill();
  openai?.close();
});

async function send(message: string) {
  await page.getByLabel("Message").fill(message);
  const request = page.waitForRequest((r) => r.url().endsWith("/api/ai/chat"));
  await page.getByRole("button", { name: "Send" }).click();
  return request;
}

test("the chat endpoint is POST-only and requires a signed-in user", async ({ request }) => {
  const get = await request.get(`${BASE}/api/ai/chat`);
  expect(get.status()).toBe(405);
  expect(await get.json()).toEqual({ error: "Method not allowed" });
  const anonymous = await request.post(`${BASE}/api/ai/chat`, { data: { message: "hi" }, headers: { Origin: BASE } });
  expect(anonymous.status()).toBe(401);
  const notJson = await page.evaluate(async () => (await fetch("/api/ai/chat", { method: "POST", body: "{}" })).status);
  expect(notJson).toBe(415);
});

test("sends a POST with the expected payload, shows the reply and keeps the conversation", async () => {
  mode = { reply: "You have no tasks yet. Add one to get started." };
  await page.goto("/assistant");
  const request = await send("What should I work on now?");
  expect(request.method()).toBe("POST");
  expect(request.postDataJSON()).toEqual({ conversationId: null, message: "What should I work on now?" });
  await expect(page.getByText("Looking at your data…")).toBeVisible();
  await expect(page.getByText("You have no tasks yet. Add one to get started.")).toBeVisible();
  await expect(page.getByLabel("Message")).toHaveValue("");

  // The follow-up carries the conversation id, and the model receives the earlier turns.
  mode = { reply: "Start with a 25-minute focus session." };
  seen.length = 0;
  const followUp = await send("And after that?");
  expect(followUp.postDataJSON().conversationId).toMatch(/^[0-9a-f-]{36}$/);
  await expect(page.getByText("Start with a 25-minute focus session.")).toBeVisible();
  expect(JSON.stringify(seen[0])).toContain("What should I work on now?");

  // Persisted: after a reload the conversation is in the history with all four messages.
  await page.reload();
  await page.getByRole("navigation", { name: "Conversation history" }).getByRole("button", { name: /What should I work on now/ }).click();
  const thread = page.locator(".card [aria-live='polite']");
  // Each bubble carries a screen-reader label naming who spoke.
  await expect(thread.locator(".whitespace-pre-wrap")).toHaveText([
    "You: What should I work on now?", "DayFlow: You have no tasks yet. Add one to get started.",
    "You: And after that?", "DayFlow: Start with a 25-minute focus session.",
  ]);
});

const cases: [string, Mode, RegExp][] = [
  ["invalid API key", failure(401, "invalid_api_key", "invalid_request_error", "Incorrect API key provided"), /rejected the API key \(invalid_api_key\)/],
  ["no credit left", failure(429, "insufficient_quota", "insufficient_quota", "You exceeded your current quota"), /no API credit available \(insufficient_quota\)/],
  ["rate limited", failure(429, "rate_limit_exceeded", "requests", "Rate limit reached"), /too many requests right now \(rate_limit_exceeded\)/],
  ["server error", failure(500, null, "server_error", "The server had an error"), /could not complete the request/],
];

for (const [name, failing, message] of cases) {
  test(`shows a clear error when OpenAI fails: ${name}`, async () => {
    mode = failing;
    await page.goto("/assistant");
    await page.getByRole("button", { name: "New conversation" }).click();
    const response = page.waitForResponse((r) => r.url().endsWith("/api/ai/chat"));
    await send("Plan my day");
    expect((await response).status()).toBe(502);
    await expect(page.getByText("That request failed.")).toBeVisible();
    await expect(page.getByText(message).first()).toBeVisible();
    // What the user typed is kept so they can retry, and the send button works again.
    await expect(page.getByLabel("Message")).toHaveValue("Plan my day");
    await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  });
}

test("coach shows measured facts from real data, an AI review, and API failures", async () => {
  await page.evaluate(() => fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Write the essay" }) }));
  await page.goto("/coach");
  const facts = await page.evaluate(async () => (await fetch("/api/ai/coach?kind=daily")).json());
  expect(facts.facts.openTasks.map((t: { title: string }) => t.title)).toEqual(["Write the essay"]);
  await expect(page.getByText("Open tasks").locator("xpath=following-sibling::p[1]")).toHaveText("1");

  // Daily guidance: the facts sent to the model are the measured ones.
  const review = { summary: "One open task and a clear day.", observations: [{ text: "1 open task", basis: "measured" }], suggestions: ["Start the essay first"], reflection: "What would make today worthwhile?" };
  mode = { reply: JSON.stringify(review) };
  seen.length = 0;
  await page.getByRole("button", { name: "Get AI review" }).click();
  await expect(page.getByText("One open task and a clear day.")).toBeVisible();
  await expect(page.getByText("Start the essay first")).toBeVisible();
  expect(String(seen[0].input)).toContain("Write the essay");

  // Weekly review uses the weekly period, and a failure is explained in place.
  await page.getByRole("button", { name: "Weekly review" }).click();
  await expect(page.getByText("One open task and a clear day.")).toBeHidden();
  mode = failure(429, "insufficient_quota", "insufficient_quota", "You exceeded your current quota");
  await page.getByRole("button", { name: "Get AI review" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The AI review failed." })).toContainText("insufficient_quota");
  await expect(page.getByText("Open tasks").locator("xpath=following-sibling::p[1]")).toHaveText("1");
  expect(errors).toEqual([]);
});
