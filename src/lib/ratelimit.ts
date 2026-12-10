import type { Db } from "./db/core.ts";
import { AppError } from "./services/common.ts";

/** Fixed-window limiter stored in the database so it holds across server instances. */
export async function rateLimit(db: Db, key: string, limit: number, windowSeconds: number) {
  const [{ count }] = await db.asSystem((q) => q<{ count: number }>(
    `insert into rate_limits (key, window_start, count) values ($1, now(), 1)
     on conflict (key) do update set
       count = case when rate_limits.window_start < now() - make_interval(secs => $2::int) then 1 else rate_limits.count + 1 end,
       window_start = case when rate_limits.window_start < now() - make_interval(secs => $2::int) then now() else rate_limits.window_start end
     returning count`, [key, windowSeconds]));
  if (count > limit) throw new AppError(429, "Too many requests. Please wait a while and try again.");
}
