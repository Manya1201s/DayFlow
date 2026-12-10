// The approval card, end to end. A second DayFlow server runs with a throwaway database and a dummy key,
// pointed at a LOCAL stand-in for the OpenAI API. Nothing is sent to OpenAI.
import { expect, test, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const PORT = 3101;
const BASE = `http://localhost:${PORT}`;
const DATA = "test-results/e2e-ai-data";
let openai: Server;
let app: ChildProcess;
let nextCall: { name: string; args: object };

const response = (output: unknown[]) => ({ id: "resp_test", object: "response", created_at: 0, status: "completed", model: "test", output });

test.beforeAll(async () => {
  openai = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const answered = JSON.parse(raw).input.some((i: { type?: string }) => i.type === "function_call_output");
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(response(answered
        ? [{ type: "message", id: "m", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Ready for your approval.", annotations: [] }] }]
        : [{ type: "function_call", id: "fc", call_id: "call_1", name: nextCall.name, arguments: JSON.stringify(nextCall.args), status: "completed" }])));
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
});
test.afterAll(() => {
  app?.kill();
  openai?.close();
});

const call = (page: Page, path: string, method = "GET", body?: object) => page.evaluate(async ([path, method, body]) => {
  const r = await fetch(`/api/${path}`, { method: method as string, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
}, [path, method, body] as const);

async function ask(page: Page, message: string) {
  await page.getByRole("button", { name: "New conversation" }).click();
  await page.getByLabel("Message").fill(message);
  await page.getByRole("button", { name: "Send" }).click();
}

test("the approval card shows everything, and approves only what was shown", async ({ browser }) => {
  test.setTimeout(150_000);
  const context = await browser.newContext({ baseURL: BASE });
  const page = await context.newPage();
  await page.goto("/register");
  await page.getByLabel("Name", { exact: true }).fill("Ash");
  await page.getByLabel("Email").fill("approval@example.test");
  await page.getByLabel("Password").fill("password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/dashboard/);

  // 20 new tasks with long text, on a narrow phone.
  const longEnd = "END-OF-DESCRIPTION";
  nextCall = {
    name: "propose_new_tasks",
    args: { tasks: Array.from({ length: 20 }, (_, i) => ({
      title: `Proposed task number ${i + 1} with a rather long descriptive title that goes on`,
      description: `${"Details that matter. ".repeat(20)}${longEnd}-${i + 1}`,
      dueDate: "2027-01-15", dueTime: "14:30", priority: 4, estimateMinutes: 45, category: "Study",
    })) },
  };
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/assistant");
  await ask(page, "add my tasks");
  const card = page.getByRole("region", { name: /^Proposed change/ });
  await expect(card.getByText("Create 20 new tasks")).toBeVisible();
  await expect(card.getByRole("listitem")).toHaveCount(20);
  const last = card.getByRole("listitem").last();
  for (const value of ["2027-01-15", "14:30", "Urgent", "45 minutes", "Study", `${longEnd}-20`]) await expect(last).toContainText(value);

  // Nothing is clipped, hidden behind an inner scroll, or pushed off the side.
  const hidden = await card.evaluate((el) => [el, ...el.querySelectorAll("*")].filter((node) => {
    const style = getComputedStyle(node);
    return style.textOverflow === "ellipsis" || (style.overflowY !== "visible" && node.scrollHeight > node.clientHeight + 1)
      || node.getBoundingClientRect().right > window.innerWidth + 1;
  }).length);
  expect(hidden).toBe(0);
  await card.screenshot({ path: "test-results/screens/approval-mobile.png" });

  // The server refuses an approval that does not say what was seen.
  const conversations = (await call(page, "ai/conversations")).data.conversations;
  const actionId = (await call(page, `ai/conversations/${conversations[0].id}`)).data.actions[0].id;
  expect((await call(page, `ai/actions/${actionId}`, "POST", { approve: true })).status).toBe(400);
  expect((await call(page, "tasks")).data.total).toBe(0);

  await card.getByRole("button", { name: "Approve" }).click();
  await expect(card.getByText("applied")).toBeVisible();
  expect((await call(page, "tasks")).data.total).toBe(20);

  // The task changes after the card was drawn: approving is refused and the card catches up.
  const task = (await call(page, "tasks", "POST", { title: "Moving target" })).data;
  nextCall = { name: "propose_task_changes", args: { changes: [{ taskId: task.id, dueDate: null, priority: 4, estimateMinutes: null, status: null }] } };
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/assistant");
  await ask(page, "raise the priority");
  await expect(card).toContainText("Medium → Urgent");
  await page.screenshot({ path: "test-results/screens/approval-laptop.png" });
  await call(page, `tasks/${task.id}`, "PATCH", { priority: 1 });
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "changed since you saw it" })).toBeVisible();
  await expect(card).toContainText("Low → Urgent");
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(card.getByText("applied")).toBeVisible();
  expect((await call(page, `tasks/${task.id}`)).data.task.priority).toBe(4);
  await context.close();
});
