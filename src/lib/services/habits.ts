import type { z } from "zod";
import { habitStats, isDueOn, type HabitRule } from "../domain/habits.ts";
import { addDays, today, zoned } from "../domain/time.ts";
import type { habitInput } from "../schemas.ts";
import { AppError, getProfile, notFound, type Ctx } from "./common.ts";

export interface HabitRow {
  id: string; name: string; frequency: "daily" | "weekly" | "custom"; days: number[]; weekly_target: number;
  reminder_time: string | null; created_at: string;
}

export const rule = (h: HabitRow, timeZone: string): HabitRule => ({
  frequency: h.frequency, days: h.days, weeklyTarget: h.weekly_target, createdOn: zoned(h.created_at, timeZone).date,
});

export async function listHabits(ctx: Ctx) {
  const { timezone } = await getProfile(ctx);
  const current = today(timezone, ctx.now);
  const habits = await ctx.q<HabitRow>("select * from habits where archived_at is null order by created_at");
  const logs = await ctx.q<{ habit_id: string; day: string }>("select habit_id, day from habit_logs where day >= $1::date", [addDays(current, -400)]);
  return {
    today: current,
    habits: habits.map((h) => {
      const days = logs.filter((l) => l.habit_id === h.id).map((l) => l.day);
      const r = rule(h, timezone);
      return {
        ...h,
        created_on: r.createdOn,
        due_today: isDueOn(r, current),
        history: days.filter((d) => d >= addDays(current, -83)),
        stats: habitStats(r, days, current),
      };
    }),
  };
}

export async function createHabit(ctx: Ctx, h: z.infer<typeof habitInput>) {
  const [row] = await ctx.q<{ id: string }>(
    "insert into habits (user_id, name, frequency, days, weekly_target, reminder_time) values ($1,$2,$3,$4,$5,$6) returning id",
    [ctx.userId, h.name, h.frequency, h.days, h.weeklyTarget, h.reminderTime]);
  return row;
}

export async function updateHabit(ctx: Ctx, id: string, h: z.infer<typeof habitInput>) {
  const rows = await ctx.q("update habits set name=$2, frequency=$3, days=$4, weekly_target=$5, reminder_time=$6 where id=$1 returning id",
    [id, h.name, h.frequency, h.days, h.weeklyTarget, h.reminderTime]);
  if (!rows.length) throw notFound("Habit");
}

export async function deleteHabit(ctx: Ctx, id: string) {
  const rows = await ctx.q("delete from habits where id = $1 returning id", [id]);
  if (!rows.length) throw notFound("Habit");
}

export async function logHabit(ctx: Ctx, id: string, day: string, done: boolean) {
  const { timezone } = await getProfile(ctx);
  if (day > today(timezone, ctx.now)) throw new AppError(400, "You cannot check in for a future day");
  const found = await ctx.q("select 1 from habits where id = $1", [id]);
  if (!found.length) throw notFound("Habit");
  if (done) {
    await ctx.q("insert into habit_logs (user_id, habit_id, day) values ($1,$2,$3) on conflict do nothing", [ctx.userId, id, day]);
  } else {
    await ctx.q("delete from habit_logs where habit_id = $1 and day = $2::date", [id, day]);
  }
}
