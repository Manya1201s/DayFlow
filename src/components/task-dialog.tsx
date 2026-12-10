"use client";

import { Archive, ArchiveRestore, Copy, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/client/api";
import { durationLabel, PRIORITY } from "@/lib/client/format";
import type { Task } from "@/lib/services/tasks";
import { useAction, useApi } from "./providers";
import { Button, Confirm, ErrorState, Field, IconButton, Modal, Skeleton } from "./ui";

interface Detail { task: Task; subtasks: { id: string; title: string; done: boolean }[]; history: { action: string; created_at: string }[] }

/** `taskId` null creates a new task; undefined keeps the dialog closed. */
export function TaskDialog({ taskId, onClose, defaults }: { taskId: string | null | undefined; onClose: () => void; defaults?: Partial<Task> }) {
  const open = taskId !== undefined;
  const detail = useApi<Detail>(taskId ? `tasks/${taskId}` : null);
  return (
    <Modal open={open} onClose={onClose} title={taskId ? "Edit task" : "New task"}>
      {taskId && detail.isError ? <ErrorState error={detail.error} />
        : taskId && !detail.data ? <Skeleton />
        : open && <TaskForm key={taskId ?? "new"} detail={detail.data && taskId ? detail.data : null} defaults={defaults} onClose={onClose} />}
    </Modal>
  );
}

function TaskForm({ detail, defaults, onClose }: { detail: Detail | null; defaults?: Partial<Task>; onClose: () => void }) {
  const task = detail?.task;
  const initial = task ?? defaults;
  const [dependsOn, setDependsOn] = useState<string[]>(task?.depends_on ?? []);
  const [newSubtask, setNewSubtask] = useState("");
  const [drafts, setDrafts] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const others = useApi<{ tasks: Task[] }>("tasks?limit=200&sort=title");
  const candidates = others.data?.tasks.filter((t) => t.id !== task?.id && (t.status !== "done" || dependsOn.includes(t.id))) ?? [];

  const save = useAction((body: object) => api(task ? `tasks/${task.id}` : "tasks", task ? "PATCH" : "POST", body),
    { success: task ? "Task saved" : "Task added", onDone: onClose });
  const remove = useAction(() => api(`tasks/${task!.id}`, "DELETE"), { success: "Task deleted", onDone: onClose });
  const duplicate = useAction(() => api(`tasks/${task!.id}/duplicate`, "POST"), { success: "Task duplicated", onDone: onClose });
  const archive = useAction((archived: boolean) => api(`tasks/${task!.id}`, "PATCH", { archived }), { success: "Done", onDone: onClose });
  const subtask = useAction(({ path, method, body }: { path: string; method: string; body?: object }) => api(path, method, body));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const text = (name: string) => String(f.get(name) ?? "").trim();
    save.mutate({
      title: text("title"),
      description: text("description"),
      dueDate: text("dueDate") || null,
      dueTime: text("dueDate") ? text("dueTime") || null : null,
      priority: Number(f.get("priority")),
      estimateMinutes: Number(f.get("estimate")),
      category: text("category"),
      tags: text("tags").split(",").map((t) => t.trim()).filter(Boolean),
      recurrence: text("recurrence") || null,
      dependsOn,
      ...(task ? { status: text("status") } : { subtasks: drafts }),
    });
  }

  function addSubtask() {
    const title = newSubtask.trim();
    if (!title) return;
    if (task) subtask.mutate({ path: `tasks/${task.id}/subtasks`, method: "POST", body: { title } });
    else setDrafts([...drafts, title]);
    setNewSubtask("");
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Title"><input name="title" className="input" required maxLength={200} defaultValue={initial?.title} autoFocus={!task} /></Field>
      <Field label="Description"><textarea name="description" className="input" rows={2} maxLength={5000} defaultValue={initial?.description} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Due date"><input type="date" name="dueDate" className="input" defaultValue={initial?.due_date ?? ""} /></Field>
        <Field label="Due time"><input type="time" name="dueTime" className="input" defaultValue={initial?.due_time ?? ""} /></Field>
        <Field label="Priority">
          <select name="priority" className="input" defaultValue={initial?.priority ?? 2}>
            {[1, 2, 3, 4].map((p) => <option key={p} value={p}>{PRIORITY[p]}</option>)}
          </select>
        </Field>
        <Field label="Estimate (minutes)"><input type="number" name="estimate" className="input" min={5} max={1440} step={5} defaultValue={initial?.estimate_minutes ?? 30} required /></Field>
        <Field label="Category"><input name="category" className="input" maxLength={60} defaultValue={initial?.category} placeholder="e.g. Study" /></Field>
        <Field label="Repeats">
          <select name="recurrence" className="input" defaultValue={initial?.recurrence ?? ""}>
            <option value="">Never</option><option value="daily">Daily</option><option value="weekdays">Weekdays</option>
            <option value="weekly">Weekly</option><option value="monthly">Monthly</option>
          </select>
        </Field>
      </div>
      <Field label="Tags" hint="Separate with commas"><input name="tags" className="input" defaultValue={initial?.tags?.join(", ")} /></Field>
      {task && (
        <Field label="Status">
          <select name="status" className="input" defaultValue={task.status}>
            <option value="todo">To do</option><option value="in_progress">In progress</option><option value="done">Done</option>
          </select>
        </Field>
      )}

      <fieldset>
        <legend className="label">Subtasks</legend>
        <ul className="space-y-1">
          {detail?.subtasks.map((s) => (
            <li key={s.id} className="flex items-center gap-2 text-sm">
              <input key={String(s.done)} type="checkbox" className="size-4 accent-(--accent)" defaultChecked={s.done} aria-label={`Done: ${s.title}`}
                onChange={(e) => subtask.mutate({ path: `subtasks/${s.id}`, method: "PATCH", body: { done: e.target.checked } })} />
              <span className={s.done ? "flex-1 text-muted line-through" : "flex-1"}>{s.title}</span>
              <IconButton label={`Remove subtask ${s.title}`} onClick={() => subtask.mutate({ path: `subtasks/${s.id}`, method: "DELETE" })}><Trash2 size={14} /></IconButton>
            </li>
          ))}
          {drafts.map((title, i) => (
            <li key={i} className="flex items-center gap-2 text-sm">
              <span className="flex-1">{title}</span>
              <IconButton label={`Remove subtask ${title}`} onClick={() => setDrafts(drafts.filter((_, j) => j !== i))}><Trash2 size={14} /></IconButton>
            </li>
          ))}
        </ul>
        <div className="mt-1 flex gap-2">
          <input className="input" placeholder="Add a subtask" aria-label="New subtask" maxLength={200} value={newSubtask}
            onChange={(e) => setNewSubtask(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSubtask(); } }} />
          <Button onClick={addSubtask} aria-label="Add subtask"><Plus size={16} /></Button>
        </div>
      </fieldset>

      {candidates.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium text-muted">Depends on ({dependsOn.length})</summary>
          <div className="mt-2 max-h-32 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
            {candidates.map((t) => (
              <label key={t.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-(--accent)" checked={dependsOn.includes(t.id)}
                  onChange={(e) => setDependsOn(e.target.checked ? [...dependsOn, t.id] : dependsOn.filter((x) => x !== t.id))} />
                <span className="truncate">{t.title}</span>
              </label>
            ))}
          </div>
        </details>
      )}

      {detail && (
        <details>
          <summary className="cursor-pointer text-sm font-medium text-muted">
            History{task!.focus_seconds > 0 && ` · ${durationLabel(task!.focus_seconds)} focused`}
          </summary>
          <ul className="mt-2 max-h-28 overflow-y-auto text-xs text-muted">
            {detail.history.map((h, i) => <li key={i}>{new Date(h.created_at).toLocaleString()} — {h.action}</li>)}
          </ul>
        </details>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {task && (
          <>
            <IconButton label="Delete task" onClick={() => setConfirmDelete(true)} className="text-danger"><Trash2 size={17} /></IconButton>
            <IconButton label="Duplicate task" onClick={() => duplicate.mutate(undefined)}><Copy size={17} /></IconButton>
            <IconButton label={task.archived_at ? "Restore from archive" : "Archive task"} onClick={() => archive.mutate(!task.archived_at)}>
              {task.archived_at ? <ArchiveRestore size={17} /> : <Archive size={17} />}
            </IconButton>
          </>
        )}
        <div className="ml-auto flex gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>{task ? "Save changes" : "Add task"}</Button>
        </div>
      </div>
      <Confirm open={confirmDelete} title="Delete this task?" message="This permanently removes the task, its subtasks and history."
        busy={remove.isPending} onClose={() => setConfirmDelete(false)} onConfirm={() => remove.mutate(undefined)} />
    </form>
  );
}
