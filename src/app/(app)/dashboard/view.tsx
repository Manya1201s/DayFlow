"use client";

import { Bot, CalendarDays, Check, Circle, Plus, Sparkles, Timer, Waypoints } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAction, useApi } from "@/components/providers";
import { TaskDialog } from "@/components/task-dialog";
import { Badge, Button, buttonClass, Card, cx, EmptyState, ErrorState, IconButton, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/client/api";
import { dayLabel, durationLabel, PRIORITY, timeOf } from "@/lib/client/format";
import { zoned } from "@/lib/domain/time";
import type { dashboard } from "@/lib/services/dashboard";

type Data = Awaited<ReturnType<typeof dashboard>>;

export function Dashboard() {
  const { data, error, refetch } = useApi<Data>("dashboard", { refetchInterval: 60_000 });
  const [taskId, setTaskId] = useState<string | null>();
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const complete = useAction((id: string) => api(`tasks/${id}`, "PATCH", { status: "done" }), { success: "Nice — task completed" });
  const habit = useAction((h: { id: string; done: boolean }) => api(`habits/${h.id}/log`, "POST", { day: data!.day, done: h.done }));

  if (error) return <ErrorState error={error} retry={refetch} />;
  if (!data) return <Skeleton rows={6} />;

  const tz = data.timeZone;
  const hour = now ? zoned(new Date(now), tz).minutes / 60 : 9;
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const timeline = [
    ...data.schedule.events.map((e) => ({ key: `e${e.id}${e.starts_at}`, title: e.title, start: e.starts_at, end: e.ends_at, label: "Event", done: false })),
    ...data.schedule.blocks.map((b) => ({ key: b.id, title: b.title, start: b.starts_at, end: b.ends_at, label: b.kind === "break" ? "Break" : "Planned", done: b.task_status === "done" })),
  ].sort((a, b) => a.start.localeCompare(b.start));
  const percent = data.progress === null ? null : Math.round(data.progress * 100);

  return (
    <>
      <PageHeader title={`${greeting}${data.name ? `, ${data.name.split(" ")[0]}` : ""}`} subtitle={dayLabel(data.day, { weekday: "long", day: "numeric", month: "long" })}>
        <Button variant="primary" onClick={() => setTaskId(null)}><Plus size={16} /> Add task</Button>
        <Link className={buttonClass()} href="/focus"><Timer size={16} /> Start focus</Link>
        <Link className={buttonClass()} href="/planner?generate=1"><Waypoints size={16} /> Generate timetable</Link>
        <Link className={buttonClass()} href="/assistant"><Bot size={16} /> Assistant</Link>
        <Link className={buttonClass()} href="/calendar"><CalendarDays size={16} /> Calendar</Link>
      </PageHeader>

      {data.session && (
        <Link href="/focus" className="mb-4 flex items-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-medium text-on-accent">
          <Timer size={18} /> A {data.session.kind} session is {data.session.status}{data.session.task_title ? `: ${data.session.task_title}` : ""}. Open the timer →
        </Link>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={<span className="flex items-center gap-2"><Sparkles size={16} className="text-accent" /> Daily briefing</span>}
            action={<Link href="/coach" className="text-xs text-accent hover:underline">Ask the coach</Link>}>
            <ul className="space-y-1.5 text-sm">
              {data.briefing.map((line) => <li key={line} className="flex gap-2"><span className="text-accent" aria-hidden>•</span>{line}</li>)}
            </ul>
            <p className="mt-3 text-xs text-muted">Built directly from your tasks and calendar.</p>
          </Card>

          <Card title="Today's progress">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[["Completed", data.counts.completed], ["Open (all)", data.counts.pending], ["Overdue", data.counts.overdue], ["Focused", durationLabel(data.focusSeconds)]].map(([label, value]) => (
                <div key={label} className="rounded-lg bg-surface-2 p-3">
                  <p className="text-xs text-muted">{label}</p>
                  <p className="text-2xl font-semibold">{value}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-3 text-sm">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Progress on today's tasks" aria-valuenow={percent ?? undefined} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-accent" style={{ width: `${percent ?? 0}%` }} />
              </div>
              <span className="text-muted">{percent === null ? "Nothing due today" : `${percent}%`}</span>
            </div>
            <p className="mt-2 text-xs text-muted">
              {data.plate.total === 0 ? "Progress counts tasks finished today plus tasks due today or overdue." : `${data.plate.done} of ${data.plate.total} on today's list done (finished today, due today or overdue).`}
              {data.plate.elsewhere > 0 && ` ${data.plate.elsewhere} other open ${data.plate.elsewhere === 1 ? "task isn't" : "tasks aren't"} due yet and ${data.plate.elsewhere === 1 ? "isn't" : "aren't"} counted.`}
            </p>
          </Card>

          <Card title="Needs attention" action={<Link href="/tasks" className="text-xs text-accent hover:underline">All tasks</Link>}>
            {data.attention.length === 0 && data.completedToday.length === 0 && <EmptyState title="Nothing due today">Add a task or pull one forward.</EmptyState>}
            <ul className="divide-y divide-line">
              {data.attention.map((t) => (
                <li key={t.id} className="flex items-center gap-2 py-1.5">
                  <IconButton label={`Complete ${t.title}`} onClick={() => complete.mutate(t.id)}><Circle size={18} /></IconButton>
                  <button type="button" className="min-w-0 flex-1 truncate text-left text-sm" onClick={() => setTaskId(t.id)}>{t.title}</button>
                  {t.priority >= 3 && <Badge tone="warn">{PRIORITY[t.priority]}</Badge>}
                  {t.due_date! < data.day ? <Badge tone="danger">Overdue</Badge> : <Badge>{t.due_time ?? "Today"}</Badge>}
                </li>
              ))}
              {data.completedToday.map((t) => (
                <li key={t.id} className="flex items-center gap-2 py-1.5 text-sm text-muted">
                  <span className="grid size-9 place-items-center text-accent"><Check size={18} /></span>
                  <span className="truncate line-through">{t.title}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Today's schedule" action={<Link href="/planner" className="text-xs text-accent hover:underline">Open planner</Link>}>
            {timeline.length === 0 ? (
              <EmptyState title="No plan yet"><Link href="/planner?generate=1" className="text-accent underline">Generate a timetable</Link></EmptyState>
            ) : (
              <ol className="space-y-1">
                {timeline.map((item) => {
                  const current = Date.parse(item.start) <= now && now < Date.parse(item.end);
                  const past = Date.parse(item.end) <= now;
                  return (
                    <li key={item.key} aria-current={current ? "time" : undefined}
                      className={cx("flex gap-3 rounded-lg px-2 py-1.5 text-sm", current && "bg-accent-soft", past && "opacity-60")}>
                      <span className="w-11 shrink-0 tabular-nums text-muted">{timeOf(item.start, tz)}</span>
                      <span className={cx("min-w-0 flex-1 truncate", item.done && "line-through")}>{item.title}</span>
                      <span className="text-xs text-muted">{current ? "Now" : item.label}</span>
                    </li>
                  );
                })}
              </ol>
            )}
            {data.schedule.free.length > 0 && (
              <p className="mt-3 text-xs text-muted">
                Free: {data.schedule.free.slice(0, 4).map((s) => `${timeOf(s.start, tz)}–${timeOf(s.end, tz)}`).join(", ")}
              </p>
            )}
          </Card>

          <Card title="Today's habits" action={<Link href="/habits" className="text-xs text-accent hover:underline">Manage</Link>}>
            {data.habits.length === 0 ? <p className="text-sm text-muted">No habits due today.</p> : (
              <ul className="space-y-1">
                {data.habits.map((h) => (
                  <li key={h.id}>
                    <label className="flex min-h-9 items-center gap-2 text-sm">
                      <input key={String(h.done)} type="checkbox" className="size-4 accent-(--accent)" defaultChecked={h.done} onChange={(e) => habit.mutate({ id: h.id, done: e.target.checked })} />
                      <span className={h.done ? "text-muted line-through" : ""}>{h.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      <TaskDialog taskId={taskId} onClose={() => setTaskId(undefined)} defaults={{ due_date: data.day }} />
    </>
  );
}
