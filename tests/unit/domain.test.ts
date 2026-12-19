import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addDays, atMinutes, weekStart, weekday, zoned, zonedToUtc } from "../../src/lib/domain/time.ts";
import { addMonths, expandEvents, nextDate, type EventRow } from "../../src/lib/domain/recurrence.ts";
import { habitStats, type HabitRule } from "../../src/lib/domain/habits.ts";
import { elapsedSeconds, formatClock, remainingSeconds, type TimerState } from "../../src/lib/domain/timer.ts";
import { normalizeDomain } from "../../src/lib/domain/domains.ts";
import { layoutLanes } from "../../src/lib/domain/grid-layout.ts";
import { resolveAppUrl, secureCookiesFor } from "../../src/lib/app-url.ts";
import { eventInput, password, taskCreate, taskQuery } from "../../src/lib/schemas.ts";

describe("time", () => {
  it("converts wall-clock time across time zones", () => {
    assert.equal(zonedToUtc("2026-03-10", "09:00", "Asia/Kolkata").toISOString(), "2026-03-10T03:30:00.000Z");
    assert.equal(zonedToUtc("2026-07-01", "09:00", "America/New_York").toISOString(), "2026-07-01T13:00:00.000Z");
    assert.equal(zonedToUtc("2026-12-01", "09:00", "America/New_York").toISOString(), "2026-12-01T14:00:00.000Z");
  });
  it("round-trips on both sides of a daylight-saving change", () => {
    for (const day of ["2026-03-07", "2026-03-08", "2026-03-09", "2026-11-01"]) {
      const z = zoned(atMinutes(day, 12 * 60, "America/New_York"), "America/New_York");
      assert.deepEqual([z.date, z.time], [day, "12:00"]);
    }
  });
  it("does date arithmetic", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(weekday("2026-12-08"), 2);
    assert.equal(weekStart("2026-12-13"), "2026-12-07");
  });
});

describe("recurrence", () => {
  it("clamps monthly dates and skips weekends", () => {
    assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
    assert.equal(addMonths("2027-01-31", 2), "2027-03-31");
    assert.equal(nextDate("2026-12-11", "weekdays"), "2026-12-14");
    assert.equal(nextDate("2026-12-11", "weekly"), "2026-12-18");
  });
  it("keeps a recurring event at the same wall time across DST and honours its end", () => {
    const tz = "America/New_York";
    const event: EventRow = {
      id: "1", title: "Standup", location: "", reminder_minutes: null, recurrence: "daily", recurrence_until: "2026-03-09",
      starts_at: zonedToUtc("2026-03-06", "09:00", tz).toISOString(), ends_at: zonedToUtc("2026-03-06", "09:30", tz).toISOString(),
    };
    const out = expandEvents([event], zonedToUtc("2026-03-01", "00:00", tz), zonedToUtc("2026-04-01", "00:00", tz), tz);
    assert.deepEqual(out.map((o) => o.day), ["2026-03-06", "2026-03-07", "2026-03-08", "2026-03-09"]);
    assert.ok(out.every((o) => zoned(o.starts_at, tz).time === "09:00"));
  });
});

