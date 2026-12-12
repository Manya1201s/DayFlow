"use client";

import { CheckCircle2, CheckSquare, Circle, Link2, ListChecks, Plus, Repeat, Search } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useState, type FormEvent } from "react";
import { useAction, useApi } from "@/components/providers";
import { TaskDialog } from "@/components/task-dialog";
import { Badge, Button, cx, EmptyState, ErrorState, IconButton, PageHeader, Skeleton, Tabs } from "@/components/ui";
import { api } from "@/lib/client/api";
import { dayLabel, minutesLabel, PRIORITY, PRIORITY_TONE } from "@/lib/client/format";
import type { Task } from "@/lib/services/tasks";

const VIEWS = [["all", "All"], ["today", "Today"], ["upcoming", "Upcoming"], ["overdue", "Overdue"], ["completed", "Completed"], ["archived", "Archived"]] as const;
type View = (typeof VIEWS)[number][0];
type Group = "none" | "priority" | "category";
const PAGE = 100;
const STRIPE = ["", "border-l-line", "border-l-info-vivid", "border-l-warn-vivid", "border-l-danger"];

interface List { tasks: Task[]; total: number; categories: string[]; today: string; time: string }

export function Tasks() {
  const params = useSearchParams();
  const router = useRouter();
  const view = (VIEWS.find(([v]) => v === params.get("view"))?.[0] ?? "all") as View;
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [priority, setPriority] = useState("");
  const [sort, setSort] = useState("due");
  const [group, setGroup] = useState<Group>("none");
  const [limit, setLimit] = useState(PAGE);
  const [taskId, setTaskId] = useState<string | null>();
  const [quick, setQuick] = useState("");
  const [grid, setGrid] = useState(false);
  useEffect(() => setGrid(localStorage.getItem("df-task-layout") === "grid"), []);
  function chooseLayout(next: "list" | "grid") {
    localStorage.setItem("df-task-layout", next);
    setGrid(next === "grid");
  }
  const term = useDeferredValue(search.trim());

  useEffect(() => {
    const id = params.get("task");
    if (id) setTaskId(id);
  }, [params]);

  const query = new URLSearchParams({ view, sort, limit: String(limit) });
  if (term) query.set("q", term);
  if (category) query.set("category", category);
  if (priority) query.set("priority", priority);
  const { data, error, refetch } = useApi<List>(`tasks?${query}`);

  const add = useAction((title: string) => api("tasks", "POST", { title, ...(view === "today" && data ? { dueDate: data.today } : {}) }),
    { success: "Task added", onDone: () => setQuick("") });
  const toggle = useAction((t: Task) => api<{ next: Task | null }>(`tasks/${t.id}`, "PATCH", { status: t.status === "done" ? "todo" : "done" }));

  function quickAdd(event: FormEvent) {
    event.preventDefault();
    if (quick.trim()) add.mutate(quick.trim());
  }

  const groups: [string, Task[]][] = !data ? []
    : group === "priority" ? [4, 3, 2, 1].map((p) => [PRIORITY[p], data.tasks.filter((t) => t.priority === p)])
    : group === "category" ? [...data.categories, ""].map((c) => [c || "Uncategorised", data.tasks.filter((t) => t.category === c)])
    : [["", data.tasks]];

  function row(t: Task) {
    const done = t.status === "done";
    const overdue = !done && !!t.due_date && (t.due_date < data!.today || (t.due_date === data!.today && !!t.due_time && t.due_time < data!.time));
    return (
      <li key={t.id} className={cx("card card-hover flex items-start gap-1 border-l-4 px-2 py-2.5 sm:px-3", STRIPE[t.priority])}>
        <IconButton label={done ? `Reopen ${t.title}` : `Complete ${t.title}`} onClick={() => toggle.mutate(t)}>
          {done ? <CheckCircle2 size={20} className="text-success" /> : <Circle size={20} />}
        </IconButton>
        <button type="button" className="min-w-0 flex-1 py-1.5 text-left" onClick={() => setTaskId(t.id)}>
          <span className={cx("block break-words text-sm font-semibold", done && "text-muted line-through")}>{t.title}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone={done ? "success" : t.status === "in_progress" ? "accent" : "neutral"}>{done ? "Done" : t.status === "in_progress" ? "In progress" : "To do"}</Badge>
            <Badge tone={PRIORITY_TONE[t.priority]}>{PRIORITY[t.priority]}</Badge>
            {t.due_date && <Badge tone={overdue ? "danger" : "neutral"}>{overdue && "Overdue · "}{dayLabel(t.due_date)}{t.due_time && ` ${t.due_time}`}</Badge>}
            <Badge>{minutesLabel(t.estimate_minutes)}</Badge>
            {t.category && <Badge tone="accent">{t.category}</Badge>}
            {t.tags.map((tag) => <Badge key={tag}>#{tag}</Badge>)}
            {t.subtask_total > 0 && <Badge><ListChecks size={12} aria-label="Subtasks" /> {t.subtask_done}/{t.subtask_total}</Badge>}
            {t.recurrence && <Badge><Repeat size={12} aria-hidden /> {t.recurrence}</Badge>}
            {t.blocked && <Badge tone="warn"><Link2 size={12} aria-hidden /> Blocked</Badge>}
          </span>
        </button>
      </li>
    );
  }

  return (
    <>
      <PageHeader title="Tasks" icon={<CheckSquare size={22} />} subtitle={data && `${data.total} ${data.total === 1 ? "task" : "tasks"} in this view`}>
        <Tabs label="Layout" value={grid ? "grid" : "list"} onChange={chooseLayout} options={[["list", "List"], ["grid", "Grid"]]} />
        <Button variant="primary" onClick={() => setTaskId(null)}><Plus size={16} /> New task</Button>
      </PageHeader>

      <div className="card mb-3 space-y-3 p-3">
        <Tabs label="Task views" value={view} options={VIEWS.map(([v, l]) => [v, l])} onChange={(v) => { setLimit(PAGE); router.replace(`/tasks?view=${v}`); }} />
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <div className="relative col-span-2 sm:max-w-72 sm:flex-1">
            <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input type="search" className="input pl-9" placeholder="Search tasks" aria-label="Search tasks" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="input sm:w-auto" aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {data?.categories.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select className="input sm:w-auto" aria-label="Filter by priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="">All priorities</option>
            {[4, 3, 2, 1].map((p) => <option key={p} value={p}>{PRIORITY[p]}</option>)}
          </select>
          <select className="input sm:w-auto" aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="due">Sort: due date</option><option value="priority">Sort: priority</option>
            <option value="created">Sort: newest</option><option value="title">Sort: title</option>
          </select>
          <select className="input sm:w-auto" aria-label="Group by" value={group} onChange={(e) => setGroup(e.target.value as Group)}>
            <option value="none">No grouping</option><option value="priority">By priority</option><option value="category">By category</option>
          </select>
        </div>
      </div>

      {view !== "completed" && view !== "archived" && (
        <form onSubmit={quickAdd} className="mb-3 flex gap-2">
          <input className="input" placeholder="Quick add: type a task and press Enter" aria-label="Quick add task" maxLength={200} value={quick} onChange={(e) => setQuick(e.target.value)} />
          <Button type="submit" variant="primary" busy={add.isPending}>Add</Button>
        </form>
      )}

      {error ? <ErrorState error={error} retry={refetch} /> : !data ? <Skeleton rows={5} /> : data.tasks.length === 0 ? (
        <div className="card">
          <EmptyState icon={<CheckSquare size={28} />} title={term || category || priority ? "No tasks match these filters" : "Nothing here"}>
            {view === "all" && !term && "Add your first task to start planning."}
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.filter(([, tasks]) => tasks.length).map(([label, tasks]) => (
            <section key={label}>
              {label && <h2 className="mb-1 text-sm font-semibold text-muted">{label} · {tasks.length}</h2>}
              <ul className={cx(grid ? "grid gap-3 sm:grid-cols-2 xl:grid-cols-3" : "space-y-2")}>{tasks.map(row)}</ul>
            </section>
          ))}
          {data.total > data.tasks.length && limit < 200 && <Button onClick={() => setLimit(200)}>Show more</Button>}
          {data.total > data.tasks.length && limit >= 200 && <p className="text-sm text-muted">Showing the first {data.tasks.length}. Use search or filters to narrow the list.</p>}
        </div>
      )}

      <TaskDialog taskId={taskId} defaults={view === "today" && data ? { due_date: data.today } : undefined}
        onClose={() => { setTaskId(undefined); if (params.get("task")) router.replace(`/tasks?view=${view}`); }} />
    </>
  );
}
