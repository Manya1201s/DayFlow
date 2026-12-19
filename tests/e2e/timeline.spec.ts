import { expect, test } from "@playwright/test";
import { morningZone, signUp } from "./helpers";

test("very short blocks never overlap their neighbours in the day timeline", async ({ browser }) => {
  const context = await browser.newContext({ timezoneId: morningZone(), viewport: { width: 375, height: 740 } });
  const page = await context.newPage();
  await signUp(page, "timeline@example.test", "password-123", "Tim");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/dashboard/);

  // A 5-minute item squeezed between two back-to-back hour-long items, today at 14:00 local time.
  await page.evaluate(async () => {
    const at = (h: number, m: number) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
    const post = (title: string, startsAt: string, endsAt: string) => fetch("/api/events", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, startsAt, endsAt }),
    });
    await post("Lecture", at(13, 0), at(14, 0));
    await post("Quick call", at(14, 0), at(14, 5));
    await post("Lab work", at(14, 5), at(15, 0));
  });
  await page.goto("/calendar");
  await page.getByRole("button", { name: "Day", exact: true }).click();

  type Box = { x: number; y: number; width: number; height: number };
  const boxes: Box[] = [];
  for (const name of [/^Lecture, /, /^Quick call, /, /^Lab work, /]) {
    const block = page.getByRole("button", { name });
    await expect(block).toBeVisible();
    boxes.push((await block.boundingBox())!);
  }
  const overlap = (a: Box, b: Box) =>
    a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i], boxes[j]), `blocks ${i} and ${j} overlap`).toBe(false);
  }
  // The short item stays readable and clickable.
  expect(boxes[1].height).toBeGreaterThanOrEqual(16);
  await page.getByRole("button", { name: /^Quick call, / }).click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await context.close();
});
