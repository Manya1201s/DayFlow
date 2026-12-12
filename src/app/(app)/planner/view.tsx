"use client";

import { ChevronLeft, ChevronRight, RefreshCw, Sparkles, Trash2, Undo2, Wand2, Waypoints } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMe } from "@/components/me";
import { useAction, useApi, useToast } from "@/components/providers";
import { TaskDialog } from "@/components/task-dialog";
import { TimeGrid, type GridItem } from "@/components/time-grid";
import { Button, Card, ErrorState, Field, IconButton, Modal, Notice, PageHeader, Skeleton, Tabs } from "@/components/ui";
import { api } from "@/lib/client/api";
import { dayLabel, minutesLabel, timeOf } from "@/lib/client/format";
import { addDays, today, zoned, zonedToUtc } from "@/lib/domain/time";
import type { agenda } from "@/lib/services/events";
import type { getSchedule, proposeReschedule, proposeSchedule } from "@/lib/services/planner";

type Day = Awaited<ReturnType<typeof getSchedule>>;
type Proposal = Awaited<ReturnType<typeof proposeSchedule>>;
type Reschedule = Awaited<ReturnType<typeof proposeReschedule>>;
type Agenda = Awaited<ReturnType<typeof agenda>>;
type Block = Proposal["schedules"][number]["blocks"][number];

