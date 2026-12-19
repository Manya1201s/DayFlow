// Focus timer controls under production-like conditions. On the live site every request crosses a slow network
// to a remote database, so each button press used to look like it did nothing for several seconds. A delay is
// injected on the focus API here to reproduce that: the controls must respond at once and never act twice.
import { expect, test, type Page, type Request } from "@playwright/test";
import { morningZone, signUp } from "./helpers";

test.describe.configure({ mode: "serial" });
let page: Page;
const errors: string[] = [];
const actions: string[] = [];
const DELAY = 1200;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ timezoneId: morningZone(), viewport: { width: 1280, height: 900 } });
  page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r: Request) => {
    if (r.method() === "POST" && /\/api\/focus\/[0-9a-f-]{36}$/.test(r.url())) actions.push(JSON.parse(r.postData() ?? "{}").action);
  });
  await signUp(page, "focus-controls@example.test", "focus-horse-1", "Fay");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/dashboard/);
  await page.route(/\/api\/focus(\/[^?]*)?(\?.*)?$/, async (route) => {
    await new Promise((done) => setTimeout(done, DELAY));
    await route.continue();
  });
});
test.afterAll(() => page.context().close());

const timer = () => page.getByRole("timer");
const controls = () => page.locator("[aria-busy]");
const button = (name: string) => controls().getByRole("button", { name, exact: true });
const seconds = async () => {
  const [m, s] = (await timer().textContent())!.split(":").map(Number);
  return m * 60 + s;
};
const state = () => page.evaluate(async () => (await fetch("/api/focus")).json());

async function startSession(minutes = 25) {
  await page.getByLabel("Minutes").fill(String(minutes));
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(button("Pause")).toBeVisible();
}

test("pause responds at once, freezes the time, and resume continues from it", async () => {
  await page.goto("/focus");
  await startSession();
  await expect(timer()).toHaveText(/^(25:00|24:5\d)$/);
  await page.waitForTimeout(1500);

  actions.length = 0;
  await button("Pause").click();
  // Immediate feedback while the slow request is in flight, and no second action can be sent.
  await expect(controls()).toHaveAttribute("aria-busy", "true");
  for (const name of ["Complete", "Reset", "Cancel"]) await expect(button(name)).toBeDisabled();
  await button("Complete").click({ force: true }).catch(() => {});
  await expect(button("Resume")).toBeVisible();
  await expect(page.getByText("Focus · paused")).toBeVisible();
  expect(actions).toEqual(["pause"]);

  const frozen = await timer().textContent();
  await page.waitForTimeout(2500);
  await expect(timer()).toHaveText(frozen!);

  await button("Resume").click();
  await expect(button("Pause")).toBeVisible();
  await page.waitForTimeout(2500);
  const after = await seconds();
  const [m, s] = frozen!.split(":").map(Number);
  expect(m * 60 + s - after).toBeGreaterThanOrEqual(1);
  expect(m * 60 + s - after).toBeLessThanOrEqual(5);
});

test("the timer keeps counting across navigation and in another tab", async () => {
  const before = await seconds();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Tasks" }).click();
  await expect(page).toHaveURL(/tasks/);
  await page.waitForTimeout(2000);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Focus" }).click();
  await expect(button("Pause")).toBeVisible();
  await expect.poll(seconds).toBeLessThan(before - 1);
  expect(before - (await seconds())).toBeLessThan(15);

  // A second tab shows the same session; switching back finds the first still correct.
  const other = await page.context().newPage();
  await other.goto("/focus");
  await expect(other.getByRole("timer")).toHaveText(/^2[34]:\d\d$/);
  await page.bringToFront();
  await expect(button("Pause")).toBeVisible();
  const [a, b] = await Promise.all([seconds(), other.getByRole("timer").textContent()]);
  const [m, s] = b!.split(":").map(Number);
  expect(Math.abs(a - (m * 60 + s))).toBeLessThanOrEqual(3);
  await other.close();
  expect((await state()).session.status).toBe("running");
});

test("reset stops the countdown at the full length without recording anything", async () => {
  await button("Reset").click();
  await expect(timer()).toHaveText("25:00");
  await expect(page.getByText("Focus · ready")).toBeVisible();
  await expect(button("Start")).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(timer()).toHaveText("25:00");
  const s = await state();
  expect(s.session.status).toBe("paused");
  expect(s.recent).toHaveLength(0);
});

test("complete stops the session and records the focused time once", async () => {
  await button("Start").click();
  await expect(button("Pause")).toBeVisible();
  await page.waitForTimeout(3000);
  await button("Complete").click();
  await expect(button("Complete")).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "Session complete" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
  await expect(timer()).not.toHaveText(/^(24|23):/);
  await expect(page.getByText("1 completed session", { exact: true })).toBeVisible();
  const s = await state();
  expect(s.session).toBeNull();
  expect(s.recent).toHaveLength(1);
  expect(s.recent[0].status).toBe("completed");
  expect(s.recent[0].duration_seconds).toBeGreaterThanOrEqual(3);
  expect(s.today.completed).toBe(1);
});

test("cancel stops the session, keeps it in history and never counts it as completed", async () => {
  await startSession(10);
  await page.waitForTimeout(2000);
  await button("Cancel").click();
  await expect(page.getByRole("status").filter({ hasText: "Session cancelled" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
  await expect(page.getByText("· cancelled")).toBeVisible();
  const s = await state();
  expect(s.session).toBeNull();
  expect(s.recent.map((r: { status: string }) => r.status)).toEqual(["cancelled", "completed"]);
  expect(s.today.completed).toBe(1);
});

test("completing with no focused time records nothing as completed", async () => {
  await startSession(10);
  await button("Reset").click();
  await expect(button("Start")).toBeVisible();
  await button("Complete").click();
  await expect(page.getByRole("status").filter({ hasText: "nothing was recorded" })).toBeVisible();
  const s = await state();
  expect(s.today.completed).toBe(1);
  expect(s.recent.filter((r: { status: string }) => r.status === "completed")).toHaveLength(1);
});

test("all timer controls fit and work on a 320px phone", async () => {
  await page.setViewportSize({ width: 320, height: 640 });
  await startSession(10);
  for (const name of ["Pause", "Complete", "Reset", "Cancel"]) {
    const box = (await button(name).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  // Nothing (such as the bottom navigation) sits on top of the buttons.
  await button("Cancel").scrollIntoViewIfNeeded();
  const covered = await button("Cancel").evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !(hit && el.contains(hit));
  });
  expect(covered).toBe(false);
  await button("Pause").click();
  await expect(button("Resume")).toBeVisible();
  await button("Cancel").click();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
});

test("a double-clicked Start creates one session, and the dashboard agrees", async () => {
  await page.getByLabel("Minutes").fill("5");
  await page.getByRole("button", { name: "Start", exact: true }).dblclick();
  await expect(button("Pause")).toBeVisible();
  await button("Cancel").click();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
  const s = await state();
  expect(s.recent).toHaveLength(5);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Dashboard" }).click();
  await expect(page).toHaveURL(/dashboard/);
  const dash = await page.evaluate(async () => (await fetch("/api/dashboard")).json());
  expect(dash.focusSeconds).toBe(s.today.seconds);
  expect(errors).toEqual([]);
});
