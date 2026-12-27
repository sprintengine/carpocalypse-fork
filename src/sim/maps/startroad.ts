import type { P } from './map';

/** Half of the width of a second road from the start. Two people stand side by side on it. */
export const START_ROAD = 6;

/**
 * The points of a second road from the start, which runs beside the first one and joins it. `line` is the first road, `off`
 * how far to the right of its middle the new one lies, and `high` how high it is, all by the distance from where both begin.
 */
export function startRoad(to: number, line: (d: number) => { x: number; z: number; tx: number; tz: number }, off: (d: number) => number, high: (d: number) => number): P[] {
  const n = Math.round(to / 3);
  return Array.from({ length: n + 1 }, (_, i): P => {
    const d = (i / n) * to;
    const [p, o] = [line(d), off(d)];
    return [p.x - p.tz * o, p.z + p.tx * o, high(d)];
  });
}
