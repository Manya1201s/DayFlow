import { z } from "zod";
import * as auth from "../../auth";
import { config } from "../../config";
import { rateLimit } from "../../ratelimit.ts";
import { email, password } from "../../schemas.ts";
import { route } from "../router";

route("GET", "health", { auth: "public" }, async ({ db }) => {
  await db.asSystem((q) => q("select 1"));
  return { status: "ok" };
});

route("GET", "config", { auth: "public" }, async () => ({
  mode: config.mode, google: config.googleAuth, ai: Boolean(config.openaiKey), verification: config.requireVerification,
}));

route("POST", "auth/register", { auth: "public", body: z.object({ email, password, name: z.string().trim().max(80).default("") }) }, async ({ db, body, ip }) => {
  await rateLimit(db, `register:${ip}`, 30, 3600);
  return auth.register(body.email, body.password, body.name);
});

route("POST", "auth/login", { auth: "public", body: z.object({ email, password: z.string().min(1).max(128) }) }, async ({ db, body, ip }) => {
  await rateLimit(db, `login:${body.email}`, 10, 900);
  await rateLimit(db, `login-ip:${ip}`, 100, 900);
  await auth.login(body.email, body.password);
});

route("POST", "auth/logout", { auth: "public" }, async () => { await auth.logout(); });

route("POST", "auth/forgot", { auth: "public", body: z.object({ email }) }, async ({ db, body, ip }) => {
  await rateLimit(db, `forgot:${body.email}`, 3, 3600);
  await rateLimit(db, `forgot-ip:${ip}`, 20, 3600);
  await auth.requestReset(body.email);
});

route("POST", "auth/reset", { auth: "public", body: z.object({ password, token: z.string().max(100).nullable().default(null) }) }, async ({ db, body, ip }) => {
  await rateLimit(db, `reset:${ip}`, 20, 3600);
  await auth.resetPassword(body.password, body.token);
});

route("POST", "auth/google", { auth: "public" }, async () => ({ url: await auth.googleUrl() }));

route("GET", "auth/callback", { auth: "public" }, async ({ req }) => {
  const next = await auth.handleCallback(new URL(req.url).searchParams);
  return new Response(null, { status: 303, headers: { Location: next } });
});

route("POST", "account/password", { body: z.object({ current: z.string().min(1).max(128), next: password }) }, async ({ db, user, body }) => {
  await rateLimit(db, `password:${user.id}`, 10, 900);
  await auth.changePassword(user, body.current, body.next);
});

route("GET", "account/sessions", {}, async ({ user }) => ({ sessions: await auth.listSessions(user) }));
route("DELETE", "account/sessions", {}, async ({ user }) => { await auth.revokeSession(user, null); });
route("DELETE", "account/sessions/:sessionId", {}, async ({ user, params }) => { await auth.revokeSession(user, params.sessionId); });

route("POST", "account/delete", { body: z.object({ password: z.string().min(1).max(128), confirm: z.literal("DELETE") }) }, async ({ db, user, body }) => {
  await rateLimit(db, `delete:${user.id}`, 5, 900);
  await auth.deleteAccount(user, body.password);
});
