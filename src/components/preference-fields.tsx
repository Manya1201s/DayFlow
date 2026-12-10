"use client";

import { WEEKDAYS } from "@/lib/client/format";
import type { Preferences } from "@/lib/services/common";
import { cx, Field } from "./ui";

/** Scheduling preferences, shared by onboarding and settings. */
export function PreferenceFields({ value, onChange }: { value: Preferences; onChange: (p: Preferences) => void }) {
  const set = <K extends keyof Preferences>(key: K, v: Preferences[K]) => onChange({ ...value, [key]: v });
  const time = (key: "work_start" | "work_end" | "wake_time" | "sleep_time", label: string) => (
    <Field label={label}><input type="time" className="input" required value={value[key]} onChange={(e) => e.target.value && set(key, e.target.value)} /></Field>
  );
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="label">Working or study days</legend>
        <div className="flex flex-wrap gap-1">
          {WEEKDAYS.map((day, i) => {
            const on = value.work_days.includes(i);
            return (
              <button key={day} type="button" aria-pressed={on}
                onClick={() => set("work_days", on ? value.work_days.filter((d) => d !== i) : [...value.work_days, i].sort())}
                className={cx("min-h-9 rounded-lg border px-3 text-sm", on ? "border-accent bg-accent-soft text-accent-strong" : "border-line text-muted")}>
                {day}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        {time("work_start", "Work starts")}
        {time("work_end", "Work ends")}
        {time("wake_time", "Wake up")}
        {time("sleep_time", "Go to sleep")}
        <Field label="Focus block (minutes)">
          <input type="number" className="input" min={15} max={180} step={5} value={value.focus_minutes} onChange={(e) => set("focus_minutes", Number(e.target.value))} />
        </Field>
        <Field label="Break (minutes)">
          <input type="number" className="input" min={0} max={60} step={5} value={value.break_minutes} onChange={(e) => set("break_minutes", Number(e.target.value))} />
        </Field>
      </div>
      <Field label="Planning style">
        <select className="input" value={value.planning_style} onChange={(e) => set("planning_style", e.target.value as Preferences["planning_style"])}>
          <option value="balanced">Balanced — urgency and priority</option>
          <option value="deadline">Deadlines first</option>
          <option value="priority">Priority first</option>
          <option value="quick-wins">Quick wins first</option>
        </select>
      </Field>
      <Field label="Productivity goals" hint="Optional. The AI coach reads this.">
        <textarea className="input" rows={2} maxLength={1000} value={value.goals} onChange={(e) => set("goals", e.target.value)} />
      </Field>
    </div>
  );
}

export const readPreferences = (p: Preferences) => ({
  workDays: p.work_days, workStart: p.work_start, workEnd: p.work_end, wakeTime: p.wake_time, sleepTime: p.sleep_time,
  focusMinutes: p.focus_minutes, breakMinutes: p.break_minutes, planningStyle: p.planning_style, goals: p.goals,
});
