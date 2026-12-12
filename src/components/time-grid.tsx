"use client";

// Day/week timeline with pointer-based drag to move and resize (mouse and touch).
// Every block is also a button, so editing works from the keyboard.
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { atMinutes, zoned } from "@/lib/domain/time";
import { dayLabel, timeOf } from "@/lib/client/format";
import { cx } from "./ui";

export interface GridItem {
  id: string;
  start: string;
  end: string;
  title: string;
  tone: "event" | "task" | "break" | "done";
  movable: boolean;
}

const HOUR = 52; // px
const SNAP = 15;

const TONES = {
  event: "bg-info-soft border-info-vivid text-ink",
  task: "bg-accent-soft border-accent text-ink",
  break: "bg-surface-2 border-line text-muted",
  done: "bg-surface-2 border-accent text-muted line-through",
};

/** Places overlapping items side by side. */
function layout<T extends { from: number; to: number }>(items: T[]) {
  const sorted = [...items].sort((a, b) => a.from - b.from || a.to - b.to);
  const out: (T & { lane: number; lanes: number })[] = [];
  let group: (T & { lane: number; lanes: number })[] = [];
  let groupEnd = 0;
  const flush = () => {
    const lanes = Math.max(0, ...group.map((g) => g.lane + 1));
    for (const g of group) out.push({ ...g, lanes });
    group = [];
  };
  for (const item of sorted) {
    if (item.from >= groupEnd) flush();
    let lane = 0;
    while (group.some((g) => g.lane === lane && g.to > item.from)) lane++;
    group.push({ ...item, lane, lanes: 1 });
    groupEnd = Math.max(groupEnd, item.to);
  }
  flush();
  return out;
}

interface Drag { id: string; mode: "move" | "resize"; x: number; y: number; dMin: number; dDay: number; width: number }

