import { expect, test, type Page } from "@playwright/test";
import { emailLink, morningZone, signUp } from "./helpers";

const email = "journey@example.test";
let password = "correct-horse-1";

test.describe.configure({ mode: "serial" });
let page: Page;
const errors: string[] = [];

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ timezoneId: morningZone(), viewport: { width: 1280, height: 900 } });
  page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterAll(() => page.context().close());

const dialog = () => page.locator("dialog[open]");
const nav = (name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();

test("landing page and protected routes", async () => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("what to do next");
  await expect(page.getByRole("link", { name: "Sign up" })).toBeVisible();
  for (const path of ["/dashboard", "/tasks", "/settings", "/onboarding"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
});

test("registration with email verification, then onboarding", async () => {
  await signUp(page, email, password, "Sam Tester");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Work starts").fill("08:00");
  await page.getByLabel("Work ends").fill("22:00");
  await page.getByLabel("Wake up").fill("06:00");
  for (const day of ["Sun", "Sat"]) await page.getByRole("button", { name: day, exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Add commitment" }).click();
  await page.getByLabel("Commitment name").fill("Lunch");
  await page.getByLabel("Frequency").selectOption("daily");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Good morning, Sam");
  await expect(page.getByText("No open tasks yet").or(page.getByText("Open time from"))).toBeVisible();
});

test("create, edit, complete and reopen tasks", async () => {
  await nav("Tasks");
  await page.getByLabel("Quick add task").fill("Reply to emails");
  await page.getByLabel("Quick add task").press("Enter");
  await expect(page.getByText("Reply to emails")).toBeVisible();

  await page.getByRole("button", { name: "New task" }).click();
  await dialog().getByLabel("Title").fill("Write project report");
  await dialog().getByLabel("Priority").selectOption("4");
  await dialog().getByLabel("Estimate (minutes)").fill("90");
  await dialog().getByLabel("Category").fill("Work");
  await dialog().getByLabel("New subtask").fill("Outline");
  await dialog().getByRole("button", { name: "Add subtask" }).click();
  await dialog().getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("button", { name: /Write project report/ }).first()).toBeVisible();

  await page.getByRole("button", { name: /^Write project report/ }).click();
  await dialog().getByLabel("Title").fill("Write quarterly report");
  await dialog().getByLabel("Done: Outline").check();
  await dialog().getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Write quarterly report")).toBeVisible();

  await page.getByRole("button", { name: "Complete Reply to emails" }).click();
  await expect(page.getByRole("button", { name: "Reopen Reply to emails" })).toBeVisible();
  await page.getByRole("button", { name: "Reopen Reply to emails" }).click();
  await expect(page.getByRole("button", { name: "Complete Reply to emails" })).toBeVisible();

  await page.getByLabel("Search tasks").fill("quarterly");
  await expect(page.getByText("Reply to emails")).toBeHidden();
  await page.getByLabel("Search tasks").fill("");

  await page.reload();
  await expect(page.getByText("Write quarterly report")).toBeVisible();
});

test("generate, accept, edit and undo a timetable", async () => {
  await nav("Planner");
  await page.getByRole("button", { name: "Generate timetable" }).click();
  await expect(page.getByText("Proposed timetable")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Write quarterly report, / }).first()).toBeVisible();
  await page.getByRole("button", { name: "Accept schedule" }).click();
  await expect(page.getByText("Schedule saved")).toBeVisible();
  await page.reload();
  const block = page.getByRole("button", { name: /^Write quarterly report, / }).first();
  const before = await block.getAttribute("aria-label");

  // Drag the block two hours later with the mouse.
  const box = (await page.getByRole("button", { name: /^Reply to emails, / }).boundingBox())!;
  const original = await page.getByRole("button", { name: /^Reply to emails, / }).getAttribute("aria-label");
  await page.mouse.move(box.x + box.width / 2, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 8 + 52 * 6, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByRole("button", { name: /^Reply to emails, / })).not.toHaveAttribute("aria-label", original!);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: /^Reply to emails, / })).toHaveAttribute("aria-label", original!);

  // Keyboard-friendly editing through the dialog.
  await block.click();
  await dialog().getByLabel("Start").fill("20:00");
  await dialog().getByRole("button", { name: "Update" }).click();
  await expect(page.getByRole("button", { name: /^Write quarterly report, 20:00/ })).toBeVisible();
  expect(before).not.toContain("20:00");
});

