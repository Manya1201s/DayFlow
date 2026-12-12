"use client";

import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { EventDialog, type EventTarget } from "@/components/event-dialog";
import { useMe } from "@/components/me";
import { useAction, useApi, useToast } from "@/components/providers";
import { TaskDialog } from "@/components/task-dialog";
import { TimeGrid, type GridItem } from "@/components/time-grid";
import { Button, cx, EmptyState, ErrorState, IconButton, PageHeader, Skeleton, Tabs } from "@/components/ui";
import { api } from "@/lib/client/api";
import { dayLabel, timeOf } from "@/lib/client/format";
import { addMonths } from "@/lib/domain/recurrence";
import { addDays, dateRange, today, weekStart, zoned } from "@/lib/domain/time";
import type { agenda } from "@/lib/services/events";

type Agenda = Awaited<ReturnType<typeof agenda>>;
type Mode = "day" | "week" | "month" | "agenda";

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function CalendarView() {
  const { profile } = useMe();
  const tz = profile.timezone;
  const toast = useToast();
  const current = today(tz);
  const [mode, setMode] = useState<Mode>("week");
  const [anchor, setAnchor] = useState(current);
  const [target, setTarget] = useState<EventTarget | null>(null);
  const [taskId, setTaskId] = useState<string>();

  const monthStart = `${anchor.slice(0, 7)}-01`;
  const [from, to] = mode === "day" ? [anchor, anchor]
    : mode === "week" ? [weekStart(anchor), addDays(weekStart(anchor), 6)]
    : mode === "month" ? [weekStart(monthStart), addDays(weekStart(monthStart), 41)]
    : [anchor, addDays(anchor, 30)];
  const { data, error, refetch } = useApi<Agenda>(`agenda?from=${from}&to=${to}`);

  const move = useAction(async ({ id, start, end, previous }: { id: string; start: string; end: string; previous: string }) => {
    const event = await api<Record<string, unknown> & { starts_at: string; recurrence: string | null }>(`events/${id}`);
    // Dragging one occurrence of a series shifts the whole series by the same amount.
    const shift = Date.parse(start) - Date.parse(previous);
    const startsAt = new Date(Date.parse(event.starts_at) + shift);
    return api<{ conflicts: string[] }>(`events/${id}`, "PUT", {
      title: event.title, location: event.location, recurrence: event.recurrence, recurrenceUntil: event.recurrence_until, reminderMinutes: event.reminder_minutes,
      startsAt: startsAt.toISOString(),
      endsAt: new Date(startsAt.getTime() + Date.parse(end) - Date.parse(start)).toISOString(),
    });
  }, { onDone: (r) => toast(r.conflicts.length ? `Moved. Overlaps ${r.conflicts.join(", ")}.` : "Event moved", r.conflicts.length > 0) });

  function step(direction: 1 | -1) {
    setAnchor(mode === "month" ? addMonths(monthStart, direction) : addDays(anchor, direction * (mode === "day" ? 1 : mode === "week" ? 7 : 30)));
  }

  const items: GridItem[] = data ? [
    ...data.events.map((e) => ({ id: `event|${e.id}|${e.starts_at}`, start: e.starts_at, end: e.ends_at, title: e.title, tone: "event" as const, movable: true })),
    ...data.blocks.map((b) => ({ id: `block|${b.id}`, start: b.starts_at, end: b.ends_at, title: b.title, tone: b.task_status === "done" ? "done" as const : b.kind, movable: false })),
  ] : [];

  function open(id: string) {
    const [kind, key] = id.split("|");
    if (kind === "event") return setTarget({ id: key });
    const block = data?.blocks.find((b) => b.id === key);
    if (block?.task_id) setTaskId(block.task_id);
  }

  const onDay = (day: string) => ({
    entries: items.filter((i) => zoned(i.start, tz).date === day && i.tone !== "break").sort((a, b) => a.start.localeCompare(b.start)),
    due: data?.due.filter((t) => t.due_date === day) ?? [],
  });

  const title = mode === "month" ? dayLabel(monthStart, { month: "long", year: "numeric" })
    : mode === "day" ? dayLabel(anchor, { weekday: "long", day: "numeric", month: "long" })
    : `${dayLabel(from, { day: "numeric", month: "short" })} – ${dayLabel(to, { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <>
      <PageHeader title="Calendar" icon={<CalendarDays size={22} />} subtitle={`${title} · ${tz}`}>
        <Tabs label="Calendar view" value={mode} onChange={setMode} options={[["day", "Day"], ["week", "Week"], ["month", "Month"], ["agenda", "Agenda"]]} />
        <div className="flex items-center">
          <IconButton label="Previous" onClick={() => step(-1)}><ChevronLeft size={18} /></IconButton>
          <Button small onClick={() => setAnchor(current)}>Today</Button>
          <IconButton label="Next" onClick={() => step(1)}><ChevronRight size={18} /></IconButton>
        </div>
        <Button variant="primary" onClick={() => setTarget({ day: anchor, start: "09:00", end: "10:00" })}><Plus size={16} /> New event</Button>
      </PageHeader>

      {error ? <ErrorState error={error} retry={refetch} /> : !data ? <Skeleton rows={6} /> : mode === "day" || mode === "week" ? (
        <>
          {data.due.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5 text-xs">
              <span className="py-1 text-muted">Deadlines:</span>
              {data.due.map((t) => (
                <button key={String(t.id)} type="button" onClick={() => setTaskId(String(t.id))}
                  className={cx("rounded-full bg-warn-soft px-3 py-1 font-medium text-warn", t.status === "done" && "text-muted line-through")}>
                  {mode === "week" && `${dayLabel(String(t.due_date), { weekday: "short" })} · `}{String(t.title)}
                </button>
              ))}
            </div>
          )}
          <TimeGrid days={dateRange(from, to)} timeZone={tz} today={current} items={items}
            onSelect={(i) => open(i.id)}
            onMove={(item, start, end) => move.mutate({ id: item.id.split("|")[1], start, end, previous: item.start })}
            onCreate={(day, minutes) => setTarget({ day, start: hhmm(minutes), end: hhmm(Math.min(minutes + 60, 23 * 60 + 59)) })} />
          <p className="mt-2 text-xs text-muted">Double-click an empty slot to add an event. Drag events to move or resize them. Planned work blocks are edited in the Planner.</p>
        </>
      ) : mode === "month" ? (
        <div className="card overflow-hidden">
          <div className="grid grid-cols-7 border-b border-line text-center text-xs font-medium text-muted">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="py-2">{d}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {dateRange(from, to).map((day) => {
              const { entries, due } = onDay(day);
              const count = entries.length + due.length;
              return (
                <button key={day} type="button" onClick={() => { setAnchor(day); setMode("day"); }}
                  aria-label={`${dayLabel(day, { day: "numeric", month: "long" })}, ${count} items`}
                  className={cx("flex min-h-16 flex-col items-stretch border-b border-r border-line p-1 text-left transition-colors hover:bg-accent-soft sm:min-h-28", day === current && "bg-accent-soft", day.slice(0, 7) !== anchor.slice(0, 7) && "opacity-50")}>
                  <span className={cx("inline-grid size-7 place-items-center rounded-full text-xs font-semibold", day === current && "bg-accent text-on-accent")}>{Number(day.slice(8))}</span>
                  <span className="hidden sm:block">
                    {entries.slice(0, 3).map((e) => <span key={e.id} className={cx("mt-0.5 block truncate rounded-md px-1 py-0.5 text-[11px] font-medium", e.tone === "event" ? "bg-info-soft text-info" : "bg-accent-soft text-accent-strong")}>{timeOf(e.start, tz)} {e.title}</span>)}
                    {due.slice(0, 2).map((t) => <span key={String(t.id)} className="mt-0.5 block truncate rounded-md bg-warn-soft px-1 py-0.5 text-[11px] font-medium text-warn">Due: {String(t.title)}</span>)}
                    {count > 5 && <span className="text-[11px] text-muted">+{count - 5} more</span>}
                  </span>
                  {count > 0 && <span className="mt-1 block text-center text-[11px] text-accent sm:hidden">{count}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="card divide-y divide-line">
          {dateRange(from, to).every((d) => !onDay(d).entries.length && !onDay(d).due.length) && <EmptyState title="Nothing in the next 30 days" />}
          {dateRange(from, to).map((day) => {
            const { entries, due } = onDay(day);
            if (!entries.length && !due.length) return null;
            return (
              <section key={day} className="p-3 sm:flex sm:gap-4">
                <h2 className="w-32 shrink-0 text-sm font-semibold">{dayLabel(day)}</h2>
                <ul className="min-w-0 flex-1 text-sm">
                  {entries.map((e) => (
                    <li key={e.id}><button type="button" className="flex w-full gap-3 rounded px-1 py-1 text-left hover:bg-surface-2" onClick={() => open(e.id)}>
                      <span className="w-24 shrink-0 tabular-nums text-muted">{timeOf(e.start, tz)}–{timeOf(e.end, tz)}</span><span className="truncate">{e.title}</span>
                    </button></li>
                  ))}
                  {due.map((t) => (
                    <li key={String(t.id)}><button type="button" className="flex w-full gap-3 rounded px-1 py-1 text-left hover:bg-surface-2" onClick={() => setTaskId(String(t.id))}>
                      <span className="w-24 shrink-0 text-warn">Due {String(t.due_time ?? "")}</span><span className="truncate">{String(t.title)}</span>
                    </button></li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <EventDialog target={target} onClose={() => setTarget(null)} />
      <TaskDialog taskId={taskId} onClose={() => setTaskId(undefined)} />
    </>
  );
}
