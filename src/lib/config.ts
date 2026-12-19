import "server-only";
import { join, resolve } from "node:path";
import { resolveAppUrl, secureCookiesFor } from "./app-url.ts";

const env = process.env;
const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const supabase = Boolean(supabaseUrl && supabaseKey);

export const config = {
  mode: (supabase ? "supabase" : "local") as "supabase" | "local",
  supabaseUrl,
  supabaseKey,
  databaseUrl: env.DATABASE_URL ?? "",
  dataDir: resolve(env.DAYFLOW_DATA_DIR || join(process.cwd(), ".dayflow")),
  appUrl: resolveAppUrl(env),
  googleAuth: supabase && env.GOOGLE_AUTH_ENABLED === "1",
  requireVerification: env.LOCAL_REQUIRE_EMAIL_VERIFICATION === "1",
  openaiKey: env.OPENAI_API_KEY ?? "",
  openaiModel: env.OPENAI_MODEL || "gpt-5.4-mini",
  aiDailyLimit: Number(env.AI_DAILY_LIMIT || 50),
  cronSecret: env.CRON_SECRET ?? "",
  secureCookies: secureCookiesFor(env),
};

/** Local mode keeps accounts on this machine and must never serve a public deployment. */
export function assertModeAllowed() {
  if (config.mode !== "local" || env.NODE_ENV !== "production") return;
  if (env.VERCEL || env.DAYFLOW_ALLOW_LOCAL_MODE !== "1") {
    throw new Error("Supabase is not configured. Set the Supabase variables, or DAYFLOW_ALLOW_LOCAL_MODE=1 for use on your own computer.");
  }
}
