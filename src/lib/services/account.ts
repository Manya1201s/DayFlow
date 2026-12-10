import { createHash, randomBytes } from "node:crypto";
import type { z } from "zod";
import { normalizeDomain } from "../domain/domains.ts";
import { addDays, today, weekday, zonedToUtc } from "../domain/time.ts";
import type { onboarding, preferencesUpdate, profileUpdate, siteInput } from "../schemas.ts";
import { AppError, assignments, audit, ensureProfile, getPreferences, getProfile, notFound, type Ctx } from "./common.ts";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function updateProfile(ctx: Ctx, input: z.infer<typeof profileUpdate>) {
  const a = assignments(input, 2);
  if (a.columns.length) await ctx.q(`update profiles set ${a.sql} where user_id = $1`, [ctx.userId, ...a.values]);
  return getProfile(ctx);
}

export async function updatePreferences(ctx: Ctx, input: z.infer<typeof preferencesUpdate>) {
  const a = assignments(input, 2);
  if (a.columns.length) await ctx.q(`update preferences set ${a.sql} where user_id = $1`, [ctx.userId, ...a.values]);
  return getPreferences(ctx);
}

export async function completeOnboarding(ctx: Ctx, input: z.infer<typeof onboarding>) {
  await ensureProfile(ctx);
  const profile = await updateProfile(ctx, input.profile);
  await updatePreferences(ctx, input.preferences);
  for (const c of input.commitments) {
    let day = today(profile.timezone, ctx.now);
    if (c.days === "weekdays") while (weekday(day) === 0 || weekday(day) === 6) day = addDays(day, 1);
    await ctx.q("insert into events (user_id, title, starts_at, ends_at, recurrence) values ($1,$2,$3,$4,$5)",
      [ctx.userId, c.title, zonedToUtc(day, c.start, profile.timezone).toISOString(), zonedToUtc(day, c.end, profile.timezone).toISOString(), c.days]);
  }
  await ctx.q("update profiles set onboarded_at = coalesce(onboarded_at, now()) where user_id = $1", [ctx.userId]);
}

export async function listSites(ctx: Ctx) {
  return ctx.q<{ id: string; domain: string; list_name: string; enabled: boolean }>("select id, domain, list_name, enabled from blocked_websites order by list_name, domain");
}

export async function addSite(ctx: Ctx, input: z.infer<typeof siteInput>) {
  const domain = normalizeDomain(input.domain);
  if (!domain) throw new AppError(400, "Enter a website such as example.com");
  const rows = await ctx.q("insert into blocked_websites (user_id, domain, list_name) values ($1,$2,$3) on conflict (user_id, domain) do nothing returning id",
    [ctx.userId, domain, input.listName]);
  if (!rows.length) throw new AppError(409, `${domain} is already on your block list`);
}

export async function toggleSite(ctx: Ctx, id: string, enabled: boolean) {
  const rows = await ctx.q("update blocked_websites set enabled = $2 where id = $1 returning id", [id, enabled]);
  if (!rows.length) throw notFound("Website");
}

export async function removeSite(ctx: Ctx, id: string) {
  const rows = await ctx.q("delete from blocked_websites where id = $1 returning id", [id]);
  if (!rows.length) throw notFound("Website");
}

/** One extension token per user; creating a new one disconnects the old. The value is shown once. */
export async function createExtensionToken(ctx: Ctx) {
  const token = `dfx_${randomBytes(32).toString("base64url")}`;
  await ctx.q("delete from extension_tokens where user_id = $1", [ctx.userId]);
  await ctx.q("insert into extension_tokens (user_id, token_hash) values ($1, $2)", [ctx.userId, hashToken(token)]);
  await audit(ctx, "extension.token_created");
  return { token };
}

export async function revokeExtensionToken(ctx: Ctx) {
  await ctx.q("delete from extension_tokens where user_id = $1", [ctx.userId]);
  await audit(ctx, "extension.token_revoked");
}

const EXPORT_TABLES = [
  "profiles", "preferences", "tasks", "subtasks", "task_dependencies", "task_history", "events", "schedules",
  "schedule_blocks", "focus_sessions", "focus_session_events", "habits", "habit_logs", "notifications",
  "blocked_websites", "ai_conversations", "ai_messages", "ai_actions", "audit_logs",
];

export async function exportData(ctx: Ctx, email: string) {
  await audit(ctx, "account.exported");
  const data: Record<string, unknown> = { exportedAt: ctx.now.toISOString(), email };
  // RLS limits every query to the caller; the explicit filter is a second guard.
  for (const table of EXPORT_TABLES) data[table] = await ctx.q(`select * from ${table} where user_id = $1`, [ctx.userId]);
  return data;
}
