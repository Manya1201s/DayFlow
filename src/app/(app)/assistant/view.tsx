"use client";

import { Bot, Plus, Send, Trash2 } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { useAction, useApi } from "@/components/providers";
import { Badge, Button, cx, ErrorState, IconButton, Notice, PageHeader } from "@/components/ui";
import { api } from "@/lib/client/api";
import type { Action } from "@/lib/services/ai";

const EXAMPLES = [
  "What should I work on now?", "Plan my day", "Show my pending tasks", "What deadlines are approaching?",
  "Move my unfinished tasks to tomorrow", "Create a study schedule", "Summarize my week", "Help me prioritize my workload",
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
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, pending]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim() && !send.isPending) send.mutate(text.trim());
  }

  return (
    <>
      <PageHeader title="Assistant" subtitle="Answers from your real data. Changes happen only after you approve them.">
        <select className="input w-auto max-w-52" aria-label="Conversation" value={id ?? ""} onChange={(e) => setId(e.target.value || null)}>
          <option value="">New conversation</option>
          {list.data?.conversations.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <IconButton label="New conversation" onClick={() => setId(null)}><Plus size={18} /></IconButton>
        <IconButton label="Delete conversation" disabled={!id} onClick={() => remove.mutate(undefined)}><Trash2 size={16} /></IconButton>
      </PageHeader>

      {list.error && <ErrorState error={list.error} retry={list.refetch} />}
      {list.data && !configured && (
        <div className="mb-3">
          <Notice>The assistant needs an OpenAI API key. Add <code>OPENAI_API_KEY</code> to <code>.env.local</code> and restart DayFlow. Everything else works without it.</Notice>
        </div>
      )}

      <div className="card flex min-h-[55dvh] flex-col">
        <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
          {messages.length === 0 && !pending && (
            <div className="py-6 text-center">
              <Bot className="mx-auto mb-3 text-accent" size={30} />
              <div className="mx-auto flex max-w-xl flex-wrap justify-center gap-2">
                {EXAMPLES.map((e) => <Button key={e} small disabled={!configured} onClick={() => send.mutate(e)}>{e}</Button>)}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={cx("max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm",
              m.role === "user" ? "ml-auto bg-accent text-on-accent" : "bg-surface-2")}>{m.content}</div>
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
          <div ref={end} />
        </div>
        <form onSubmit={submit} className="flex gap-2 border-t border-line p-3">
          <input className="input" placeholder={configured ? "Ask about your day…" : "Assistant unavailable without an API key"} aria-label="Message"
            maxLength={2000} value={text} disabled={!configured} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" variant="primary" busy={send.isPending} disabled={!configured || !text.trim()} aria-label="Send"><Send size={16} /></Button>
        </form>
      </div>
    </>
  );
}

/** Everything approval would do, in full: no clipping and no inner scrolling, so nothing sits out of sight. */
function Proposal({ action, busy, onDecide }: { action: Action; busy: boolean; onDecide: (approve: boolean) => void }) {
  const { preview } = action;
  const title = preview?.headline ?? action.summary;
  return (
    <section aria-label={`Proposed change: ${title}`} className="rounded-xl border border-accent bg-accent-soft p-3 text-sm">
      <p className="font-medium">Proposed change</p>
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
      ) : <div className="mt-2"><Badge tone={action.status === "applied" ? "accent" : "neutral"}>{action.status}</Badge></div>}
    </section>
  );
}
