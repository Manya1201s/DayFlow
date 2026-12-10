import { addDays, weekStart, weekday } from "./time.ts";

export interface HabitRule {
  frequency: "daily" | "weekly" | "custom";
  days: number[];
  weeklyTarget: number;
  createdOn: string;
}

export interface HabitStats {
  current: number;
  longest: number;
  /** Unit of the streak counts. */
  unit: "day" | "week";
  /** Share of expected check-ins done in the last 30 days; null when nothing was due yet. */
  rate: number | null;
}

export function isDueOn(rule: HabitRule, date: string): boolean {
  if (rule.frequency === "weekly") return true;
  return rule.frequency === "daily" || rule.days.includes(weekday(date));
}

export function habitStats(rule: HabitRule, logs: Iterable<string>, today: string): HabitStats {
  const done = new Set(logs);
  // Back-dated check-ins extend the history before the creation date.
  const first = [rule.createdOn, ...done].sort()[0];
  return rule.frequency === "weekly" ? weekly(rule, done, first, today) : daily(rule, done, first, today);
}

function daily(rule: HabitRule, done: Set<string>, first: string, today: string): HabitStats {
  let run = 0;
  let longest = 0;
  for (let d = first; d <= today; d = addDays(d, 1)) {
    if (!isDueOn(rule, d)) continue;
    if (done.has(d)) longest = Math.max(longest, ++run);
    else if (d !== today) run = 0; // today is still open
  }
  let due = 0;
  let hit = 0;
  const since = [first, addDays(today, -29)].sort()[1];
  for (let d = since; d <= today; d = addDays(d, 1)) {
    if (!isDueOn(rule, d) || (d === today && !done.has(d))) continue;
    due++;
    if (done.has(d)) hit++;
  }
  return { current: run, longest, unit: "day", rate: due ? hit / due : null };
}

function weekly(rule: HabitRule, done: Set<string>, first: string, today: string): HabitStats {
  const perWeek = new Map<string, number>();
  for (const d of done) perWeek.set(weekStart(d), (perWeek.get(weekStart(d)) ?? 0) + 1);
  const thisWeek = weekStart(today);
  let run = 0;
  let longest = 0;
  for (let w = weekStart(first); w <= thisWeek; w = addDays(w, 7)) {
    if ((perWeek.get(w) ?? 0) >= rule.weeklyTarget) longest = Math.max(longest, ++run);
    else if (w !== thisWeek) run = 0;
  }
  let expected = 0;
  let hit = 0;
  for (let w = thisWeek, i = 0; i < 4 && w >= weekStart(first); w = addDays(w, -7), i++) {
    const count = Math.min(perWeek.get(w) ?? 0, rule.weeklyTarget);
    if (w === thisWeek && count < rule.weeklyTarget) continue;
    expected += rule.weeklyTarget;
    hit += count;
  }
  return { current: run, longest, unit: "week", rate: expected ? hit / expected : null };
}