test("calendar events: create, view, edit, delete", async () => {
  await nav("Calendar");
  await page.getByRole("button", { name: "New event" }).click();
  await dialog().getByLabel("Title").fill("Dentist");
  await dialog().getByLabel("Start time").fill("18:00");
  await dialog().getByLabel("End time").fill("19:00");
  await dialog().getByRole("button", { name: "Save event" }).click();
  await expect(page.getByRole("button", { name: /^Dentist, 18:00/ })).toBeVisible();
  for (const view of ["Month", "Agenda", "Day"]) await page.getByRole("button", { name: view, exact: true }).click();
  await page.getByRole("button", { name: /^Dentist, / }).click();
  await dialog().getByRole("button", { name: "Delete event" }).click();
  await dialog().last().getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Dentist, / })).toBeHidden();
});

test("focus timer survives refresh and records the session", async () => {
  await nav("Focus");
  await page.getByLabel("Task to work on").selectOption({ label: "Write quarterly report" });
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText(/^(49|50):\d\d$/);
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText("· paused")).toBeVisible();
  const frozen = await page.getByRole("timer").textContent();
  await page.waitForTimeout(1500);
  await expect(page.getByRole("timer")).toHaveText(frozen!);
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Focus mode" }).click();
  await page.getByRole("button", { name: "Exit focus mode" }).click();
  await page.waitForTimeout(2000); // a session with no active time is stored as cancelled, so focus for a moment
  await page.getByRole("button", { name: "Complete" }).click();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
  await expect(page.getByText("1 completed session", { exact: true })).toBeVisible();

  await page.getByLabel("Website to block").fill("https://www.youtube.com/feed");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Block youtube.com" })).toBeVisible();
});

test("habits, analytics and notifications", async () => {
  await nav("Habits");
  await page.getByRole("button", { name: "Reading" }).click();
  await dialog().getByRole("button", { name: "Save habit" }).click();
  await page.getByRole("button", { name: /^Reading on / }).last().click();
  await expect(page.getByText("1 day streak")).toBeVisible();

  await nav("Tasks");
  await page.getByRole("button", { name: "Complete Write quarterly report" }).click();
  await expect(page.getByRole("button", { name: "Reopen Write quarterly report" })).toBeVisible();

  await nav("Analytics");
  await expect(page.getByRole("heading", { name: "Tasks completed per day" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Tasks completed, .*: 1 task/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Tasks completed, .*: no data/ }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Estimated vs actual time" })).toBeVisible();

  await page.getByRole("button", { name: /^Notifications/ }).click();
  await expect(page.getByText("Focus session complete")).toBeVisible();
  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.getByRole("button", { name: "Notifications", exact: true }).first()).toBeVisible();
});

test("search, assistant and coach are honest without an API key", async () => {
  await page.keyboard.press("Control+k");
  await dialog().getByLabel("Search tasks and pages").fill("emails");
  await expect(dialog().getByText("Reply to emails")).toBeVisible();
  await page.keyboard.press("Escape");

  await nav("Assistant");
  await expect(page.getByText("needs an OpenAI API key")).toBeVisible();
  await expect(page.getByLabel("Message")).toBeDisabled();
  await nav("Coach");
  await expect(page.getByText("AI reviews need")).toBeVisible();
  await expect(page.getByRole("button", { name: "Get AI review" })).toBeDisabled();
});

test("settings: profile, theme, export and password", async () => {
  await nav("Settings");
  await page.getByLabel("Name", { exact: true }).fill("Sam Renamed");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Sam Renamed");

  await page.getByLabel("Theme").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export my data" }).click();
  expect((await download).suggestedFilename()).toMatch(/^dayflow-export-.*\.json$/);

  await page.getByLabel("Current password").fill(password);
  password = "even-better-horse-2";
  await page.getByLabel("New password").fill(password);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed")).toBeVisible();
});

test("logout, login and password recovery", async () => {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Incorrect email or password")).toBeVisible();

  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("reset link is on its way")).toBeVisible();
  await page.goto(await emailLink(email, /Reset/));
  password = "reset-horse-battery-3";
  await page.getByLabel("New password").fill(password);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByText("Your password has been updated")).toBeVisible();

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
});

test("account deletion removes access", async () => {
  await nav("Settings");
  await page.getByRole("button", { name: "Delete account" }).click();
  await dialog().getByLabel("Your password").fill(password);
  await dialog().getByLabel("Type DELETE to confirm").fill("DELETE");
  await dialog().getByRole("button", { name: "Delete forever" }).click();
  await expect(page).toHaveURL(/localhost:\d+\/$/);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Incorrect email or password")).toBeVisible();
  expect(errors).toEqual([]);
});
