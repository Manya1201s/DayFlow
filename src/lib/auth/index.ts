import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { assertModeAllowed, config } from "../config";
import { getDb } from "../db";
import { AppError, ensureProfile } from "../services/common.ts";
import * as local from "./local.ts";

export interface User { id: string; email: string; sessionId: string | null }

const COOKIE = "df_session";
const localOptions = () => ({ dataDir: config.dataDir, appUrl: config.appUrl, requireVerification: config.requireVerification });

async function supabase() {
  const jar = await cookies();
  return createServerClient(config.supabaseUrl, config.supabaseKey, {
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: config.secureCookies },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        // Server Components cannot set cookies; proxy.ts refreshes them instead.
        try { for (const c of list) jar.set(c.name, c.value, c.options); } catch {}
      },
    },
  });
}

const fail = (message: string, status = 400) => new AppError(status, message);

export async function getUser(): Promise<User | null> {
  assertModeAllowed();
  if (config.mode === "supabase") {
    const { data } = await (await supabase()).auth.getUser();
    return data.user ? { id: data.user.id, email: data.user.email ?? "", sessionId: null } : null;
  }
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? local.sessionUser(await getDb(), token) : null;
}

async function startLocalSession(userId: string) {
  const token = await local.createSession(await getDb(), userId, (await headers()).get("user-agent") ?? "");
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: config.secureCookies, path: "/", maxAge: local.SESSION_DAYS * 86400,
  });
}

async function initProfile(userId: string, name: string) {
  const db = await getDb();
  await db.asUser(userId, (q) => ensureProfile({ q, userId, now: new Date() }, name));
}

export async function register(email: string, password: string, name: string) {
  if (config.mode === "supabase") {
    const client = await supabase();
    const { data, error } = await client.auth.signUp({
      email, password,
      options: { data: { name }, emailRedirectTo: `${config.appUrl}/api/auth/callback?next=/onboarding` },
    });
    if (error) throw fail(error.message);
    if (data.session && data.user) await initProfile(data.user.id, name);
    return { needsVerification: !data.session };
  }
  const { userId, needsVerification } = await local.register(await getDb(), localOptions(), email, password);
  await initProfile(userId, name);
  if (!needsVerification) await startLocalSession(userId);
  return { needsVerification };
}

export async function login(email: string, password: string) {
  if (config.mode === "supabase") {
    const { error } = await (await supabase()).auth.signInWithPassword({ email, password });
    if (error) throw fail(error.message, 401);
    return;
  }
  await startLocalSession(await local.checkCredentials(await getDb(), localOptions(), email, password));
}

export async function logout() {
  if (config.mode === "supabase") {
    await (await supabase()).auth.signOut({ scope: "local" });
    return;
  }
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await local.endSession(await getDb(), token);
  jar.delete(COOKIE);
}

/** Handles email links and the OAuth redirect. Returns the path to continue to. */
export async function handleCallback(params: URLSearchParams): Promise<string> {
  const requested = params.get("next") ?? "/dashboard";
  // Only same-site paths: never redirect to another origin.
  const next = /^\/(?![/\\])[\w\-/?=&]*$/.test(requested) ? requested : "/dashboard";
  if (config.mode === "supabase") {
    const client = await supabase();
    const code = params.get("code");
    const tokenHash = params.get("token_hash");
    const { error } = code
      ? await client.auth.exchangeCodeForSession(code)
      : tokenHash
        ? await client.auth.verifyOtp({ token_hash: tokenHash, type: (params.get("type") ?? "email") as "email" })
        : { error: new Error("Missing code") };
    return error ? "/login?error=link" : next;
  }
  const token = params.get("verify");
  if (!token) return "/login?error=link";
  try {
    await startLocalSession(await local.verifyEmail(await getDb(), token));
    return "/onboarding";
  } catch {
    return "/login?error=link";
  }
}

export async function googleUrl() {
  if (!config.googleAuth) throw fail("Google sign-in is not configured", 404);
  const { data, error } = await (await supabase()).auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${config.appUrl}/api/auth/callback`, skipBrowserRedirect: true },
  });
  if (error || !data.url) throw fail(error?.message ?? "Could not start Google sign-in");
  return data.url;
}

export async function requestReset(email: string) {
  if (config.mode === "supabase") {
    const { error } = await (await supabase()).auth.resetPasswordForEmail(email, {
      redirectTo: `${config.appUrl}/api/auth/callback?next=/reset-password`,
    });
    if (error) console.error("[auth] reset request failed:", error.message);
    return;
  }
  await local.requestReset(await getDb(), localOptions(), email);
}

export async function resetPassword(password: string, token: string | null) {
  if (config.mode === "supabase") {
    // The emailed link already signed the user in through the callback.
    const { error } = await (await supabase()).auth.updateUser({ password });
    if (error) throw fail(error.message);
    return;
  }
  if (!token) throw fail("This link is invalid or has expired. Request a new one.");
  await local.resetPassword(await getDb(), token, password);
}

async function verifyCurrent(user: User, password: string) {
  if (config.mode === "supabase") {
    const { error } = await (await supabase()).auth.signInWithPassword({ email: user.email, password });
    if (error) throw fail("Your current password is incorrect", 403);
    return;
  }
  await local.assertPassword(await getDb(), user.id, password);
}

export async function changePassword(user: User, current: string, next: string) {
  if (config.mode === "supabase") {
    await verifyCurrent(user, current);
    const { error } = await (await supabase()).auth.updateUser({ password: next });
    if (error) throw fail(error.message);
    return;
  }
  await local.changePassword(await getDb(), user.id, user.sessionId!, current, next);
}

export async function listSessions(user: User) {
  if (config.mode === "supabase") return null; // Supabase does not expose a session list
  const sessions = await local.listSessions(await getDb(), user.id);
  return sessions.map((s) => ({ ...s, current: s.id === user.sessionId }));
}

export async function revokeSession(user: User, sessionId: string | null) {
  if (config.mode === "supabase") {
    const { error } = await (await supabase()).auth.signOut({ scope: "others" });
    if (error) throw fail(error.message);
    return;
  }
  if (sessionId) await local.revokeSession(await getDb(), user.id, sessionId);
}

export async function deleteAccount(user: User, password: string) {
  await verifyCurrent(user, password);
  const db = await getDb();
  // Every user table cascades from auth.users.
  await db.asSystem((q) => q("delete from auth.users where id = $1", [user.id]));
  await logout().catch(() => {});
}
