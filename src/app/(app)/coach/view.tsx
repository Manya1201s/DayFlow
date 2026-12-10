"use client";

import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useAction, useApi } from "@/components/providers";
import { Badge, Button, Card, ErrorState, Notice, PageHeader, Skeleton, Tabs } from "@/components/ui";
import { api } from "@/lib/client/api";
import { durationLabel, minutesLabel } from "@/lib/client/format";
import type { coachFacts, Review } from "@/lib/services/ai";

type Data = { facts: Awaited<ReturnType<typeof coachFacts>>; configured: boolean };

export function CoachView() {
  const [kind, setKind] = useState<"daily" | "weekly">("daily");
  const { data, error, refetch } = useApi<Data>(`ai/coach?kind=${kind}`);
  const [review, setReview] = useState<Review | null>(null);
  const ask = useAction(() => api<Review>("ai/coach", "POST", { kind }), { onDone: setReview });
  useEffect(() => setReview(null), [kind]);

  return (
    <>
      <PageHeader title="Coach" subtitle="Practical, non-judgmental suggestions based on what you actually did.">
        <Tabs label="Review period" value={kind} onChange={setKind} options={[["daily", "Daily guidance"], ["weekly", "Weekly review"]]} />
        <Button variant="primary" busy={ask.isPending} disabled={!data?.configured} onClick={() => ask.mutate(undefined)}><Sparkles size={16} /> Get AI review</Button>
      </PageHeader>

      {error ? <ErrorState error={error} retry={refetch} /> : !data ? <Skeleton /> : (
        <div className="space-y-4">
          {!data.configured && <Notice>AI reviews need <code>OPENAI_API_KEY</code> in <code>.env.local</code>. The measured facts below are available without it.</Notice>}

          <Card title={`Measured: ${data.facts.period.from}${kind === "weekly" ? ` to ${data.facts.period.to}` : ""}`}>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[["Completed", data.facts.totals.completed], ["Focus time", durationLabel(data.facts.totals.focusSeconds)], ["Open tasks", data.facts.openTasks.length], ["Overdue", data.facts.overdueCount]].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-surface-2 p-3"><dt className="text-xs text-muted">{k}</dt><dd className="text-xl font-semibold">{v}</dd></div>
              ))}
            </dl>
            {data.facts.estimateVersusActualMinutes.length > 0 && (
              <p className="mt-3 text-sm text-muted">
                On {data.facts.estimateVersusActualMinutes.length} finished tasks with tracked time you estimated{" "}
                {minutesLabel(data.facts.estimateVersusActualMinutes.reduce((s, e) => s + e.estimate, 0))} and focused{" "}
                {minutesLabel(data.facts.estimateVersusActualMinutes.reduce((s, e) => s + e.actual, 0))}.
              </p>
            )}
          </Card>

          {review && (
            <Card title="AI review">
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

          <Card title="Reflection prompts">
            <ul className="list-disc pl-5 text-sm text-muted">
              <li>What is the one thing that would make {kind === "daily" ? "today" : "this week"} feel worthwhile?</li>
              <li>Which task have you moved more than once, and what would make it smaller?</li>
              <li>When did focusing feel easiest recently?</li>
            </ul>
          </Card>
        </div>
      )}
    </>
  );
}
