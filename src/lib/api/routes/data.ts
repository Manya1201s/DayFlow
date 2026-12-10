import { z } from "zod";
import { config } from "../../config";
import * as s from "../../schemas.ts";
import * as account from "../../services/account.ts";
import { analytics } from "../../services/analytics.ts";
import { AppError, ensureProfile, getPreferences } from "../../services/common.ts";
import { dashboard } from "../../services/dashboard.ts";
import * as events from "../../services/events.ts";
import * as focus from "../../services/focus.ts";
import * as habits from "../../services/habits.ts";
import * as notifications from "../../services/notifications.ts";
import * as planner from "../../services/planner.ts";
import * as tasks from "../../services/tasks.ts";
import { route } from "../router";

route("GET", "me", {}, ({ run, user }) => run(async (ctx) => ({
  email: user.email, profile: await ensureProfile(ctx), preferences: await getPreferences(ctx),
})));
route("GET", "dashboard", {}, ({ run }) => run(async (ctx) => { await ensureProfile(ctx); return dashboard(ctx); }));
route("POST", "onboarding", { body: s.onboarding }, ({ run, body }) => run((ctx) => account.completeOnboarding(ctx, body)));
route("PATCH", "profile", { body: s.profileUpdate }, ({ run, body }) => run((ctx) => account.updateProfile(ctx, body)));
route("PATCH", "preferences", { body: s.preferencesUpdate }, ({ run, body }) => run((ctx) => account.updatePreferences(ctx, body)));

route("GET", "tasks", { query: s.taskQuery }, ({ run, query }) => run((ctx) => tasks.listTasks(ctx, query)));
route("POST", "tasks", { body: s.taskCreate }, ({ run, body }) => run((ctx) => tasks.createTask(ctx, body)));
route("GET", "tasks/:id", {}, ({ run, params }) => run((ctx) => tasks.getTaskDetail(ctx, params.id)));
route("PATCH", "tasks/:id", { body: s.taskUpdate }, ({ run, params, body }) => run((ctx) => tasks.updateTask(ctx, params.id, body)));
route("DELETE", "tasks/:id", {}, ({ run, params }) => run((ctx) => tasks.deleteTask(ctx, params.id)));
route("POST", "tasks/:id/duplicate", {}, ({ run, params }) => run((ctx) => tasks.duplicateTask(ctx, params.id)));
route("POST", "tasks/:id/subtasks", { body: s.subtaskCreate }, ({ run, params, body }) => run((ctx) => tasks.addSubtask(ctx, params.id, body.title)));
route("PATCH", "subtasks/:id", { body: s.subtaskUpdate }, ({ run, params, body }) => run((ctx) => tasks.updateSubtask(ctx, params.id, body.done)));
route("DELETE", "subtasks/:id", {}, ({ run, params }) => run((ctx) => tasks.deleteSubtask(ctx, params.id)));

route("GET", "agenda", { query: s.rangeQuery }, ({ run, query }) => run((ctx) => events.agenda(ctx, query.from, query.to)));
route("GET", "events/:id", {}, ({ run, params }) => run((ctx) => events.getEvent(ctx, params.id)));
route("POST", "events", { body: s.eventInput }, ({ run, body }) => run((ctx) => events.createEvent(ctx, body)));
route("PUT", "events/:id", { body: s.eventInput }, ({ run, params, body }) => run((ctx) => events.updateEvent(ctx, params.id, body)));
route("DELETE", "events/:id", {}, ({ run, params }) => run((ctx) => events.deleteEvent(ctx, params.id)));

route("GET", "schedule", { query: s.dayQuery }, ({ run, query }) => run((ctx) => planner.getSchedule(ctx, query.day)));
route("POST", "schedule/generate", { body: s.planRequest }, ({ run, body }) => run((ctx) => planner.proposeSchedule(ctx, body)));
route("PUT", "schedule", { body: s.saveSchedules }, ({ run, body }) => run((ctx) => planner.saveSchedule(ctx, body)));
route("POST", "schedule/undo", { body: s.dayQuery }, ({ run, body }) => run((ctx) => planner.undoSchedule(ctx, body.day)));
route("POST", "schedule/reschedule", { body: s.dayQuery }, ({ run, body }) => run((ctx) => planner.proposeReschedule(ctx, body.day)));

