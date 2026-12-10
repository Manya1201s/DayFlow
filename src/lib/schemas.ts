// Request validation shared by the API and the AI tools.
import { z } from "zod";
import { isValidTimeZone } from "./domain/time.ts";

export const uuid = z.uuid();
export const date = z.iso.date();
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
export const instant = z.iso.datetime({ offset: true });
export const recurrence = z.enum(["daily", "weekdays", "weekly", "monthly"]);

export const taskFields = {
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.string().max(5000),
  dueDate: date.nullable(),
  dueTime: hhmm.nullable(),
  priority: z.int().min(1).max(4),
  category: z.string().trim().max(60),
  tags: z.array(z.string().trim().min(1).max(30)).max(10),
  estimateMinutes: z.int().min(5).max(1440),
  recurrence: recurrence.nullable(),
};

const optionalTask = z.object(taskFields).partial();

export const taskCreate = optionalTask.extend({
  title: taskFields.title,
  dependsOn: z.array(uuid).max(20).optional(),
  subtasks: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
});
export const taskUpdate = optionalTask.extend({
  status: z.enum(["todo", "in_progress", "done"]).optional(),
  archived: z.boolean().optional(),
  dependsOn: z.array(uuid).max(20).optional(),
});
export const subtaskCreate = z.object({ title: z.string().trim().min(1).max(200) });
export const subtaskUpdate = z.object({ done: z.boolean() });

export const taskQuery = z.object({
  view: z.enum(["all", "today", "upcoming", "overdue", "completed", "archived"]).default("all"),
  q: z.string().max(100).optional(),
  category: z.string().max(60).optional(),
  priority: z.coerce.number().int().min(1).max(4).optional(),
  sort: z.enum(["due", "priority", "created", "title"]).default("due"),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export const eventInput = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  location: z.string().max(200).default(""),
  startsAt: instant,
  endsAt: instant,
  recurrence: recurrence.nullable().default(null),
  recurrenceUntil: date.nullable().default(null),
  reminderMinutes: z.int().min(0).max(10080).nullable().default(null),
}).refine((e) => Date.parse(e.endsAt) > Date.parse(e.startsAt), { message: "End must be after start", path: ["endsAt"] })
  .refine((e) => Date.parse(e.endsAt) - Date.parse(e.startsAt) <= 7 * 86_400_000, { message: "Events can last at most 7 days", path: ["endsAt"] });

export const dayQuery = z.object({ day: date });
export const rangeQuery = z.object({ from: date, to: date })
  .refine((r) => r.to >= r.from && Date.parse(r.to) - Date.parse(r.from) <= 62 * 86_400_000, "Invalid date range");

export const blockInput = z.object({
  taskId: uuid.nullable(),
  kind: z.enum(["task", "break"]),
  title: z.string().min(1).max(200),
  start: instant,
  end: instant,
});

export const planRequest = z.object({ day: date, span: z.union([z.literal(1), z.literal(7)]).default(1), includeNonWorkDays: z.boolean().default(false) });
export const saveSchedules = z.object({
  schedules: z.array(z.object({ day: date, blocks: z.array(blockInput).max(100) })).min(1).max(7),
  reason: z.enum(["generated", "edited", "rescheduled"]).default("edited"),
});

export const focusStart = z.object({
  taskId: uuid.nullable().default(null),
  kind: z.enum(["focus", "break"]).default("focus"),
  minutes: z.int().min(1).max(240),
  requestId: uuid,
});
export const focusAction = z.object({ action: z.enum(["pause", "resume", "complete", "cancel", "reset"]) });

const days = z.array(z.int().min(0).max(6)).min(1).max(7);
export const habitInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  frequency: z.enum(["daily", "weekly", "custom"]).default("daily"),
  days: days.default([0, 1, 2, 3, 4, 5, 6]),
  weeklyTarget: z.int().min(1).max(7).default(1),
  reminderTime: hhmm.nullable().default(null),
});
export const habitLog = z.object({ day: date, done: z.boolean() });

export const timeZone = z.string().max(64).refine(isValidTimeZone, "Unknown time zone");
export const profileUpdate = z.object({
  name: z.string().trim().max(80),
  timezone: timeZone,
  language: z.string().trim().min(1).max(40),
  avatar: z.string().max(200_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, "Unsupported image").nullable(),
}).partial();

export const preferencesUpdate = z.object({
  workDays: z.array(z.int().min(0).max(6)).max(7),
  workStart: hhmm, workEnd: hhmm, wakeTime: hhmm, sleepTime: hhmm,
  focusMinutes: z.int().min(15).max(180),
  breakMinutes: z.int().min(0).max(60),
  planningStyle: z.enum(["balanced", "deadline", "priority", "quick-wins"]),
  goals: z.string().max(1000),
  theme: z.enum(["system", "light", "dark"]),
  notifyTasks: z.boolean(), notifyOverdue: z.boolean(), notifyEvents: z.boolean(),
  notifyHabits: z.boolean(), notifyFocus: z.boolean(), notifySchedule: z.boolean(),
  taskLeadMinutes: z.int().min(0).max(10080),
}).partial();

export const onboarding = z.object({
  profile: profileUpdate,
  preferences: preferencesUpdate,
  commitments: z.array(z.object({ title: z.string().trim().min(1).max(200), start: hhmm, end: hhmm, days: z.enum(["daily", "weekdays"]) })
    .refine((c) => c.end > c.start, "A commitment must end after it starts")).max(10).default([]),
});

export const siteInput = z.object({ domain: z.string().min(1).max(300), listName: z.string().trim().min(1).max(60).default("Default") });
export const siteUpdate = z.object({ enabled: z.boolean() });

export const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address"));
export const password = z.string().min(8, "Use at least 8 characters").max(128);
