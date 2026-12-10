export interface TimerState {
  status: "running" | "paused" | "completed" | "cancelled";
  planned_seconds: number;
  started_at: string;
  paused_at: string | null;
  paused_seconds: number;
  ended_at: string | null;
}

/** Active (unpaused) seconds, derived only from server timestamps. */
export function elapsedSeconds(s: TimerState, now: Date): number {
  const stop = s.ended_at ?? s.paused_at;
  const end = stop ? Date.parse(stop) : now.getTime();
  return Math.max(0, Math.floor((end - Date.parse(s.started_at)) / 1000) - s.paused_seconds);
}

export const remainingSeconds = (s: TimerState, now: Date) => Math.max(0, s.planned_seconds - elapsedSeconds(s, now));

export function formatClock(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
