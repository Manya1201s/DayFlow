import { expect, test } from "@playwright/test";
import { morningZone, signUp } from "./helpers";

const SIZES = [["small", 320, 640], ["mobile", 375, 740], ["tablet", 768, 1024], ["laptop", 1366, 768]] as const;
const PAGES = ["/dashboard", "/tasks", "/planner", "/calendar", "/focus", "/habits", "/analytics", "/assistant", "/coach", "/notifications", "/settings"];

test("no page scrolls sideways on mobile, tablet or laptop", async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ timezoneId: morningZone() });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${page.url()}: ${e.message}`));
  await signUp(page, "responsive@example.test", "password-123", "Riley");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/dashboard/);

  // Realistic content, including long text that could overflow.
  await page.evaluate(async () => {
    const post = (path: string, body: object) => fetch(`/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const today = new Date().toLocaleDateString("en-CA");
    await post("tasks", { title: "Prepare the extremely long quarterly planning document for the whole department", dueDate: today, priority: 4, category: "Work", tags: ["planning"] });
    await post("tasks", { title: "Averyveryveryveryveryveryveryveryveryveryveryveryveryveryveryverylongword", estimateMinutes: 60 });
    await post("habits", { name: "Drink water", frequency: "daily" });
    await post("events", { title: "Standup", startsAt: new Date(Date.now() + 3_600_000).toISOString(), endsAt: new Date(Date.now() + 5_400_000).toISOString() });
    await post("blocked-sites", { domain: "a-rather-long-subdomain-name.example.com" });
  });

  const overflowing: string[] = [];
  for (const [name, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const path of ["/", ...PAGES]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (extra > 1) overflowing.push(`${name} ${path} (+${extra}px)`);
      if (name !== "tablet" && name !== "small" && ["/", "/dashboard", "/planner", "/calendar", "/analytics", "/focus"].includes(path)) {
        await page.screenshot({ path: `test-results/screens/${name}${path.replace("/", "-")}.png` });
      }
    }
  }
  expect(overflowing).toEqual([]);

  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("link", { name: "Habits" }).click();
  await expect(page).toHaveURL(/habits/);
  await page.getByRole("navigation", { name: "Quick navigation" }).getByRole("link", { name: "Tasks" }).click();
  await expect(page).toHaveURL(/tasks/);
  expect(errors).toEqual([]);
  await context.close();
});
