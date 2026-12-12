"use client";

import { Check, CheckCircle2, Clock, Maximize2, Minimize2, Pause, Play, RotateCcw, ShieldBan, Square, Timer, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMe } from "@/components/me";
import { useAction, useApi } from "@/components/providers";
import { Badge, Button, Card, cx, ErrorState, IconButton, Notice, PageHeader, Skeleton, StatCard, Switch, Tabs } from "@/components/ui";
import { api } from "@/lib/client/api";
import { dayLabel, durationLabel, timeOf } from "@/lib/client/format";
import { zoned } from "@/lib/domain/time";
import { formatClock, remainingSeconds } from "@/lib/domain/timer";
import type { Session } from "@/lib/services/focus";
import type { Task } from "@/lib/services/tasks";

interface State { session: Session | null; serverNow: string; recent: Session[]; today: { seconds: number; completed: number } }

export function FocusView() {
  const { profile, preferences } = useMe();
  // Polling keeps several tabs (and the extension) in step with the server.
  const focus = useApi<State>("focus", { refetchInterval: 15_000 });
  const tasks = useApi<{ tasks: Task[] }>("tasks?limit=200&sort=priority");
  const [kind, setKind] = useState<"focus" | "break">("focus");
  const [minutes, setMinutes] = useState(preferences.focus_minutes);
  const [taskId, setTaskId] = useState("");
  const [immersive, setImmersive] = useState(false);
  const [now, setNow] = useState(0);
  const offset = useRef(0);
  const requestId = useRef(crypto.randomUUID());

  const session = focus.data?.session ?? null;

  useEffect(() => {
    // Align with the server clock so a wrong device clock cannot distort the timer.
    if (focus.data) offset.current = Date.parse(focus.data.serverNow) - focus.dataUpdatedAt;
  }, [focus.data, focus.dataUpdatedAt]);

  useEffect(() => {
    const tick = () => setNow(Date.now() + offset.current);
    tick();
    const timer = setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, []);

  const start = useAction(() => api("focus", "POST", { taskId: taskId || null, kind, minutes, requestId: requestId.current }),
    { onDone: () => { requestId.current = crypto.randomUUID(); } });
  const act = useAction(({ id, action }: { id: string; action: string }) => api(`focus/${id}`, "POST", { action }));

  const remaining = session ? remainingSeconds(session, new Date(now || Date.parse(session.started_at))) : minutes * 60;
  const progress = session ? 1 - remaining / session.planned_seconds : 0;

  // When time runs out, ask the server to close the session.
  const finishing = session?.status === "running" && remaining === 0;
  useEffect(() => {
    if (finishing) focus.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the countdown reaches zero
  }, [finishing]);

  useEffect(() => {
    document.title = session ? `${formatClock(remaining)} · DayFlow` : "Focus · DayFlow AI";
  }, [session, remaining]);

  function begin(event: FormEvent) {
    event.preventDefault();
    start.mutate(undefined);
  }

  function chooseKind(next: "focus" | "break") {
    setKind(next);
    setMinutes(next === "focus" ? preferences.focus_minutes : Math.max(1, preferences.break_minutes || 5));
  }

  if (focus.error && !focus.data) return <ErrorState error={focus.error} retry={focus.refetch} />;
  if (!focus.data) return <Skeleton rows={5} />;

  const R = 132;
  const C = 2 * Math.PI * R;

  const timer = (
    <div className={cx("flex flex-col items-center text-center", immersive && "min-h-dvh justify-center p-6")}>
      {immersive && <div aria-hidden className="breathe pointer-events-none absolute size-[28rem] max-w-full rounded-full bg-accent-soft blur-2xl" />}
      <div className="relative">
        <p className="mb-1 text-sm font-semibold text-accent">
          {session ? (session.kind === "focus" ? "Focus" : "Break") : "Ready when you are"}{session?.status === "paused" && " · paused"}
        </p>
        <p className="mb-4 min-h-6 text-lg font-semibold">{session?.task_title ?? (session ? "No task selected" : "")}</p>
        <div className="relative mx-auto size-72 max-w-full rounded-full bg-accent-soft p-2 shadow-card sm:size-80">
          <svg viewBox="0 0 300 300" className="size-full -rotate-90" aria-hidden>
            <circle cx="150" cy="150" r={R} fill="none" strokeWidth="14" className="stroke-surface" />
            <circle cx="150" cy="150" r={R} fill="none" strokeWidth="14" strokeLinecap="round" className="stroke-accent transition-[stroke-dashoffset]"
              strokeDasharray={C} strokeDashoffset={C * (1 - progress)} />
          </svg>
          <p role="timer" className="absolute inset-0 grid place-items-center text-6xl font-semibold tabular-nums sm:text-7xl">{formatClock(remaining)}</p>
        </div>

        {session ? (
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {session.status === "running"
              ? <Button onClick={() => act.mutate({ id: session.id, action: "pause" })}><Pause size={16} /> Pause</Button>
              : <Button variant="primary" onClick={() => act.mutate({ id: session.id, action: "resume" })}><Play size={16} /> Resume</Button>}
            <Button variant={session.status === "running" ? "primary" : "secondary"} onClick={() => act.mutate({ id: session.id, action: "complete" })}><Check size={16} /> Complete</Button>
            <Button onClick={() => act.mutate({ id: session.id, action: "reset" })}><RotateCcw size={16} /> Reset</Button>
            <Button variant="ghost" onClick={() => act.mutate({ id: session.id, action: "cancel" })}><Square size={16} /> Cancel</Button>
          </div>
        ) : (
          <form onSubmit={begin} className="mx-auto mt-5 w-full max-w-xs space-y-2">
            <Tabs label="Session type" value={kind} onChange={chooseKind} options={[["focus", "Focus"], ["break", "Break"]]} />
            {kind === "focus" && (
              <select className="input" aria-label="Task to work on" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                <option value="">No specific task</option>
                {tasks.data?.tasks.filter((t) => t.status !== "done").map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            )}
            <label className="flex items-center justify-center gap-2 text-sm text-muted">
              <input type="number" className="input w-24" min={1} max={240} required value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Minutes" /> minutes
            </label>
            <Button type="submit" variant="primary" className="w-full" busy={start.isPending}><Play size={16} /> Start</Button>
          </form>
        )}
        <Button small variant="ghost" className="mt-3" onClick={() => setImmersive(!immersive)}>
          {immersive ? <><Minimize2 size={14} /> Exit focus mode</> : <><Maximize2 size={14} /> Focus mode</>}
        </Button>
      </div>
    </div>
  );

  if (immersive) return <div className="fixed inset-0 z-50 overflow-y-auto bg-bg">{timer}</div>;

  return (
    <>
      <PageHeader title="Focus" icon={<Timer size={22} />} subtitle="The timer runs on the server, so it survives refreshes, sleep and restarts." />
      {focus.error && <div className="mb-3"><Notice tone="danger">Connection lost. The timer keeps counting; actions will work again once you reconnect.</Notice></div>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="hero py-8">{timer}</Card>
        <div className="space-y-4">
          <section aria-label="Today" className="grid grid-cols-2 gap-3 lg:grid-cols-1">
            <StatCard icon={<Clock size={22} />} tone="info" label="Focused today" value={durationLabel(focus.data.today.seconds)} />
            <StatCard icon={<CheckCircle2 size={22} />} tone="success" label="Sessions today" value={focus.data.today.completed}
              hint={`${focus.data.today.completed} completed ${focus.data.today.completed === 1 ? "session" : "sessions"}`} />
          </section>
          <BlockList />
          <Card title="Recent sessions">
            {focus.data.recent.length === 0 ? <p className="text-sm text-muted">No sessions yet.</p> : (
              <ul className="max-h-64 space-y-1.5 overflow-y-auto text-sm">
                {focus.data.recent.map((s) => {
                  const z = zoned(s.started_at, profile.timezone);
                  return (
                    <li key={s.id} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate">{s.task_title ?? (s.kind === "break" ? "Break" : "Focus")}<span className="block text-xs text-muted">{dayLabel(z.date)} {timeOf(s.started_at, profile.timezone)}</span></span>
                      <Badge tone={s.status === "completed" ? "accent" : "neutral"}>{durationLabel(s.duration_seconds ?? 0)}{s.status === "cancelled" && " · cancelled"}</Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

export function BlockList() {
  const sites = useApi<{ sites: { id: string; domain: string; list_name: string; enabled: boolean }[] }>("blocked-sites");
  const [domain, setDomain] = useState("");
  const [list, setList] = useState("Default");
  const add = useAction(() => api("blocked-sites", "POST", { domain, listName: list || "Default" }), { success: "Website added", onDone: () => setDomain("") });
  const toggle = useAction((s: { id: string; enabled: boolean }) => api(`blocked-sites/${s.id}`, "PATCH", { enabled: s.enabled }));
  const remove = useAction((id: string) => api(`blocked-sites/${id}`, "DELETE"));
  const lists = [...new Set(sites.data?.sites.map((s) => s.list_name) ?? [])];

  return (
    <Card title={<span className="flex items-center gap-2"><ShieldBan size={16} /> Block list</span>}>
      <form onSubmit={(e) => { e.preventDefault(); add.mutate(undefined); }} className="space-y-2">
        <div className="flex gap-2">
          <input className="input" placeholder="youtube.com" aria-label="Website to block" required value={domain} onChange={(e) => setDomain(e.target.value)} />
          <Button type="submit" busy={add.isPending}>Add</Button>
        </div>
        <input className="input" aria-label="List name" placeholder="List name" list="block-lists" maxLength={60} value={list} onChange={(e) => setList(e.target.value)} />
        <datalist id="block-lists">{lists.map((l) => <option key={l} value={l} />)}</datalist>
      </form>
      {lists.map((name) => (
        <div key={name} className="mt-3">
          <p className="text-xs font-semibold text-muted">{name}</p>
          <ul>
            {sites.data!.sites.filter((s) => s.list_name === name).map((s) => (
              <li key={s.id} className="flex items-center gap-2 text-sm">
                <span className={cx("min-w-0 flex-1 truncate", !s.enabled && "text-muted line-through")}>{s.domain}</span>
                <Switch label={`Block ${s.domain}`} checked={s.enabled} onChange={(enabled) => toggle.mutate({ id: s.id, enabled })} />
                <IconButton label={`Remove ${s.domain}`} onClick={() => remove.mutate(s.id)}><Trash2 size={14} /></IconButton>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="mt-3 text-xs text-muted">
        Sites are blocked only while a focus session runs and only in a browser with the DayFlow extension. It cannot block phone apps, other browsers or private windows you have not allowed it into.
      </p>
    </Card>
  );
}