export function Planner() {
  const { profile } = useMe();
  const tz = profile.timezone;
  const params = useSearchParams();
  const toast = useToast();
  const current = today(tz);
  const [day, setDay] = useState(params.get("day") ?? current);
  const [span, setSpan] = useState<"1" | "7">("1");
  const [offDays, setOffDays] = useState(false);
  const [draft, setDraft] = useState<Proposal | null>(null);
  const [changes, setChanges] = useState<Reschedule | null>(null);
  const [editing, setEditing] = useState<GridItem | null>(null);
  const [taskId, setTaskId] = useState<string>();
  const [explanation, setExplanation] = useState("");

  const days = Array.from({ length: Number(span) }, (_, i) => addDays(day, i));
  const schedule = useApi<Day>(`schedule?day=${day}`);
  const week = useApi<Agenda>(span === "7" ? `agenda?from=${days[0]}&to=${days[6]}` : null);

  const generate = useAction((input: { day: string; span: number; includeNonWorkDays: boolean }) => api<Proposal>("schedule/generate", "POST", input),
    { onDone: (result) => { setDraft(result); setChanges(null); } });
  const save = useAction((input: { schedules: { day: string; blocks: Block[] }[]; reason: string }) => api("schedule", "PUT", input));
  const undo = useAction(() => api("schedule/undo", "POST", { day }), { success: "Previous version restored" });
  const suggest = useAction(() => api<Reschedule>("schedule/reschedule", "POST", { day }), {
    onDone: (result) => {
      if (!result.changes.length) toast("Your plan is still on track — nothing to move.");
      else setChanges(result);
    },
  });
  const explain = useAction(() => api<{ text: string }>("ai/explain", "POST", { day }), { onDone: (r) => setExplanation(r.text) });

  const request = () => generate.mutate({ day, span: Number(span), includeNonWorkDays: offDays });
  const autoStarted = useRef(false);
  useEffect(() => {
    if (params.get("generate") && !autoStarted.current) {
      autoStarted.current = true;
      request();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once when arriving from "Generate timetable"
  }, []);
  useEffect(() => { setDraft(null); setChanges(null); setExplanation(""); }, [day, span]);

  // What the grid shows: the proposal being reviewed, otherwise what is saved.
  const savedBlocks = span === "1" ? schedule.data?.blocks : week.data?.blocks;
  const events = (span === "1" ? schedule.data?.events : week.data?.events) ?? [];
  const blocks: (Block & { id: string; done: boolean })[] = draft
    ? draft.schedules.flatMap((s) => s.blocks.map((b, i) => ({ ...b, id: `${s.day}:${i}`, done: false })))
    : (savedBlocks ?? []).map((b) => ({ id: b.id, taskId: b.task_id, kind: b.kind, title: b.title, start: b.starts_at, end: b.ends_at, done: b.task_status === "done" }));

  const items: GridItem[] = [
    ...events.map((e) => ({ id: `event:${e.id}:${e.starts_at}`, start: e.starts_at, end: e.ends_at, title: e.title, tone: "event" as const, movable: false })),
    ...blocks.map((b) => ({ id: b.id, start: b.start, end: b.end, title: b.title, tone: b.done ? "done" as const : b.kind, movable: !b.done })),
  ];

  /** Applies one block change to the proposal, or saves a new schedule version. */
  function change(id: string, next: { start: string; end: string } | null) {
    const target = blocks.find((b) => b.id === id);
    if (!target) return;
    const list = blocks.flatMap((b) => (b.id !== id ? [b] : next ? [{ ...b, ...next }] : []));
    const strip = (b: (typeof list)[number]): Block => ({ taskId: b.taskId, kind: b.kind, title: b.title, start: b.start, end: b.end });
    const affected = [...new Set([zoned(target.start, tz).date, ...(next ? [zoned(next.start, tz).date] : [])])];
    const byDay = (d: string) => list.filter((b) => zoned(b.start, tz).date === d).sort((a, b) => a.start.localeCompare(b.start)).map(strip);

    const collision = next && list.find((b) => b.id !== id && b.start < next.end && next.start < b.end);
    if (collision) return toast(`That overlaps “${collision.title}”.`, true);
    const clash = next && events.find((e) => e.starts_at < next.end && next.start < e.ends_at);
    if (clash) toast(`Note: that overlaps your event “${clash.title}”.`, true);

    if (draft) {
      const dates = [...new Set([...draft.schedules.map((s) => s.day), ...affected])].sort();
      setDraft({ ...draft, schedules: dates.map((d) => ({ day: d, blocks: byDay(d) })) });
    } else {
      save.mutate({ schedules: affected.map((d) => ({ day: d, blocks: byDay(d) })), reason: "edited" });
    }
  }

  function accept() {
    save.mutate({ schedules: draft!.schedules, reason: "generated" }, { onSuccess: () => { setDraft(null); toast("Schedule saved"); } });
  }

  function acceptChanges() {
    save.mutate({ schedules: [{ day: changes!.day, blocks: changes!.blocks }], reason: "rescheduled" },
      { onSuccess: () => { setChanges(null); toast("Schedule updated"); } });
  }

  const select = (item: GridItem) => {
    if (item.id.startsWith("event:")) return toast("Edit events in the Calendar.");
    setEditing(item);
  };

  const error = schedule.error ?? week.error;
  const unscheduled = draft?.unscheduled ?? changes?.unscheduled ?? [];

  return (
    <>
      <PageHeader title="Planner" icon={<Waypoints size={22} />} subtitle="A timetable built from your tasks, commitments and preferences.">
        <Tabs label="Planning range" value={span} onChange={setSpan} options={[["1", "Day"], ["7", "Week"]]} />
        <div className="flex items-center">
          <IconButton label="Previous" onClick={() => setDay(addDays(day, -Number(span)))}><ChevronLeft size={18} /></IconButton>
          <input type="date" className="input w-auto" aria-label="Date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
          <IconButton label="Next" onClick={() => setDay(addDays(day, Number(span)))}><ChevronRight size={18} /></IconButton>
        </div>
      </PageHeader>

      <div className="card mb-4 flex flex-wrap items-center gap-2 p-3">
        <Button variant="primary" busy={generate.isPending} disabled={day < current} onClick={request}>
          {draft ? <RefreshCw size={16} /> : <Wand2 size={16} />} {draft ? "Regenerate" : "Generate timetable"}
        </Button>
        {!draft && span === "1" && (
          <>
            <Button busy={suggest.isPending} disabled={!schedule.data?.blocks.length} onClick={() => suggest.mutate(undefined)}>Reschedule missed work</Button>
            <Button disabled={!schedule.data?.canUndo} onClick={() => undo.mutate(undefined)}><Undo2 size={16} /> Undo</Button>
            <Button disabled={!schedule.data?.blocks.length} onClick={() => save.mutate({ schedules: [{ day, blocks: [] }], reason: "edited" })}><Trash2 size={16} /> Clear</Button>
            <Button busy={explain.isPending} disabled={!schedule.data?.blocks.length} onClick={() => explain.mutate(undefined)}><Sparkles size={16} /> Explain with AI</Button>
          </>
        )}
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" className="size-4 accent-(--accent)" checked={offDays} onChange={(e) => setOffDays(e.target.checked)} />
          Include days off
        </label>
      </div>

      {draft && (
        <div className="mb-4 space-y-2">
          <Notice tone="accent">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex-1">
                Proposed timetable — drag or tap blocks to adjust, then accept. Nothing is saved yet.
                {blocks.length === 0 && (draft.taskCount === 0 ? " There are no open tasks to schedule." : " No task fits in this period.")}
              </span>
              <Button small onClick={() => setDraft(null)}>Discard</Button>
              <Button small variant="primary" busy={save.isPending} disabled={!blocks.length} onClick={accept}>Accept schedule</Button>
            </div>
          </Notice>
          {draft.warnings.map((w) => <Notice key={w}>{w}</Notice>)}
          {draft.conflicts.map((c) => <Notice key={c} tone="danger">Conflicting commitments: {c}</Notice>)}
        </div>
      )}
      {explanation && <Card title="AI explanation" className="mb-4"><p className="whitespace-pre-wrap text-sm">{explanation}</p></Card>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        {error ? <ErrorState error={error} retry={schedule.refetch} /> : !schedule.data || (span === "7" && !week.data) ? <Skeleton rows={6} /> : (
          <TimeGrid days={days} timeZone={tz} today={current} items={items}
            onMove={(item, start, end) => change(item.id, { start, end })} onSelect={select} />
        )}
        <div className="space-y-4">
          <Card title="Not scheduled">
            {unscheduled.length === 0 ? <p className="text-sm text-muted">{draft ? "Everything fits." : "Generate a timetable to see what doesn't fit."}</p> : (
              <ul className="space-y-2 text-sm">
                {unscheduled.map((u) => (
                  <li key={u.taskId}>
                    <button type="button" className="text-left font-medium hover:underline" onClick={() => setTaskId(u.taskId)}>{u.title}</button>
                    <p className="text-xs text-muted">{minutesLabel(u.minutes)} · {u.reason}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {span === "1" && schedule.data && (
            <Card title="Available time">
              {draft ? <p className="text-sm">{minutesLabel(draft.freeMinutes)} left after this plan.</p>
                : schedule.data.free.length === 0 ? <p className="text-sm text-muted">No free working time on {dayLabel(day)}.</p>
                : <ul className="text-sm tabular-nums">{schedule.data.free.map((s) => <li key={s.start}>{timeOf(s.start, tz)} – {timeOf(s.end, tz)}</li>)}</ul>}
            </Card>
          )}
        </div>
      </div>

      <Modal open={!!changes} onClose={() => setChanges(null)} title="Suggested changes">
        <p className="mb-3 text-sm text-muted">Your other blocks and commitments stay where they are.</p>
        <ul className="max-h-72 space-y-2 overflow-y-auto text-sm">
          {changes?.changes.map((c, i) => (
            <li key={i} className="rounded-lg bg-surface-2 p-2">
              <p className="font-medium">{c.title}: {timeOf(c.from, tz)} → {c.to ? timeOf(c.to, tz) : "not enough time left today"}</p>
              <p className="text-xs text-muted">{c.reason}</p>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setChanges(null)}>Keep current plan</Button>
          <Button variant="primary" busy={save.isPending} onClick={acceptChanges}>Apply changes</Button>
        </div>
      </Modal>

      <BlockDialog item={editing} timeZone={tz} onClose={() => setEditing(null)}
        onSave={(start, end) => { change(editing!.id, { start, end }); setEditing(null); }}
        onRemove={() => { change(editing!.id, null); setEditing(null); }}
        onOpenTask={() => { const b = blocks.find((x) => x.id === editing!.id); if (b?.taskId) setTaskId(b.taskId); setEditing(null); }} />
      <TaskDialog taskId={taskId} onClose={() => setTaskId(undefined)} />
    </>
  );
}

/** Keyboard- and touch-friendly alternative to dragging. */
function BlockDialog({ item, timeZone, onClose, onSave, onRemove, onOpenTask }: {
  item: GridItem | null; timeZone: string; onClose: () => void;
  onSave: (start: string, end: string) => void; onRemove: () => void; onOpenTask: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const start = zonedToUtc(String(f.get("date")), String(f.get("start")), timeZone);
    onSave(start.toISOString(), new Date(start.getTime() + Number(f.get("minutes")) * 60_000).toISOString());
  }
  const s = item && zoned(item.start, timeZone);
  return (
    <Modal open={!!item} onClose={onClose} title={item?.title ?? ""}>
      {item && s && (
        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Date"><input type="date" name="date" className="input" required defaultValue={s.date} /></Field>
            <Field label="Start"><input type="time" name="start" className="input" required defaultValue={s.time} /></Field>
            <Field label="Minutes"><input type="number" name="minutes" className="input" required min={5} max={480} step={5} defaultValue={(Date.parse(item.end) - Date.parse(item.start)) / 60_000} /></Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" onClick={onRemove}>Remove block</Button>
            {item.tone !== "break" && <Button onClick={onOpenTask}>Open task</Button>}
            <Button type="submit" variant="primary" className="ml-auto">Update</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
