/** Where the stick of a gamepad goes next in a menu. */

/** The middle of a button on the screen, and half of its height. */
export interface Spot { x: number; y: number; half: number }

/**
 * The nearest spot in a direction, as a place in the list, or -1 at the edge. Up and down go to the nearest row, and there to
 * whatever is closest. Sideways stays in the row, and only leaves it for something that is further over than up or down.
 */
export function nearest(from: Spot, all: readonly Spot[], x: number, y: number): number {
  let best = -1;
  let near = Infinity;
  all.forEach((to, i) => {
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const on = dx * x + dy * y;
    const off = Math.abs(dx * y) + Math.abs(dy * x);
    if (on < 4) return;
    const beside = off < Math.min(from.half, to.half);
    if (x && !beside && off > on) return;
    // Whatever is in the row comes before everything else, however far away it is.
    // What is far over to one side is not above or below, unless there is nothing else.
    const far = x ? (beside ? on : 1e5 + on + off * 3) : on * 3 + off + (off > on * 6 ? 1e5 : 0);
    if (far < near) [best, near] = [i, far];
  });
  return best;
}

/** The next one in a list of rows. Up and down go round and round, and sideways stops at the ends of a row. `lit` says which one of a row to begin with, and without one it is the last. */
export function step<T>(rows: readonly (readonly T[])[], now: T, x: number, y: number, lit: (one: T) => boolean = () => false): T {
  const at = rows.findIndex((r) => r.includes(now));
  if (at < 0) return rows[0]?.[0] ?? now;
  const row = rows[at];
  if (x) return row[Math.min(row.length - 1, Math.max(0, row.indexOf(now) + x))];
  if (!y) return now;
  const next = rows[(at + y + rows.length) % rows.length];
  return next.find(lit) ?? next.at(-1)!;
}