export function TimeGrid({ days, timeZone, items, today, startHour = 7, endHour = 21, onMove, onSelect, onCreate }: {
  days: string[];
  timeZone: string;
  items: GridItem[];
  today: string;
  startHour?: number;
  endHour?: number;
  onMove?: (item: GridItem, start: string, end: string) => void;
  onSelect?: (item: GridItem) => void;
  onCreate?: (day: string, minutes: number) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const moved = useRef(false);
  const columns = useRef<HTMLDivElement>(null);

  const placed = items.map((item) => {
    const s = zoned(item.start, timeZone);
    const from = s.minutes;
    const to = Math.min(24 * 60, from + (Date.parse(item.end) - Date.parse(item.start)) / 60_000);
    return { item, day: s.date, from, to };
  });
  const first = Math.min(startHour, ...placed.map((p) => Math.floor(p.from / 60)));
  const last = Math.max(endHour, ...placed.map((p) => Math.ceil(p.to / 60)));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const px = (minutes: number) => ((minutes - first * 60) / 60) * HOUR;
  const now = zoned(new Date(), timeZone);

  function begin(e: ReactPointerEvent, item: GridItem, mode: Drag["mode"]) {
    if (!item.movable || !onMove || e.button !== 0) return;
    e.stopPropagation();
    // Capture on the pressed element itself, so a plain click still reaches the button.
    (e.target as Element).setPointerCapture(e.pointerId);
    moved.current = false;
    setDrag({ id: item.id, mode, x: e.clientX, y: e.clientY, dMin: 0, dDay: 0, width: (columns.current?.clientWidth ?? 1) / days.length });
  }

  function update(e: ReactPointerEvent) {
    if (!drag) return;
    const dMin = Math.round(((e.clientY - drag.y) / HOUR) * 60 / SNAP) * SNAP;
    const dDay = drag.mode === "move" ? Math.round((e.clientX - drag.x) / drag.width) : 0;
    if (dMin || dDay) moved.current = true;
    setDrag({ ...drag, dMin, dDay });
  }

  function finish(p: (typeof placed)[number]) {
    if (!drag) return;
    const { mode, dMin, dDay } = drag;
    setDrag(null);
    if (!dMin && !dDay) return;
    const length = p.to - p.from;
    const dayIndex = Math.min(days.length - 1, Math.max(0, days.indexOf(p.day) + dDay));
    const from = mode === "move" ? Math.min(24 * 60 - length, Math.max(0, p.from + dMin)) : p.from;
    const size = mode === "resize" ? Math.max(SNAP, Math.min(24 * 60 - from, length + dMin)) : length;
    const start = atMinutes(days[dayIndex], from, timeZone);
    onMove!(p.item, start.toISOString(), new Date(start.getTime() + size * 60_000).toISOString());
  }

  return (
    <div className="card overflow-x-auto">
      <div style={{ minWidth: days.length > 1 ? 44 + days.length * 96 : undefined }}>
        {days.length > 1 && (
          <div className="flex border-b border-line pl-11 text-center text-xs font-medium">
            {days.map((d) => <div key={d} className={cx("flex-1 py-2.5", d === today ? "bg-accent-soft font-bold text-accent-strong" : "text-muted")}>{dayLabel(d)}</div>)}
          </div>
        )}
        <div className="flex py-2">
          <div className="w-11 shrink-0">
            {hours.map((h) => <div key={h} style={{ height: HOUR }} className="pr-2 text-right text-[11px] leading-none text-muted">{String(h).padStart(2, "0")}</div>)}
          </div>
          <div ref={columns} className="flex flex-1">
            {days.map((day, column) => (
              <div key={day} className={cx("relative flex-1 border-l border-line", day === today && days.length > 1 && "bg-accent-soft/40")} style={{ height: hours.length * HOUR }}
                onDoubleClick={(e) => {
                  if (!onCreate || e.target !== e.currentTarget) return;
                  const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                  onCreate(day, first * 60 + Math.floor((y / HOUR) * 4) * 15);
                }}>
                {hours.map((h, i) => <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-line/60" style={{ top: i * HOUR }} />)}
                {day === now.date && now.minutes >= first * 60 && now.minutes <= last * 60 && (
                  <div className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-danger" style={{ top: px(now.minutes) }} aria-label={`Current time ${now.time}`} />
                )}
                {layout(placed.filter((p) => p.day === day)).map((p) => {
                  const dragging = drag?.id === p.item.id ? drag : null;
                  const height = Math.max(18, px(p.to + (dragging?.mode === "resize" ? dragging.dMin : 0)) - px(p.from) - 2);
                  const range = `${timeOf(p.item.start, timeZone)}–${timeOf(p.item.end, timeZone)}`;
                  const dDay = dragging ? Math.min(days.length - 1 - column, Math.max(-column, dragging.dDay)) : 0;
                  return (
                    <div key={p.item.id}
                      className={cx("absolute overflow-hidden rounded-lg border-l-4 text-xs shadow-sm", TONES[p.item.tone], dragging && "z-30 opacity-90 shadow-lg", p.item.movable && onMove && "cursor-grab")}
                      style={{
                        top: px(p.from) + (dragging?.mode === "move" ? (dragging.dMin / 60) * HOUR : 0),
                        height,
                        left: `calc(${(p.lane / p.lanes) * 100}% + 2px)`,
                        width: `calc(${100 / p.lanes}% - 4px)`,
                        transform: dDay ? `translateX(${dDay * dragging!.width}px)` : undefined,
                        touchAction: p.item.movable && onMove ? "none" : undefined,
                      }}
                      onPointerDown={(e) => begin(e, p.item, "move")} onPointerMove={update} onPointerUp={() => finish(p)} onPointerCancel={() => setDrag(null)}>
                      <button type="button" className="block size-full px-1.5 py-0.5 text-left align-top"
                        aria-label={`${p.item.title}, ${range}`}
                        onClick={() => { if (!moved.current) onSelect?.(p.item); moved.current = false; }}>
                        <span className="block truncate font-medium">{p.item.title}</span>
                        {height > 30 && <span className="block truncate text-muted">{range}</span>}
                      </button>
                      {p.item.movable && onMove && (
                        <div aria-hidden className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize"
                          onPointerDown={(e) => begin(e, p.item, "resize")} onPointerMove={(e) => { e.stopPropagation(); update(e); }} onPointerUp={(e) => { e.stopPropagation(); finish(p); }} />
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
