"use client";

import { AlertTriangle, Bot, CalendarClock, CheckSquare, Flag, ListTodo, MessageSquare, Plus, Send, Sparkles, Sunrise, Target, TrendingUp, Trash2, Wand2 } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { RobotArt } from "@/components/illustrations";
import { useAction, useApi } from "@/components/providers";
import { Badge, Button, cx, ErrorState, IconButton, IconTile, Notice, PageHeader, type Tone } from "@/components/ui";
import { api } from "@/lib/client/api";
import type { Action } from "@/lib/services/ai";

const EXAMPLES: [string, typeof Target, Tone][] = [
  ["What should I work on now?", Target, "accent"], ["Plan my day", Sunrise, "warn"], ["Show my pending tasks", ListTodo, "info"],
  ["What deadlines are approaching?", CalendarClock, "danger"], ["Move my unfinished tasks to tomorrow", Wand2, "accent"],
  ["Create a study schedule", CheckSquare, "success"], ["Summarize my week", TrendingUp, "info"], ["Help me prioritize my workload", Flag, "warn"],
];

interface Thread { messages: { role: "user" | "assistant"; content: string }[]; actions: Action[] }

export function AssistantView() {
  const list = useApi<{ conversations: { id: string; title: string }[]; configured: boolean }>("ai/conversations");
  const [id, setId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const thread = useApi<Thread>(id ? `ai/conversations/${id}` : null);
  const end = useRef<HTMLDivElement>(null);

  const send = useAction((message: string) => api<{ conversationId: string }>("ai/chat", "POST", { conversationId: id, message }), {
    onDone: (r) => { setId(r.conversationId); setText(""); },
  });
  // A refused approval means the preview is out of date, so reload it.
  const decide = useAction((v: { id: string; approve: boolean; fingerprint?: string }) =>
    api(`ai/actions/${v.id}`, "POST", { approve: v.approve, fingerprint: v.fingerprint })
      .catch(async (error) => { await thread.refetch(); throw error; }));
  const remove = useAction(() => api(`ai/conversations/${id}`, "DELETE"), { onDone: () => setId(null) });

  const configured = list.data?.configured ?? false;
  const messages = id ? thread.data?.messages ?? [] : [];
  const pending = send.isPending ? send.variables : null;

  useEffect(() => {
    // An empty chat stays at the top, so the title is not scrolled away on small screens.
    if (messages.length || pending) end.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, pending]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim() && !send.isPending) send.mutate(text.trim());
  }

  return (
    <>
      <PageHeader title="Assistant" icon={<Bot size={22} />} subtitle="Answers from your real data. Changes happen only after you approve them.">
        <select className="input w-auto max-w-52 lg:hidden" aria-label="Conversation" value={id ?? ""} onChange={(e) => { send.reset(); setId(e.target.value || null); }}>
          <option value="">New conversation</option>
          {list.data?.conversations.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <IconButton label="New conversation" onClick={() => { send.reset(); setId(null); }}><Plus size={18} /></IconButton>
        <IconButton label="Delete conversation" disabled={!id} onClick={() => remove.mutate(undefined)}><Trash2 size={16} /></IconButton>
      </PageHeader>

      {list.error && <ErrorState error={list.error} retry={list.refetch} />}
      {list.data && !configured && (
        <div className="mb-3">
          <Notice>The assistant needs an OpenAI API key. Add <code>OPENAI_API_KEY</code> to <code>.env.local</code> and restart DayFlow. Everything else works without it.</Notice>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label="Conversation history" className="card hidden self-start p-3 lg:block">
        <h2 className="mb-2 px-1 text-sm font-semibold">History</h2>
        {!list.data?.conversations.length && <p className="px-1 text-xs text-muted">Your conversations will appear here.</p>}
        <ul className="max-h-[60dvh] space-y-1 overflow-y-auto">
          {list.data?.conversations.map((c) => (
            <li key={c.id}>
              <button type="button" aria-current={c.id === id ? "true" : undefined} onClick={() => { send.reset(); setId(c.id); }}
                className={cx("flex min-h-10 w-full items-center gap-2 rounded-xl px-2 text-left text-sm", c.id === id ? "bg-accent-soft font-semibold text-accent-strong" : "text-muted hover:bg-surface-2")}>
                <MessageSquare size={14} aria-hidden className="shrink-0" /> <span className="truncate">{c.title}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="card flex min-h-[60dvh] flex-col">
        <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
          {messages.length === 0 && !pending && (
            <div className="py-4 text-center">
              <RobotArt className="mx-auto size-24" />
              <p className="mt-3 text-lg font-bold">How can I help with your day?</p>
              <p className="mt-1 text-sm text-muted">Pick a suggestion or write your own.</p>
              <div className="mx-auto mt-4 grid max-w-2xl gap-2 text-left sm:grid-cols-2">
                {EXAMPLES.map(([text, Icon, tone]) => (
                  <button key={text} type="button" disabled={!configured} onClick={() => send.mutate(text)}
                    className="card card-hover flex items-center gap-3 p-3 text-sm font-medium disabled:pointer-events-none disabled:opacity-60">
                    <IconTile tone={tone}><Icon size={18} /></IconTile> {text}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={cx("flex items-end gap-2", m.role === "user" && "justify-end")}>
              {m.role === "assistant" && <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><Sparkles size={15} /></span>}
              <div className={cx("max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm",
                m.role === "user" ? "rounded-br-md bg-accent text-on-accent" : "rounded-bl-md border border-line bg-surface-2")}>
                <span className="sr-only">{m.role === "user" ? "You: " : "DayFlow: "}</span>{m.content}
              </div>
            </div>
          ))}
          {pending && (
            <>
              <div className="ml-auto max-w-[85%] rounded-2xl bg-accent px-3.5 py-2 text-sm text-on-accent">{pending}</div>
              <div className="w-fit animate-pulse rounded-2xl bg-surface-2 px-3.5 py-2 text-sm text-muted">Looking at your data…</div>
            </>
          )}
          {id && thread.data?.actions.map((a) => (
            <Proposal key={a.id} action={a} busy={decide.isPending}
              onDecide={(approve) => decide.mutate({ id: a.id, approve, fingerprint: approve ? a.preview!.fingerprint : undefined })} />
          ))}
          {send.isError && (
            <div className="flex items-start gap-2 rounded-2xl border border-danger bg-danger-soft px-4 py-3 text-sm text-danger">
              <AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0" />
              <p><span className="font-semibold">That request failed.</span> {send.error.message}</p>
            </div>
          )}
          <div ref={end} />
        </div>
        <form onSubmit={submit} className="flex gap-2 border-t border-line p-3">
          <input className="input" placeholder={configured ? "Ask about your day…" : "Assistant unavailable without an API key"} aria-label="Message"
            maxLength={2000} value={text} disabled={!configured} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" variant="primary" busy={send.isPending} disabled={!configured || !text.trim()} aria-label="Send"><Send size={16} /></Button>
        </form>
      </div>
      </div>
    </>
  );
}

/** Everything approval would do, in full: no clipping and no inner scrolling, so nothing sits out of sight. */
function Proposal({ action, busy, onDecide }: { action: Action; busy: boolean; onDecide: (approve: boolean) => void }) {
  const { preview } = action;
  const title = preview?.headline ?? action.summary;
  return (
    <section aria-label={`Proposed change: ${title}`} className={cx("rounded-2xl border-2 p-3 text-sm sm:p-4", preview ? "border-warn-vivid bg-accent-soft" : "border-line bg-surface-2")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold">Proposed change</p>
        {preview && <Badge tone="warn">Waiting for your approval</Badge>}
      </div>
      <p className="mt-0.5 break-words">{title}</p>
      {preview ? (
        <>
          <ul className="mt-2 space-y-2">
            {preview.items.map((item, i) => (
              <li key={i} className="rounded-lg border border-line bg-surface p-2.5">
                <p className="break-words font-medium">{item.heading}</p>
                <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
                  {item.rows.map(([label, value], j) => (
                    <Fragment key={j}>
                      <dt className="text-muted">{label}</dt>
                      <dd className="whitespace-pre-wrap break-words">{value}</dd>
                    </Fragment>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">
            This list is built by DayFlow from exactly what would be saved, not written by the AI. Nothing changes unless you approve.
          </p>
          {preview.blocked && <div className="mt-2"><Notice>{preview.blocked}</Notice></div>}
          <div className="mt-2 flex gap-2">
            <Button small variant="primary" busy={busy} disabled={!!preview.blocked} onClick={() => onDecide(true)}>Approve</Button>
            <Button small disabled={busy} onClick={() => onDecide(false)}>Reject</Button>
          </div>
        </>
      ) : <div className="mt-2"><Badge tone={action.status === "applied" ? "success" : "neutral"}>{action.status}</Badge></div>}
    </section>
  );
}
