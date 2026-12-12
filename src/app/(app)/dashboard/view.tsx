"use client";

import {
  AlarmClock, BarChart3, CalendarDays, Check, CheckCircle2, CheckSquare, Circle, Clock, Flame, Plus, Sparkles, Target, Timer, Wand2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { PlannerArt, RobotArt } from "@/components/illustrations";
import { useAction, useApi } from "@/components/providers";
import { TaskDialog } from "@/components/task-dialog";
import { Badge, Button, buttonClass, Card, cx, EmptyState, ErrorState, IconButton, IconTile, Skeleton, StatCard, type Tone } from "@/components/ui";
import { api } from "@/lib/client/api";
import { dayLabel, durationLabel, PRIORITY, PRIORITY_TONE, timeOf } from "@/lib/client/format";
import { addDays, zoned } from "@/lib/domain/time";
import type { analytics } from "@/lib/services/analytics";
import type { dashboard } from "@/lib/services/dashboard";
import type { agenda } from "@/lib/services/events";
import type { listHabits } from "@/lib/services/habits";

type Data = Awaited<ReturnType<typeof dashboard>>;

const moreLink = "text-xs font-semibold text-accent hover:underline";

export function Dashboard() {
  const { data, error, refetch } = useApi<Data>("dashboard", { refetchInterval: 60_000 });
  const [taskId, setTaskId] = useState<string | null>();
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const setStatus = useAction((t: { id: string; status: "done" | "todo" }) => api(`tasks/${t.id}`, "PATCH", { status: t.status }));
  const habit = useAction((h: { id: string; done: boolean }) => api(`habits/${h.id}/log`, "POST", { day: data!.day, done: h.done }));

  if (error) return <ErrorState error={error} retry={refetch} />;
  if (!data) return <Skeleton rows={6} />;

  const tz = data.timeZone;
  const hour = now ? zoned(new Date(now), tz).minutes / 60 : 9;
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const percent = data.progress === null ? null : Math.round(data.progress * 100);
  const { plate, counts } = data;
  const hidden = counts.dueToday + counts.overdue - data.attention.length;

  return (
    <>
      <section className="hero mb-5 flex items-center justify-between gap-4 overflow-hidden rounded-3xl border border-line p-5 sm:p-8">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-accent-strong">{dayLabel(data.day, { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="mt-1 text-2xl font-bold sm:text-4xl">{greeting}{data.name ? `, ${data.name.split(" ")[0]}` : ""}!</h1>
          <p className="mt-2 text-sm text-muted sm:text-base">Let’s make today productive and amazing.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/planner?generate=1" className={buttonClass("primary")}><Wand2 size={17} aria-hidden /> Plan My Day</Link>
            <Link href="/focus" className={buttonClass()}><Timer size={17} aria-hidden /> Start focus</Link>
          </div>
        </div>
        <PlannerArt className="hidden w-64 shrink-0 sm:block lg:w-72" />
      </section>

      {data.session && (
        <Link href="/focus" className="mb-5 flex items-center gap-2 rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-on-accent shadow-card">
          <Timer size={18} aria-hidden /> A {data.session.kind} session is {data.session.status}{data.session.task_title ? `: ${data.session.task_title}` : ""}. Open the timer →
        </Link>
      )}

      <section aria-labelledby="today-progress" className="mb-5">
        <h2 id="today-progress" className="sr-only">Today&apos;s progress</h2>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard icon={<CheckSquare size={22} />} label="Tasks today" value={plate.total} hint={`${plate.done} done · ${counts.overdue} overdue`} />
          <StatCard icon={<Clock size={22} />} tone="info" label="Focus time" value={durationLabel(data.focusSeconds)} hint="Today" />
          <StatCard icon={<Target size={22} />} tone="success" label="Daily completion" value={percent === null ? "—" : `${percent}%`} hint={percent === null ? "Nothing due today" : "Of today’s list"} />
          <Streak />
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-accent-soft" role="progressbar" aria-label="Progress on today's tasks" aria-valuenow={percent ?? undefined} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${percent ?? 0}%` }} />
        </div>
        <p className="mt-2 text-xs text-muted">
          {plate.total === 0 ? "Completion counts tasks finished today plus tasks due today or overdue." : `${plate.done} of ${plate.total} on today's list done (finished today, due today or overdue).`}
          {plate.elsewhere > 0 && ` ${plate.elsewhere} other open ${plate.elsewhere === 1 ? "task isn't" : "tasks aren't"} due yet and ${plate.elsewhere === 1 ? "isn't" : "aren't"} counted.`}
          {" "}<span className="whitespace-nowrap">Open (all): {counts.pending}</span>
        </p>
      </section>

      <nav aria-label="Quick actions" className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <QuickAction icon={<Sparkles size={20} />} title="Plan my day" text="Build a timetable" href="/planner?generate=1" />
        <QuickAction icon={<Plus size={20} />} tone="success" title="Add task" text="Capture something new" onClick={() => setTaskId(null)} />
        <QuickAction icon={<CalendarDays size={20} />} tone="info" title="Open calendar" text="Events and deadlines" href="/calendar" />
        <QuickAction icon={<BarChart3 size={20} />} tone="warn" title="View reports" text="Focus and completion" href="/analytics" />
      </nav>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card title="Today's plan" action={<Link href="/tasks" className={moreLink}>View all</Link>}>
            {data.attention.length === 0 && data.completedToday.length === 0 && (
              <EmptyState icon={<CheckCircle2 size={28} />} title="Nothing due today">Add a task or pull one forward.</EmptyState>
            )}
            <ul className="space-y-2">
              {data.attention.map((t) => (
                <li key={t.id} className="flex items-center gap-2 rounded-xl border border-line px-2 py-1.5 transition-colors hover:bg-surface-2">
                  <IconButton label={`Complete ${t.title}`} onClick={() => setStatus.mutate({ id: t.id, status: "done" })}><Circle size={20} /></IconButton>
                  <button type="button" className="min-w-0 flex-1 py-1 text-left" onClick={() => setTaskId(t.id)}>
                    <span className="block truncate text-sm font-semibold">{t.title}</span>
                    <span className="flex items-center gap-1 text-xs text-muted">
                      <AlarmClock size={12} aria-hidden />
                      {t.due_date! < data.day ? `Due ${dayLabel(t.due_date!)}` : t.due_time ? `Today at ${t.due_time}` : "Today"}
                    </span>
                  </button>
                  <Badge tone={PRIORITY_TONE[t.priority]}>{PRIORITY[t.priority]}</Badge>
                  {t.due_date! < data.day && <Badge tone="danger">Overdue</Badge>}
                </li>
              ))}
              {data.completedToday.map((t) => (
                <li key={t.id} className="flex items-center gap-2 rounded-xl bg-success-soft px-2 py-1.5">
                  <IconButton label={`Reopen ${t.title}`} className="text-success" onClick={() => setStatus.mutate({ id: t.id, status: "todo" })}><CheckCircle2 size={20} /></IconButton>
                  <span className="min-w-0 flex-1 truncate text-sm text-muted line-through">{t.title}</span>
                  <Badge tone="success"><Check size={12} aria-hidden /> Done</Badge>
                </li>
              ))}
            </ul>
            {hidden > 0 && <p className="mt-2 text-xs text-muted">{hidden} more in <Link href="/tasks" className="font-semibold text-accent underline">Tasks</Link>.</p>}
            <Button className="mt-3 w-full" onClick={() => setTaskId(null)}><Plus size={16} aria-hidden /> Add new task</Button>
          </Card>

          <Upcoming day={data.day} timeZone={tz} now={now} free={data.schedule.free} />

          <Card title={<span className="flex items-center gap-2"><Sparkles size={17} className="text-accent" aria-hidden /> Daily briefing</span>}
            action={<Link href="/coach" className={moreLink}>Ask the coach</Link>}>
            <ul className="space-y-2 text-sm">
              {data.briefing.map((line) => <li key={line} className="flex gap-2"><span className="text-accent" aria-hidden>•</span>{line}</li>)}
            </ul>
            <p className="mt-3 text-xs text-muted">Built directly from your tasks and calendar.</p>
          </Card>
        </div>

        <div className="space-y-5">
          <section className="rounded-2xl bg-accent p-5 text-on-accent shadow-card">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-bold">Smart Planner</h2>
                <p className="mt-1 text-sm">Let DayFlow plan your day automatically. You approve before anything is saved.</p>
              </div>
              <RobotArt className="size-20 shrink-0" />
            </div>
            <Link href="/planner?generate=1" className={cx(buttonClass(), "mt-4 w-full")}>Try now</Link>
          </section>

          <WeekProgress />

          <Card title="Today's habits" action={<Link href="/habits" className={moreLink}>Manage</Link>}>
            {data.habits.length === 0 ? <p className="text-sm text-muted">No habits due today.</p> : (
              <ul className="space-y-1">
                {data.habits.map((h) => (
                  <li key={h.id}>
                    <label className="flex min-h-10 items-center gap-3 rounded-xl px-2 text-sm hover:bg-surface-2">
                      <input key={String(h.done)} type="checkbox" className="size-4 accent-(--accent)" defaultChecked={h.done} onChange={(e) => habit.mutate({ id: h.id, done: e.target.checked })} />
                      <span className={h.done ? "text-muted line-through" : "font-medium"}>{h.name}</span>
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

function QuickAction({ icon, tone, title, text, href, onClick }: { icon: ReactNode; tone?: Tone; title: string; text: string; href?: string; onClick?: () => void }) {
  const inner = (
    <>
      <IconTile tone={tone}>{icon}</IconTile>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="hidden text-xs text-muted sm:block">{text}</span>
      </span>
    </>
  );
  const className = "card card-hover flex items-center gap-3 p-3 text-left sm:p-4";
  return href ? <Link href={href} className={className}>{inner}</Link> : <button type="button" onClick={onClick} className={className}>{inner}</button>;
}

/** The longest streak currently running, from the habit records. */
function Streak() {
  const { data } = useApi<Awaited<ReturnType<typeof listHabits>>>("habits");
  const best = data?.habits.reduce<(typeof data.habits)[number] | null>((top, h) => (!top || h.stats.current > top.stats.current ? h : top), null);
  return (
    <StatCard icon={<Flame size={22} />} tone="warn" label="Current streak"
      value={!data ? "…" : best ? `${best.stats.current} ${best.stats.unit}${best.stats.current === 1 ? "" : "s"}` : "—"}
      hint={!data ? undefined : best ? <span className="line-clamp-1">{best.name}</span> : <Link href="/habits" className="text-accent underline">Start a habit</Link>} />
  );
}

function WeekProgress() {
  const { data, error, refetch } = useApi<Awaited<ReturnType<typeof analytics>>>("analytics?days=7");
  const completed = data?.totals.completed ?? 0;
  // The same definition as the daily completion rate, summed over the week.
  const open = data?.series.reduce((sum, d) => sum + (d.stillOpen ?? 0), 0) ?? 0;
  const percent = completed + open ? Math.round((completed / (completed + open)) * 100) : null;
  const circumference = 2 * Math.PI * 42;
  return (
    <Card title="Weekly progress" action={<Link href="/analytics" className={moreLink}>Details</Link>}>
      {error ? <ErrorState error={error} retry={refetch} /> : !data ? <Skeleton rows={2} /> : (
        <>
          <div className="flex items-center gap-4">
            <div className="relative size-28 shrink-0" role="img" aria-label={percent === null ? "No tasks to measure this week" : `${percent}% completed in the last 7 days`}>
              <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
                <circle cx="50" cy="50" r="42" fill="none" strokeWidth="11" className="stroke-accent-soft" />
                {percent !== null && percent > 0 && (
                  <circle cx="50" cy="50" r="42" fill="none" strokeWidth="11" strokeLinecap="round" className="stroke-accent"
                    strokeDasharray={circumference} strokeDashoffset={circumference * (1 - percent / 100)} />
                )}
              </svg>
              <span className="absolute inset-0 grid place-items-center text-xl font-bold">{percent === null ? "—" : `${percent}%`}</span>
            </div>
            <dl className="min-w-0 flex-1 space-y-1.5 text-sm">
              {([["Completed", completed, "bg-success-vivid"], ["Remaining", open, "bg-warn-vivid"], ["Overdue now", data.totals.overdue, "bg-danger"]] as const).map(([label, value, dot]) => (
                <div key={label} className="flex items-center gap-2">
                  <span aria-hidden className={cx("size-2.5 shrink-0 rounded-full", dot)} />
                  <dt className="flex-1 text-muted">{label}</dt>
                  <dd className="font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <p className="mt-3 text-xs text-muted">Last 7 days. Remaining means unfinished tasks that were due in that time.</p>
        </>
      )}
    </Card>
  );
}

function Upcoming({ day, timeZone, now, free }: { day: string; timeZone: string; now: number; free: { start: string; end: string }[] }) {
  const { data, error, refetch } = useApi<Awaited<ReturnType<typeof agenda>>>(`agenda?from=${day}&to=${addDays(day, 6)}`, { refetchInterval: 60_000 });
  const entries = data ? [
    ...data.events.map((e) => ({ key: `e${e.id}${e.starts_at}`, title: e.title, start: e.starts_at, end: e.ends_at, label: "Event", bar: "bg-info-vivid", done: false })),
    ...data.blocks.filter((b) => b.kind !== "break").map((b) => ({ key: b.id, title: b.title, start: b.starts_at, end: b.ends_at, label: "Planned", bar: "bg-accent", done: b.task_status === "done" })),
  ].filter((e) => !e.done && Date.parse(e.end) > now).sort((a, b) => a.start.localeCompare(b.start)) : [];

  return (
    <Card title="Upcoming schedule" action={<Link href="/calendar" className={moreLink}>View calendar</Link>}>
      {error ? <ErrorState error={error} retry={refetch} /> : !data ? <Skeleton rows={3} /> : entries.length === 0 ? (
        <EmptyState icon={<CalendarDays size={28} />} title="Nothing coming up">
          <Link href="/planner?generate=1" className="font-semibold text-accent underline">Generate a timetable</Link> or add an event.
        </EmptyState>
      ) : (
        <ol className="space-y-2">
          {entries.slice(0, 6).map((e) => {
            const date = zoned(e.start, timeZone).date;
            const current = Date.parse(e.start) <= now;
            return (
              <li key={e.key} aria-current={current ? "time" : undefined} className={cx("flex items-center gap-3 rounded-xl px-2 py-2 text-sm", current && "bg-accent-soft")}>
                <span aria-hidden className={cx("h-10 w-1.5 shrink-0 rounded-full", e.bar)} />
                <span className="w-20 shrink-0">
                  <span className="block text-xs font-semibold">{date === day ? "Today" : dayLabel(date, { weekday: "short", day: "numeric" })}</span>
                  <span className="block text-xs tabular-nums text-muted">{timeOf(e.start, timeZone)}</span>
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">{e.title}</span>
                <Badge tone={e.label === "Event" ? "info" : "accent"}>{current ? "Now" : e.label}</Badge>
              </li>
            );
          })}
        </ol>
      )}
      {free.length > 0 && (
        <p className="mt-3 text-xs text-muted">Free today: {free.slice(0, 4).map((s) => `${timeOf(s.start, timeZone)}–${timeOf(s.end, timeZone)}`).join(", ")}</p>
      )}
    </Card>
  );
}
