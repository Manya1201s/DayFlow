// Loads the built extension into a real browser and checks that it blocks and unblocks.
import { chromium, expect, request, test, type BrowserContext } from "@playwright/test";
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { emailLink } from "./helpers";

const base = "http://localhost:3100";
const SITE = "blocked-by-dayflow.example"; // never resolves, so no internet is needed
const profile = resolve("test-results/extension-profile");
const dist = resolve("extension/dist");

async function launch() {
  const context = await chromium.launchPersistentContext(profile, {
    channel: process.env.E2E_CHANNEL || "msedge",
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 15_000 }).catch(() => null));
  return { context, id: worker ? new URL(worker.url()).host : null };
}

/** "blocked" when the extension stops the navigation, "open" when it reaches the network. */
async function visit(context: BrowserContext) {
  const page = await context.newPage();
  const error = await page.goto(`http://${SITE}/`).then(() => "", (e: Error) => e.message);
  await page.close();
  return error.includes("ERR_BLOCKED_BY_CLIENT") ? "blocked" : "open";
}

test("extension syncs with the app, blocks, recovers after restart and exits safely", async () => {
  test.setTimeout(150_000);
  rmSync(profile, { recursive: true, force: true });

  const api = await request.newContext({ baseURL: base, extraHTTPHeaders: { origin: base, "sec-fetch-site": "same-origin" } });
  const email = "extension@example.test";
  await api.post("/api/auth/register", { data: { email, password: "password-123" } });
  await api.get(await emailLink(email, /Verify/), { maxRedirects: 0 });
  await api.post("/api/blocked-sites", { data: { domain: SITE } });
  const { token } = await (await api.post("/api/extension/token")).json();
  const session = async () => (await (await api.get("/api/focus")).json()).session;

  let { context, id } = await launch();
  test.skip(!id, "This browser build does not allow loading unpacked extensions from automation");

  const options = await context.newPage();
  await options.goto(`chrome-extension://${id}/options.html`);
  await options.getByLabel("DayFlow address").fill(base);
  await options.getByLabel("Extension token").fill(token);
  await options.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(options.locator("#connection")).toHaveText("Connected");
  await expect(options.getByRole("listitem")).toContainText(SITE);
  expect(await visit(context)).toBe("open");

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.getByRole("button", { name: "Start focus" }).click();
  await expect(popup.getByRole("status")).toContainText("Focusing");
  expect((await session())?.status).toBe("running");
  expect(await visit(context)).toBe("blocked");

  // Blocking survives a browser restart.
  await context.close();
  ({ context, id } = await launch());
  await expect.poll(() => visit(context)).toBe("blocked");

  const blockPage = await context.newPage();
  await blockPage.goto(`chrome-extension://${id}/blocked.html?site=${SITE}`);
  await blockPage.getByRole("button", { name: "Unblock for 5 minutes" }).click();
  await expect.poll(() => visit(context)).toBe("open");
  expect((await session())?.status).toBe("running");

  const again = await context.newPage();
  await again.goto(`chrome-extension://${id}/popup.html`);
  await again.getByRole("button", { name: "Emergency exit" }).click();
  await expect(again.getByRole("status")).toContainText("Not focusing");
  await expect.poll(session).toBeNull();
  expect(await visit(context)).toBe("open");

  // A session started in the app reaches the extension on its next sync.
  await api.post("/api/focus", { data: { minutes: 10, requestId: crypto.randomUUID() } });
  await again.reload();
  await expect(again.getByRole("status")).toContainText("Focusing");
  await expect.poll(() => visit(context)).toBe("blocked");
  await context.close();
});
