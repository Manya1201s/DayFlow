"use client";

import { CheckCircle2, Clock, GraduationCap, Lightbulb, ListTodo, AlertTriangle, MessageCircleQuestion, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useAction, useApi } from "@/components/providers";
import { Badge, Button, Card, ErrorState, IconTile, Notice, PageHeader, Skeleton, StatCard, Tabs } from "@/components/ui";
import { api } from "@/lib/client/api";
import { durationLabel, minutesLabel } from "@/lib/client/format";
import type { coachFacts, Review } from "@/lib/services/ai";

type Data = { facts: Awaited<ReturnType<typeof coachFacts>>; configured: boolean };

export function CoachView() {
  const [kind, setKind] = useState<"daily" | "weekly">("daily");
  const { data, error, refetch } = useApi<Data>(`ai/coach?kind=${kind}`);
  const [review, setReview] = useState<Review | null>(null);
  const ask = useAction(() => api<Review>("ai/coach", "POST", { kind }), { onDone: setReview });
  // A review or a failure belongs to the period it was asked for.
  const { reset } = ask;
  useEffect(() => { setReview(null); reset(); }, [kind, reset]);

  return (
    <>
      <PageHeader title="Coach" icon={<GraduationCap size={22} />} subtitle="Practical, non-judgmental suggestions based on what you actually did.">
        <Tabs label="Review period" value={kind} onChange={setKind} options={[["daily", "Daily guidance"], ["weekly", "Weekly review"]]} />
        <Button variant="primary" busy={ask.isPending} disabled={!data?.configured} onClick={() => ask.mutate(undefined)}><Sparkles size={16} /> Get AI review</Button>
      </PageHeader>

      {error ? <ErrorState error={error} retry={refetch} /> : !data ? <Skeleton /> : (
        <div className="space-y-4">
          {!data.configured && <Notice>AI reviews need <code>OPENAI_API_KEY</code> in <code>.env.local</code>. The measured facts below are available without it.</Notice>}

          <Card title={`Measured: ${data.facts.period.from}${kind === "weekly" ? ` to ${data.facts.period.to}` : ""}`}>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <StatCard icon={<CheckCircle2 size={22} />} tone="success" label="Completed" value={data.facts.totals.completed} />
              <StatCard icon={<Clock size={22} />} tone="info" label="Focus time" value={durationLabel(data.facts.totals.focusSeconds)} />
              <StatCard icon={<ListTodo size={22} />} label="Open tasks" value={data.facts.openTasks.length} />
              <StatCard icon={<AlertTriangle size={22} />} tone="warn" label="Overdue" value={data.facts.overdueCount} />
            </div>
            {data.facts.estimateVersusActualMinutes.length > 0 && (
              <p className="mt-3 text-sm text-muted">
                On {data.facts.estimateVersusActualMinutes.length} finished tasks with tracked time you estimated{" "}
                {minutesLabel(data.facts.estimateVersusActualMinutes.reduce((s, e) => s + e.estimate, 0))} and focused{" "}
                {minutesLabel(data.facts.estimateVersusActualMinutes.reduce((s, e) => s + e.actual, 0))}.
              </p>
            )}
          </Card>

          {ask.isPending && <Notice tone="accent">Writing your {kind === "daily" ? "daily guidance" : "weekly review"} from the measured facts below…</Notice>}
          {ask.isError && (
            <div role="alert" className="flex items-start gap-2 rounded-2xl border border-danger bg-danger-soft px-4 py-3 text-sm text-danger">
              <AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0" />
              <p><span className="font-semibold">The AI review failed.</span> {ask.error.message} The measured facts below are unaffected.</p>
            </div>
          )}

          {review && (
            <Card title={<span className="flex items-center gap-2"><Sparkles size={17} className="text-accent" aria-hidden /> AI review</span>} className="hero">
              <p className="text-sm">{review.summary}</p>
              <h3 className="mt-4 text-sm font-semibold">Observations</h3>
              <ul className="mt-1 space-y-1 text-sm">
                {review.observations.map((o, i) => <li key={i} className="flex gap-2"><Badge tone={o.basis === "measured" ? "accent" : "warn"}>{o.basis}</Badge><span>{o.text}</span></li>)}
              </ul>
              <h3 className="mt-4 text-sm font-semibold">Suggestions</h3>
              <ul className="mt-1 list-disc pl-5 text-sm">{review.suggestions.map((s, i) => <li key={i}>{s}</li>)}</ul>
              <h3 className="mt-4 text-sm font-semibold">Reflect</h3>
              <p className="mt-1 text-sm italic">{review.reflection}</p>
            </Card>
          )}

          <section aria-labelledby="reflection">
            <h2 id="reflection" className="mb-3 text-base font-semibold">Reflection prompts</h2>
            <ul className="grid gap-3 md:grid-cols-3">
              {[
                `What is the one thing that would make ${kind === "daily" ? "today" : "this week"} feel worthwhile?`,
                "Which task have you moved more than once, and what would make it smaller?",
                "When did focusing feel easiest recently?",
              ].map((prompt, i) => (
                <li key={prompt} className="card flex gap-3 p-4 text-sm font-medium">
                  <IconTile tone={(["accent", "warn", "info"] as const)[i]}>{i === 1 ? <Lightbulb size={20} /> : <MessageCircleQuestion size={20} />}</IconTile>
                  <span>{prompt}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </>
  );
}
