"use client";

import { Check, Flame, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAction, useApi } from "@/components/providers";
import { Button, Card, Confirm, cx, EmptyState, ErrorState, Field, IconButton, IconTile, Modal, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/client/api";
import { dayLabel, WEEKDAYS } from "@/lib/client/format";
import { addDays, dateRange, weekday, weekStart } from "@/lib/domain/time";
import type { listHabits } from "@/lib/services/habits";

type Data = Awaited<ReturnType<typeof listHabits>>;
type Habit = Data["habits"][number];

const SUGGESTIONS = ["Reading", "Exercise", "Studying", "Meditation", "Drinking water", "Journaling"];
const WEEKS = 12;

export function HabitsView() {
  const { data, error, refetch } = useApi<Data>("habits");
  const [editing, setEditing] = useState<Habit | { name: string } | null>(null);
  const [removing, setRemoving] = useState<Habit | null>(null);
  const log = useAction((v: { id: string; day: string; done: boolean }) => api(`habits/${v.id}/log`, "POST", { day: v.day, done: v.done }));
  const remove = useAction((id: string) => api(`habits/${id}`, "DELETE"), { success: "Habit deleted", onDone: () => setRemoving(null) });

  if (error) return <ErrorState error={error} retry={refetch} />;
  if (!data) return <Skeleton rows={4} />;

  const today = data.today;
  const week = dateRange(addDays(today, -6), today);
  const history = dateRange(addDays(weekStart(today), -7 * (WEEKS - 1)), addDays(weekStart(today), 6));
  const due = (h: Habit, d: string) => h.frequency === "weekly" || h.frequency === "daily" || h.days.includes(weekday(d));

  return (
    <>
      <PageHeader title="Habits" icon={<Repeat size={22} />} subtitle="Small, repeated actions. Streaks use your time zone.">
        <Button variant="primary" onClick={() => setEditing({ name: "" })}><Plus size={16} /> New habit</Button>
      </PageHeader>

      {data.habits.length === 0 && (
        <div className="card">
          <EmptyState icon={<Repeat size={28} />} title="Start your first habit">
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => <Button key={s} small onClick={() => setEditing({ name: s })}>{s}</Button>)}
            </div>
          </EmptyState>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {data.habits.map((h) => {
          const done = new Set(h.history);
          return (
            <Card key={h.id} title={<span className="flex items-center gap-3"><IconTile tone="warn"><Flame size={20} /></IconTile><span className="min-w-0 break-words">{h.name}</span></span>} action={
              <div className="flex">
                <IconButton label={`Edit ${h.name}`} onClick={() => setEditing(h)}><Pencil size={15} /></IconButton>
                <IconButton label={`Delete ${h.name}`} onClick={() => setRemoving(h)}><Trash2 size={15} /></IconButton>
              </div>
            }>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
                <span className="rounded-full bg-warn-soft px-2.5 py-1 font-semibold text-warn">{h.stats.current} {h.stats.unit} streak</span>
                <span>Best {h.stats.longest}</span>
                <span>{h.stats.rate === null ? "No rate yet" : `${Math.round(h.stats.rate * 100)}% recently`}</span>
                <span>{h.frequency === "daily" ? "Every day" : h.frequency === "weekly" ? `${h.weekly_target}× a week` : h.days.map((d) => WEEKDAYS[d]).join(" ")}</span>
              </div>

              <div className="mt-4 flex items-center gap-3 text-xs text-muted">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-accent-soft" role="progressbar" aria-label={`${h.name}: check-ins in the last 7 days`}
                  aria-valuemin={0} aria-valuemax={7} aria-valuenow={week.filter((d) => done.has(d)).length}>
                  <div className="h-full rounded-full bg-success-vivid" style={{ width: `${(week.filter((d) => done.has(d)).length / 7) * 100}%` }} />
                </div>
                {week.filter((d) => done.has(d)).length} of last 7 days
              </div>

              <div className="mt-3 grid grid-cols-7 gap-1">
                {week.map((d) => {
                  const on = done.has(d);
                  return (
                    <button key={d} type="button" aria-pressed={on} aria-label={`${h.name} on ${dayLabel(d)}`}
                      onClick={() => log.mutate({ id: h.id, day: d, done: !on })}
                      className={cx("flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border text-[11px] font-medium transition-colors",
                        on ? "border-accent bg-accent text-on-accent" : due(h, d) ? "border-line hover:bg-accent-soft" : "border-transparent text-muted")}>
                      <span>{d === today ? "Today" : dayLabel(d, { weekday: "short" })}</span>
                      {on ? <Check size={14} /> : <span>{Number(d.slice(8))}</span>}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 overflow-x-auto" role="img" aria-label={`Completion history for the last ${WEEKS} weeks: ${h.history.length} check-ins`}>
                <div className="grid w-max grid-flow-col grid-rows-7 gap-0.5">
                  {history.map((d) => (
                    <div key={d} title={`${dayLabel(d)}${done.has(d) ? " — done" : ""}`}
                      className={cx("size-2.5 rounded-sm", d > today ? "bg-transparent" : done.has(d) ? "bg-chart-1" : "bg-surface-2")} />
                  ))}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing && "id" in editing ? "Edit habit" : "New habit"}>
        {editing && <HabitForm habit={editing} onClose={() => setEditing(null)} />}
      </Modal>
      <Confirm open={!!removing} title={`Delete “${removing?.name}”?`} message="Its check-in history will be removed too."
        busy={remove.isPending} onClose={() => setRemoving(null)} onConfirm={() => remove.mutate(removing!.id)} />
    </>
  );
}

function HabitForm({ habit, onClose }: { habit: Habit | { name: string }; onClose: () => void }) {
  const existing = "id" in habit ? habit : null;
  const [frequency, setFrequency] = useState(existing?.frequency ?? "daily");
  const [days, setDays] = useState(existing?.days ?? [1, 2, 3, 4, 5]);
  const save = useAction((body: object) => api(existing ? `habits/${existing.id}` : "habits", existing ? "PUT" : "POST", body),
    { success: "Habit saved", onDone: onClose });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    save.mutate({
      name: String(f.get("name")),
      frequency,
      days: frequency === "custom" ? days : [0, 1, 2, 3, 4, 5, 6],
      weeklyTarget: frequency === "weekly" ? Number(f.get("target")) : 1,
      reminderTime: String(f.get("reminder")) || null,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Habit"><input name="name" className="input" required maxLength={100} defaultValue={habit.name} autoFocus /></Field>
      <Field label="Frequency">
        <select className="input" value={frequency} onChange={(e) => setFrequency(e.target.value as typeof frequency)}>
          <option value="daily">Every day</option><option value="weekly">A number of times a week</option><option value="custom">Specific days</option>
        </select>
      </Field>
      {frequency === "weekly" && (
        <Field label="Times per week"><input type="number" name="target" className="input" min={1} max={7} defaultValue={existing?.weekly_target ?? 3} /></Field>
      )}
      {frequency === "custom" && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Days">
          {WEEKDAYS.map((d, i) => (
            <button key={d} type="button" aria-pressed={days.includes(i)} onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort())}
              className={cx("min-h-9 rounded-lg border px-3 text-sm", days.includes(i) ? "border-accent bg-accent-soft text-accent-strong" : "border-line text-muted")}>{d}</button>
          ))}
        </div>
      )}
      <Field label="Reminder time" hint="Optional"><input type="time" name="reminder" className="input" defaultValue={existing?.reminder_time ?? ""} /></Field>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" busy={save.isPending} disabled={frequency === "custom" && !days.length}>Save habit</Button>
      </div>
    </form>
  );
}
