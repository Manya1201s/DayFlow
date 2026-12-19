/**
 * Places timeline items in side-by-side lanes so that none is drawn on top of another.
 *
 * Very short items (a 5-minute break) are drawn taller than their real length so they stay readable and clickable.
 * Overlap is therefore decided on the drawn extent, `minMinutes` at least: otherwise a short break and the block right
 * after it would share a lane and the break's box would cover the start of the next block.
 */
export function layoutLanes<T extends { from: number; to: number }>(items: T[], minMinutes = 0) {
  const drawnEnd = (item: T) => Math.max(item.to, item.from + minMinutes);
  const sorted = [...items].sort((a, b) => a.from - b.from || a.to - b.to);
  const out: (T & { lane: number; lanes: number })[] = [];
  let group: { item: T; lane: number; end: number }[] = [];
  let groupEnd = -Infinity;
  const flush = () => {
    const lanes = Math.max(0, ...group.map((g) => g.lane + 1));
    for (const g of group) out.push({ ...g.item, lane: g.lane, lanes });
    group = [];
  };
  for (const item of sorted) {
    if (item.from >= groupEnd) flush();
    const end = drawnEnd(item);
    let lane = 0;
    while (group.some((g) => g.lane === lane && g.end > item.from)) lane++;
    group.push({ item, lane, end });
    groupEnd = Math.max(groupEnd, end);
  }
  flush();
  return out;
}