route("GET", "focus", {}, ({ run }) => run(async (ctx) => ({ ...(await focus.activeSession(ctx)), recent: await focus.recentSessions(ctx), today: await focus.focusToday(ctx) })));
route("POST", "focus", { body: s.focusStart }, ({ run, body }) => run((ctx) => focus.startSession(ctx, body)));
route("POST", "focus/:id", { body: s.focusAction }, ({ run, params, body }) => run((ctx) => focus.actOnSession(ctx, params.id, body.action)));

route("GET", "habits", {}, ({ run }) => run((ctx) => habits.listHabits(ctx)));
route("POST", "habits", { body: s.habitInput }, ({ run, body }) => run((ctx) => habits.createHabit(ctx, body)));
route("PUT", "habits/:id", { body: s.habitInput }, ({ run, params, body }) => run((ctx) => habits.updateHabit(ctx, params.id, body)));
route("DELETE", "habits/:id", {}, ({ run, params }) => run((ctx) => habits.deleteHabit(ctx, params.id)));
route("POST", "habits/:id/log", { body: s.habitLog }, ({ run, params, body }) => run((ctx) => habits.logHabit(ctx, params.id, body.day, body.done)));

route("GET", "analytics", { query: z.object({ days: z.coerce.number().int().min(1).max(90).default(7) }) },
  ({ run, query }) => run((ctx) => analytics(ctx, query.days)));

route("GET", "notifications", { query: z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), offset: z.coerce.number().int().min(0).default(0) }) },
  ({ run, query }) => run(async (ctx) => {
    await notifications.generateReminders(ctx);
    return notifications.listNotifications(ctx, query.limit, query.offset);
  }));
route("POST", "notifications/read", { body: z.object({ id: s.uuid.nullable() }) }, ({ run, body }) => run((ctx) => notifications.markRead(ctx, body.id)));

// For deployments: call every few minutes so reminders exist even when no tab is open.
route("GET", "cron/notifications", { auth: "public" }, async ({ db, req }) => {
  if (!config.cronSecret || req.headers.get("authorization") !== `Bearer ${config.cronSecret}`) throw new AppError(401, "Unauthorized");
  const users = await db.asSystem((q) => q<{ user_id: string }>("select user_id from profiles"));
  for (const { user_id } of users) {
    await db.asUser(user_id, (q) => notifications.generateReminders({ q, userId: user_id, now: new Date() }));
  }
  return { processed: users.length };
});

route("GET", "blocked-sites", {}, ({ run }) => run(async (ctx) => ({ sites: await account.listSites(ctx) })));
route("POST", "blocked-sites", { body: s.siteInput }, ({ run, body }) => run((ctx) => account.addSite(ctx, body)));
route("PATCH", "blocked-sites/:id", { body: s.siteUpdate }, ({ run, params, body }) => run((ctx) => account.toggleSite(ctx, params.id, body.enabled)));
route("DELETE", "blocked-sites/:id", {}, ({ run, params }) => run((ctx) => account.removeSite(ctx, params.id)));

route("POST", "extension/token", {}, ({ run }) => run((ctx) => account.createExtensionToken(ctx)));
route("DELETE", "extension/token", {}, ({ run }) => run((ctx) => account.revokeExtensionToken(ctx)));

// Endpoints the browser extension calls with its bearer token.
route("GET", "extension/state", { auth: "extension" }, ({ run }) => run(async (ctx) => ({
  ...(await focus.activeSession(ctx)),
  sites: (await account.listSites(ctx)).filter((x) => x.enabled).map((x) => x.domain),
})));
route("POST", "extension/sites", { auth: "extension", body: s.siteInput }, ({ run, body }) => run((ctx) => account.addSite(ctx, body)));
route("POST", "extension/focus", { auth: "extension", body: s.focusStart }, ({ run, body }) => run((ctx) => focus.startSession(ctx, body)));
route("POST", "extension/focus/:id", { auth: "extension", body: s.focusAction }, ({ run, params, body }) => run((ctx) => focus.actOnSession(ctx, params.id, body.action)));

route("GET", "account/export", {}, ({ run, user }) => run(async (ctx) =>
  new Response(JSON.stringify(await account.exportData(ctx, user.email), null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="dayflow-export-${ctx.now.toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  })));