describe("habit streaks", () => {
  const daily: HabitRule = { frequency: "daily", days: [], weeklyTarget: 1, createdOn: "2026-12-01" };
  it("does not break the streak just because today is still open", () => {
    const s = habitStats(daily, ["2026-12-05", "2026-12-06", "2026-12-07"], "2026-12-08");
    assert.equal(s.current, 3);
  });
  it("breaks on a missed due day and remembers the longest run", () => {
    const s = habitStats(daily, ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-05"], "2026-12-06");
    assert.equal(s.current, 1);
    assert.equal(s.longest, 3);
  });
  it("ignores days a custom habit is not scheduled", () => {
    const mwf: HabitRule = { ...daily, frequency: "custom", days: [1, 3, 5] };
    assert.equal(habitStats(mwf, ["2026-12-02", "2026-12-04", "2026-12-07"], "2026-12-08").current, 3);
  });
  it("counts weeks for weekly targets", () => {
    const weekly: HabitRule = { frequency: "weekly", days: [], weeklyTarget: 2, createdOn: "2026-11-23" };
    const s = habitStats(weekly, ["2026-11-23", "2026-11-25", "2026-12-01", "2026-12-03"], "2026-12-08");
    assert.deepEqual([s.current, s.unit], [2, "week"]);
  });
  it("reports no rate (not zero) when nothing was due yet", () => {
    assert.equal(habitStats({ ...daily, createdOn: "2026-12-08" }, [], "2026-12-08").rate, null);
  });
});

describe("timer", () => {
  const base: TimerState = { status: "running", planned_seconds: 1500, started_at: "2026-12-08T10:00:00Z", paused_at: null, paused_seconds: 60, ended_at: null };
  it("excludes paused time", () => {
    assert.equal(elapsedSeconds(base, new Date("2026-12-08T10:10:00Z")), 540);
    assert.equal(remainingSeconds(base, new Date("2026-12-08T10:10:00Z")), 960);
  });
  it("freezes while paused and never goes negative", () => {
    assert.equal(elapsedSeconds({ ...base, paused_at: "2026-12-08T10:05:00Z" }, new Date("2026-12-08T12:00:00Z")), 240);
    assert.equal(remainingSeconds(base, new Date("2026-12-09T10:00:00Z")), 0);
    assert.equal(formatClock(3725), "1:02:05");
  });
});

describe("validation", () => {
  it("normalises blocked domains and rejects junk", () => {
    assert.equal(normalizeDomain("https://www.YouTube.com/watch?v=1"), "youtube.com");
    assert.equal(normalizeDomain("news.ycombinator.com"), "news.ycombinator.com");
    for (const bad of ["", "localhost", "javascript:alert(1)", "not a site", "file:///c:/x"]) assert.equal(normalizeDomain(bad), null, bad);
  });
  it("rejects bad input", () => {
    assert.equal(taskCreate.safeParse({ title: "  " }).success, false);
    assert.equal(taskCreate.safeParse({ title: "a", priority: 9 }).success, false);
    assert.equal(taskCreate.safeParse({ title: "a", dueDate: "2026-02-30" }).success, false);
    assert.equal(password.safeParse("short").success, false);
    assert.equal(eventInput.safeParse({ title: "x", startsAt: "2026-12-08T10:00:00Z", endsAt: "2026-12-08T09:00:00Z" }).success, false);
    assert.equal(taskQuery.safeParse({ sort: "id; drop table tasks" }).success, false);
  });
});

describe("timeline lanes", () => {
  // Minutes from midnight. 23 minutes is the drawn height of the smallest block.
  const at = (h: number, m = 0) => h * 60 + m;
  const lanesOf = (items: { id: string; from: number; to: number }[], min = 23) =>
    Object.fromEntries(layoutLanes(items, min).map((p) => [p.id, `${p.lane}/${p.lanes}`]));

  it("keeps back-to-back blocks of normal length in one full-width lane", () => {
    assert.deepEqual(lanesOf([{ id: "a", from: at(9), to: at(10) }, { id: "b", from: at(10), to: at(11) }]), { a: "0/1", b: "0/1" });
  });
  it("puts a short break beside the block that starts right after it instead of on top of it", () => {
    const out = lanesOf([
      { id: "task1", from: at(9), to: at(10) },
      { id: "break", from: at(10), to: at(10, 5) },
      { id: "task2", from: at(10, 5), to: at(11) },
    ]);
    assert.deepEqual(out, { task1: "0/1", break: "0/2", task2: "1/2" });
  });
  it("separates several very short items in a row", () => {
    const out = lanesOf([{ id: "x", from: at(12), to: at(12, 5) }, { id: "y", from: at(12, 5), to: at(12, 10) }, { id: "z", from: at(12, 10), to: at(12, 15) }]);
    assert.equal(new Set(Object.values(out)).size, 3, JSON.stringify(out));
  });
  it("lets a short item share a lane once its drawn box has ended", () => {
    assert.deepEqual(lanesOf([{ id: "s", from: at(9), to: at(9, 5) }, { id: "t", from: at(9, 30), to: at(10) }]), { s: "0/1", t: "0/1" });
  });
  it("still separates real overlaps", () => {
    assert.deepEqual(lanesOf([{ id: "a", from: at(9), to: at(11) }, { id: "b", from: at(10), to: at(12) }], 0), { a: "0/2", b: "1/2" });
  });
});

describe("public app address", () => {
  it("prefers APP_URL, falls back to the Vercel production domain, and only then to localhost", () => {
    assert.equal(resolveAppUrl({ APP_URL: "https://example.test/" }), "https://example.test");
    assert.equal(resolveAppUrl({ VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "dayflow-ai-self.vercel.app" }), "https://dayflow-ai-self.vercel.app");
    assert.equal(resolveAppUrl({ APP_URL: "https://custom.test", VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app" }), "https://custom.test");
    assert.equal(resolveAppUrl({ VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app" }), "http://localhost:3000", "only trusted on Vercel");
    assert.equal(resolveAppUrl({}), "http://localhost:3000");
  });
  it("uses secure cookies over https and always on Vercel", () => {
    assert.equal(secureCookiesFor({ APP_URL: "https://example.test" }), true);
    assert.equal(secureCookiesFor({ VERCEL: "1" }), true);
    assert.equal(secureCookiesFor({ APP_URL: "http://localhost:3000" }), false);
    assert.equal(secureCookiesFor({}), false);
  });
});
