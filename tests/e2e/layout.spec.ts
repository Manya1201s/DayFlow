import { expect, test, type Page } from "@playwright/test";
import { morningZone, signUp } from "./helpers";

const WIDTHS = [320, 375, 768, 1366];

/** A button whose label wraps is taller than one line of text plus its padding. */
async function oneLine(page: Page, name: string, scope: string) {
  const button = page.locator(scope).getByRole("button", { name, exact: true });
  await expect(button).toBeVisible();
  const { height, clipped } = await button.evaluate((el) => ({
    height: el.getBoundingClientRect().height,
    clipped: el.scrollWidth > el.clientWidth + 1,
  }));
  expect(height, `${name} button wrapped`).toBeLessThanOrEqual(44); // min-h-10 = 40px
  expect(clipped, `${name} button text is clipped`).toBe(false);
}

test("buttons never wrap, dialogs fit and the drawer is accessible at every width", async ({ browser }) => {
  test.setTimeout(180_000);
  const context = await browser.newContext({ timezoneId: morningZone() });
  const page = await context.newPage();
  await signUp(page, "layout@example.test", "password-123", "Sam");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/dashboard/);

  // The recorded scenario: one task finished today and two open tasks with no due date.
  await page.evaluate(async () => {
    const call = (path: string, method: string, body: object) =>
      fetch(`/api/${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const done = await call("tasks", "POST", { title: "Finished today" });
    await call(`tasks/${done.id}`, "PATCH", { status: "done" });
    await call("tasks", "POST", { title: "Someday A" });
    await call("tasks", "POST", { title: "Someday B" });
  });

  await page.goto("/dashboard");
  const progress = page.getByRole("heading", { name: "Today's progress" }).locator("xpath=ancestor::section");
  await expect(progress.getByText("100%")).toBeVisible();
  await expect(progress).toContainText("1 of 1 on today's list done");
  await expect(progress).toContainText("2 other open tasks aren't due yet and aren't counted");
  await expect(progress.getByText("Open (all)")).toBeVisible();
  await expect(progress.getByText("Focus time", { exact: true }).locator("xpath=following-sibling::p[1]")).toHaveText("0m");

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });

    await page.goto("/tasks");
    await oneLine(page, "Add", "main form");

    await page.goto("/focus");
    await oneLine(page, "Add", "main form");

    for (const path of ["/dashboard", "/tasks", "/focus", "/habits", "/calendar", "/planner"]) {
      await page.goto(path);
      const tall = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("main button.min-h-10, main a.min-h-10")]
        .filter((el) => el.offsetParent && el.textContent!.trim())
        .filter((el) => el.getBoundingClientRect().height > 48)
        .map((el) => el.textContent!.trim()));
      expect(tall, `${path} @${width}: buttons with wrapped labels`).toEqual([]);
    }

    // Task dialog: stays inside the viewport, and its actions are reachable.
    await page.goto("/tasks");
    await page.getByRole("button", { name: "New task" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await dialog.getByRole("button", { name: "Add task" }).scrollIntoViewIfNeeded();
    await expect(dialog.getByRole("button", { name: "Add task" })).toBeInViewport();
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }

  // Mobile drawer: announced as a dialog, closes with Escape, focus starts inside it.
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "More" }).click();
  const drawer = page.getByRole("dialog", { name: "Menu" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Close menu" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();

  // Keyboard users get a visible focus ring on buttons.
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/tasks");
  await page.keyboard.press("Tab");
  await page.locator("main").getByRole("button", { name: "New task" }).focus();
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(outline).toBe("solid");
  await context.close();
});
