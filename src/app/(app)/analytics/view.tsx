"use client";

import { AlertTriangle, BarChart3, CheckCircle2, Clock, Target, Timer } from "lucide-react";
import { useState } from "react";
import { Bars, Columns } from "@/components/charts";
import { useApi } from "@/components/providers";
import { Card, ErrorState, PageHeader, Skeleton, StatCard, Tabs } from "@/components/ui";
import { dayLabel, durationLabel, minutesLabel, PRIORITY } from "@/lib/client/format";
import type { analytics } from "@/lib/services/analytics";

type Report = Awaited<ReturnType<typeof analytics>>;
const percent = (v: number) => `${Math.round(v * 100)}%`;

export function AnalyticsView() {
  const [range, setRange] = useState<"1" | "7" | "30">("7");
  const { data, error, refetch } = useApi<Report>(`analytics?days=${range}`);

  const header = (
    <PageHeader title="Analytics" icon={<BarChart3 size={22} />} subtitle="Calculated only from your own records. Hatched areas mean no data, not zero.">
      <Tabs label="Period" value={range} onChange={setRange} options={[["1", "Today"], ["7", "7 days"], ["30", "30 days"]]} />
    </PageHeader>
  );
  if (error) return <>{header}<ErrorState error={error} retry={refetch} /></>;
  if (!data) return <>{header}<Skeleton rows={6} /></>;

  const labelOf = (day: string) => dayLabel(day, range === "30" ? { day: "numeric", month: "short" } : { weekday: "short" });
  const column = (pick: (d: Report["series"][number]) => number | null) => data.series.map((d) => ({ key: d.day, label: labelOf(d.day), value: pick(d) }));
  const todayRate = data.series.at(-1)?.completionRate ?? null;
  const tiles: [string, string][] = [
    ["Tasks completed", String(data.totals.completed)],
    ["Focus time", durationLabel(data.totals.focusSeconds)],
    ["Focus sessions", String(data.totals.sessions)],
    range === "1" ? ["Due-today completion", todayRate === null ? "No data" : percent(todayRate)] : ["Overdue now", String(data.totals.overdue)],
  ];

  return (
    <>
      {header}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([label, value], i) => (
          <StatCard key={label} label={label} value={value}
            tone={(["success", "info", "accent", "warn"] as const)[i]}
            icon={[<CheckCircle2 key="c" size={22} />, <Clock key="f" size={22} />, <Timer key="s" size={22} />,
              range === "1" ? <Target key="r" size={22} /> : <AlertTriangle key="o" size={22} />][i]} />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {range !== "1" && (
          <>
            <Card title="Tasks completed per day"><Columns label="Tasks completed" data={column((d) => d.completed)} format={(v) => `${v} ${v === 1 ? "task" : "tasks"}`} /></Card>
            <Card title="Focus time per day"><Columns label="Focus time" data={column((d) => d.focusMinutes)} format={minutesLabel} /></Card>
            <Card title="Daily completion rate"><Columns label="Completion rate" data={column((d) => d.completionRate)} format={percent} /></Card>
            <Card title="Habit consistency"><Columns label="Habits completed" data={column((d) => d.habitRate)} format={percent} /></Card>
          </>
        )}
        <Card title="Estimated vs actual time">
          {data.estimates.length === 0
            ? <p className="text-sm text-muted">No data yet. Complete tasks that have focus sessions to compare estimates.</p>
            : <Bars series={["Estimated", "Focused"]} format={minutesLabel} rows={data.estimates.map((e) => ({ label: e.title, values: [e.estimate, e.actual] }))} />}
        </Card>
        <Card title="Open workload by category">
          {data.byCategory.length === 0 ? <p className="text-sm text-muted">No open tasks.</p>
            : <Bars format={minutesLabel} rows={data.byCategory.map((c) => ({ label: `${c.label} (${c.tasks})`, values: [c.minutes] }))} />}
        </Card>
        <Card title="Open tasks by priority">
          {data.byPriority.length === 0 ? <p className="text-sm text-muted">No open tasks.</p>
            : <Bars format={(v) => String(v)} rows={data.byPriority.map((p) => ({ label: PRIORITY[p.priority], values: [p.tasks] }))} />}
        </Card>
        <Card title="Habit streaks">
          {data.habits.length === 0 ? <p className="text-sm text-muted">No habits yet.</p> : (
            <ul className="space-y-1.5 text-sm">
              {data.habits.map((h, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="truncate">{h.name}</span>
                  <span className="shrink-0 text-muted">{h.current} {h.unit} streak · {h.rate === null ? "no data" : percent(h.rate)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
