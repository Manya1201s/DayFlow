import { expect, type Page } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const outbox = "test-results/e2e-data/outbox";

/** A fixed-offset zone where it is currently about 09:00, so there is a day left to plan. */
export function morningZone() {
  let offset = 9 - new Date().getUTCHours();
  if (offset < -12) offset += 24;
  if (offset > 14) offset -= 24;
  return offset === 0 ? "UTC" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`; // Etc signs are inverted
}

export async function emailLink(to: string, subject: RegExp): Promise<string> {
  let link = "";
  await expect.poll(() => {
    try {
      const mail = readdirSync(outbox).sort().reverse().map((f) => readFileSync(join(outbox, f), "utf8"))
        .find((m) => m.includes(`To: ${to}\n`) && subject.test(m));
      link = mail?.trim().split("\n").at(-1) ?? "";
    } catch {}
    return link;
  }).toContain("http");
  return link;
}

export async function signUp(page: Page, email: string, password: string, name: string) {
  await page.goto("/register");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  await page.goto(await emailLink(email, /Verify/));
  await expect(page).toHaveURL(/\/onboarding/);
}
