"use client";

import { useState } from "react";
import { cx } from "./ui";

/**
 * Single-series column chart. A null value means "no data" and is drawn as a
 * hatched gap, distinct from a measured zero (a baseline tick).
 */
export function Columns({ label, data, format }: {
  label: string;
  data: { key: string; label: string; value: number | null }[];
  format: (v: number) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value ?? 0));
  const peak = data.findIndex((d) => d.value === max);
  const shown = active === null ? null : data[active];
  const every = Math.ceil(data.length / 7);
  return (
    <figure>
      <p className="mb-2 h-5 text-xs text-muted" aria-live="polite">
        {shown ? `${shown.label}: ${shown.value === null ? "no data" : format(shown.value)}` : `Peak ${peak >= 0 ? format(max) : "—"}`}
      </p>
      <div className="flex h-36 items-end gap-0.5 border-b border-line" onMouseLeave={() => setActive(null)}>
        {data.map((d, i) => (
          <button key={d.key} type="button" onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
            aria-label={`${label}, ${d.label}: ${d.value === null ? "no data" : format(d.value)}`}
            className="flex h-full min-w-0 flex-1 items-end justify-center">
            {d.value === null ? (
              <span className="h-full w-full opacity-40" style={{ background: "repeating-linear-gradient(45deg, transparent 0 4px, var(--border) 4px 5px)" }} />
            ) : (
              <span className={cx("w-full max-w-7 rounded-t-lg transition-colors", active === i ? "bg-accent-strong" : "bg-chart-1")}
                style={{ height: d.value === 0 ? 2 : `${(d.value / max) * 100}%` }} />
            )}
          </button>
        ))}
      </div>
      <div className="mt-1 flex gap-0.5 text-[10px] text-muted" aria-hidden>
        {data.map((d, i) => <span key={d.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">{i % every === 0 ? d.label : ""}</span>)}
      </div>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-muted">View as table</summary>
        <div className="mt-1 max-h-40 overflow-y-auto">
          <table className="w-full">
            <caption className="sr-only">{label}</caption>
            <tbody>{data.map((d) => <tr key={d.key}><th scope="row" className="text-left font-normal text-muted">{d.label}</th><td className="text-right tabular-nums">{d.value === null ? "No data" : format(d.value)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Horizontal bars with direct labels. Two series show a legend. */
export function Bars({ rows, format, series }: {
  rows: { label: string; values: number[] }[];
  format: (v: number) => string;
  series?: [string, string];
}) {
  const max = Math.max(1, ...rows.flatMap((r) => r.values));
  const colors = ["bg-chart-1", "bg-chart-2"];
  return (
    <div>
      {series && (
        <ul className="mb-3 flex gap-4 text-xs text-muted">
          {series.map((s, i) => <li key={s} className="flex items-center gap-1.5"><span className={cx("size-2.5 rounded-sm", colors[i])} aria-hidden />{s}</li>)}
        </ul>
      )}
      <ul className="space-y-3">
        {rows.map((r, index) => (
          <li key={index}>
            <p className="mb-1 truncate text-sm">{r.label}</p>
            <div className="space-y-0.5">
              {r.values.map((v, i) => (
                <div key={i} className="flex items-center gap-2" title={`${series?.[i] ?? r.label}: ${format(v)}`}>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-2"><div className={cx("h-full rounded-full", colors[i])} style={{ width: `${Math.max(1, (v / max) * 100)}%` }} /></div>
                  <span className="w-16 shrink-0 text-right text-xs tabular-nums text-muted">{format(v)}</span>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
