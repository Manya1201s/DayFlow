"use client";

import { Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/client/api";
import { zoned, zonedToUtc } from "@/lib/domain/time";
import type { EventRow } from "@/lib/domain/recurrence";
import { useMe } from "./me";
import { useAction, useApi, useToast } from "./providers";
import { Button, Confirm, ErrorState, Field, IconButton, Modal, Skeleton } from "./ui";

export type EventTarget = { id: string } | { day: string; start: string; end: string };

export function EventDialog({ target, onClose }: { target: EventTarget | null; onClose: () => void }) {
  const id = target && "id" in target ? target.id : null;
  const event = useApi<EventRow>(id ? `events/${id}` : null);
  return (
    <Modal open={!!target} onClose={onClose} title={id ? "Edit event" : "New event"}>
      {id && event.isError ? <ErrorState error={event.error} />
        : id && !event.data ? <Skeleton />
        : target && <EventForm key={id ?? "new"} event={id ? event.data! : null} target={target} onClose={onClose} />}
    </Modal>
  );
}

function EventForm({ event, target, onClose }: { event: EventRow | null; target: EventTarget; onClose: () => void }) {
  const { profile } = useMe();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const tz = profile.timezone;
  const start = event ? zoned(event.starts_at, tz) : null;
  const end = event ? zoned(event.ends_at, tz) : null;
  const blank = "day" in target ? target : null;

  const save = useAction((body: object) => api<{ conflicts: string[] }>(event ? `events/${event.id}` : "events", event ? "PUT" : "POST", body), {
    onDone: ({ conflicts }) => {
      toast(conflicts.length ? `Saved. Overlaps with ${conflicts.join(", ")}.` : "Event saved", conflicts.length > 0);
      onClose();
    },
  });
  const remove = useAction(() => api(`events/${event!.id}`, "DELETE"), { success: "Event deleted", onDone: onClose });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (name: string) => String(f.get(name) ?? "").trim();
    save.mutate({
      title: text("title"),
      location: text("location"),
      startsAt: zonedToUtc(text("date"), text("start"), tz).toISOString(),
      endsAt: zonedToUtc(text("endDate"), text("end"), tz).toISOString(),
      recurrence: text("recurrence") || null,
      recurrenceUntil: text("recurrence") ? text("until") || null : null,
      reminderMinutes: text("reminder") === "" ? null : Number(text("reminder")),
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Title"><input name="title" className="input" required maxLength={200} defaultValue={event?.title} autoFocus={!event} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Start date"><input type="date" name="date" className="input" required defaultValue={start?.date ?? blank?.day} /></Field>
        <Field label="Start time"><input type="time" name="start" className="input" required defaultValue={start?.time ?? blank?.start} /></Field>
        <Field label="End date"><input type="date" name="endDate" className="input" required defaultValue={end?.date ?? blank?.day} /></Field>
        <Field label="End time"><input type="time" name="end" className="input" required defaultValue={end?.time ?? blank?.end} /></Field>
        <Field label="Repeats">
          <select name="recurrence" className="input" defaultValue={event?.recurrence ?? ""}>
            <option value="">Never</option><option value="daily">Daily</option><option value="weekdays">Weekdays</option>
            <option value="weekly">Weekly</option><option value="monthly">Monthly</option>
          </select>
        </Field>
        <Field label="Repeat until"><input type="date" name="until" className="input" defaultValue={event?.recurrence_until ?? ""} /></Field>
        <Field label="Reminder">
          <select name="reminder" className="input" defaultValue={event ? event.reminder_minutes ?? "" : 15}>
            <option value="">None</option><option value={0}>At start</option><option value={5}>5 minutes before</option>
            <option value={15}>15 minutes before</option><option value={60}>1 hour before</option><option value={1440}>1 day before</option>
          </select>
        </Field>
        <Field label="Location"><input name="location" className="input" maxLength={200} defaultValue={event?.location} /></Field>
      </div>
      <p className="text-xs text-muted">Times are in {tz}.{event?.recurrence && " Changes apply to the whole series."}</p>
      <div className="flex items-center gap-2 border-t border-line pt-3">
        {event && <IconButton label="Delete event" className="text-danger" onClick={() => setConfirm(true)}><Trash2 size={17} /></IconButton>}
        <div className="ml-auto flex gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>Save event</Button>
        </div>
      </div>
      <Confirm open={confirm} title="Delete this event?" message={event?.recurrence ? "Every occurrence in the series will be removed." : "This cannot be undone."}
        busy={remove.isPending} onClose={() => setConfirm(false)} onConfirm={() => remove.mutate(undefined)} />
    </form>
  );
}
