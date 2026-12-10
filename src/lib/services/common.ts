import type { Query } from "../db/core.ts";

export class AppError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const notFound = (what: string) => new AppError(404, `${what} not found`);

export interface Ctx { q: Query; userId: string; now: Date }

export interface Profile {
  user_id: string; name: string; timezone: string; language: string; avatar: string | null; onboarded_at: string | null;
}

export interface Preferences {
  work_days: number[]; work_start: string; work_end: string; wake_time: string; sleep_time: string;
  focus_minutes: number; break_minutes: number; planning_style: "balanced" | "deadline" | "priority" | "quick-wins";
  goals: string; theme: "system" | "light" | "dark";
  notify_tasks: boolean; notify_overdue: boolean; notify_events: boolean; notify_habits: boolean;
  notify_focus: boolean; notify_schedule: boolean; task_lead_minutes: number;
}

/** Creates the profile rows on first use (works for every sign-up method). */
export async function ensureProfile(ctx: Ctx, name = ""): Promise<Profile> {
  await ctx.q("insert into profiles (user_id, name) values ($1, $2) on conflict (user_id) do nothing", [ctx.userId, name.slice(0, 80)]);
  await ctx.q("insert into preferences (user_id) values ($1) on conflict (user_id) do nothing", [ctx.userId]);
  return getProfile(ctx);
}

export async function getProfile(ctx: Ctx): Promise<Profile> {
  const [profile] = await ctx.q<Profile>("select * from profiles where user_id = $1", [ctx.userId]);
  if (!profile) throw notFound("Profile");
  return profile;
}

export async function getPreferences(ctx: Ctx): Promise<Preferences> {
  const [prefs] = await ctx.q<Preferences>("select * from preferences where user_id = $1", [ctx.userId]);
  if (!prefs) throw notFound("Preferences");
  return prefs;
}

const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/**
 * Builds "col = $n" assignments from validated (zod) objects. Keys come from
 * schemas, never from raw input, and are checked again against an identifier pattern.
 */
export function assignments(input: Record<string, unknown>, startAt = 1) {
  const entries = Object.entries(input).filter(([, v]) => v !== undefined);
  const columns = entries.map(([key]) => {
    const column = snake(key);
    if (!/^[a-z_]+$/.test(column)) throw new AppError(400, "Invalid field");
    return column;
  });
  return {
    columns,
    values: entries.map(([, v]) => v),
    sql: columns.map((c, i) => `${c} = $${startAt + i}`).join(", "),
  };
}

export async function audit(ctx: Ctx, action: string) {
  await ctx.q("insert into audit_logs (user_id, action) values ($1, $2)", [ctx.userId, action]);
}
