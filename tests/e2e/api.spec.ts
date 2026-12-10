// HTTP-level checks of authentication, authorisation, CSRF and the extension API.
import { expect, request, test, type APIRequestContext } from "@playwright/test";
import { emailLink } from "./helpers";

const base = "http://localhost:3100";
const same = { origin: base, "sec-fetch-site": "same-origin" };

async function account(email: string): Promise<APIRequestContext> {
  const api = await request.newContext({ baseURL: base, extraHTTPHeaders: same });
  expect((await api.post("/api/auth/register", { data: { email, password: "password-123" } })).status()).toBe(200);
  expect((await api.get(await emailLink(email, /Verify/), { maxRedirects: 0 })).status()).toBe(303);
  expect((await api.get("/api/me")).status()).toBe(200);
  return api;
}

test("rejects anonymous, cross-site and cross-user requests", async () => {
  const anonymous = await request.newContext({ baseURL: base });
  for (const path of ["me", "tasks", "dashboard", "account/export", "ai/conversations"]) {
    expect((await anonymous.get(`/api/${path}`)).status(), path).toBe(401);
  }
  expect((await anonymous.get("/api/cron/notifications")).status()).toBe(401);

  const alice = await account("api-alice@example.test");
  const bob = await account("api-bob@example.test");
  const task = await (await alice.post("/api/tasks", { data: { title: "Private" } })).json();

  expect((await bob.get(`/api/tasks/${task.id}`)).status()).toBe(404);
  expect((await bob.patch(`/api/tasks/${task.id}`, { data: { title: "hijack" } })).status()).toBe(404);
  expect((await bob.delete(`/api/tasks/${task.id}`)).status()).toBe(404);
  expect((await (await bob.get("/api/tasks")).json()).total).toBe(0);

  const forged = await alice.post("/api/tasks", { data: { title: "csrf" }, headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } });
  expect(forged.status()).toBe(403);

  expect((await alice.post("/api/tasks", { data: { title: "" } })).status()).toBe(400);
  expect((await alice.get("/api/tasks/not-a-uuid")).status()).toBe(404);
  expect((await alice.post("/api/ai/chat", { data: { message: "hi" } })).status()).toBe(503);
  expect((await alice.get("/api/nope")).status()).toBe(404);

  const page = await alice.get("/dashboard");
  expect(page.headers()["x-frame-options"]).toBe("DENY");
  expect(page.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
});

test("extension token grants only the extension endpoints", async () => {
  const user = await account("api-ext@example.test");
  await user.post("/api/blocked-sites", { data: { domain: "example.com" } });
  const { token } = await (await user.post("/api/extension/token")).json();
  const extension = await request.newContext({ baseURL: base, extraHTTPHeaders: { authorization: `Bearer ${token}` } });

  expect((await (await extension.get("/api/extension/state")).json()).sites).toEqual(["example.com"]);
  expect((await extension.get("/api/tasks")).status()).toBe(401);
  const started = await extension.post("/api/extension/focus", { data: { minutes: 25, requestId: crypto.randomUUID() } });
  expect(started.status()).toBe(200);
  expect((await (await user.get("/api/focus")).json()).session.id).toBe((await started.json()).id);

  await user.delete("/api/extension/token", { data: {} });
  expect((await extension.get("/api/extension/state")).status()).toBe(401);
});

test("repeated wrong passwords are rate limited", async () => {
  const api = await request.newContext({ baseURL: base, extraHTTPHeaders: same });
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await api.post("/api/auth/login", { data: { email: "nobody@example.test", password: "x" } })).status();
  expect(last).toBe(429);
});
