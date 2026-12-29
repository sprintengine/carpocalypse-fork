import { LapLine, read, type Mid, type Table, type XZ } from './lapline';

/**
 * The road of Runaway Train, and the rails that it crosses twice in every lap. Everything on that map is measured along one of
 * the two: `d` is metres of the lap, and `u` metres of the rails. The lap goes against the clock as seen from above.
 */

/** Half of the size of the land. Both are multiples of 5, because the ground is drawn in tiles. */
export const HALF: [x: number, z: number] = [520, 340];
/** How long the lap is, in metres of the race. The drawn line is 2289 metres long. */
export const LAP = 2200;
/** Where the start line is. */
export const START = 110;

const CORNERS: readonly XZ[] = [
  // The straight at the start, and up to the rails.
  [-300, 254], [-215, 255], [-135, 238], [-100, 165], [-68, 92], [10, 56],
  // Beside the train, over the rails in the east, and round the rim.
  [115, 52], [220, 52], [322, 45], [384, -14], [410, -98], [400, -188], [330, -248], [225, -222], [130, -248],
  // Past the mine, towards the train, and over the rails in the west.
  [58, -205], [40, -125], [-15, -66], [-100, -52], [-190, -54], [-280, -52], [-372, -46], [-430, 16], [-440, 92], [-428, 170], [-382, 232],
];
const line = new LapLine(CORNERS, LAP);
/** The place at a distance along the lap. It goes round, so any number is fine. */
export const onLap = (d: number): Mid => line.at(d);
/** The place that is `off` metres to the right of the road at a distance along it. */
export const beside = (d: number, off: number): XZ => line.beside(d, off);

/** How high the rails lie. They are level, and the main road meets them at this height. */
export const RAIL_Y = 11;
/** The rails swing this far to both sides, and once in so many metres. */
export const SWAY = { wide: 9, long: 95 };
interface Rails { line: Mid[]; long: number }
let laid: Rails | null = null;
/** From the edge of the land in the west to the one in the east, with a point for each metre. They go on in tunnels at both ends. */
function rails(): Rails {
  if (laid) return laid;
  const points: Mid[] = [];
  const step = 0.05;
  for (let x = -HALF[0], u = 0; x <= HALF[0]; x += step) {
    const slope = (SWAY.wide / SWAY.long) * Math.cos(x / SWAY.long);
    const l = Math.hypot(1, slope);
    if (u >= points.length) points.push({ x, z: SWAY.wide * Math.sin(x / SWAY.long), tx: 1 / l, tz: slope / l });
    u += step * l;
  }
  return (laid = { line: points, long: points.length - 1 });
}
/** How long the rails are that can be seen. */
export const railLength = (): number => rails().long;
/** The place at a distance along the rails. Beyond their ends they go straight on. */
export function onRails(u: number): Mid {
  const { line: all, long } = rails();
  const at = Math.max(0, Math.min(long - 0.001, u));
  const [a, b, t] = [all[Math.floor(at)], all[Math.floor(at) + 1], at % 1];
  const mix = (k: keyof Mid): number => a[k] + (b[k] - a[k]) * t;
  const [tx, tz] = [mix('tx'), mix('tz')];
  return { x: mix('x') + (u - at) * tx, z: mix('z') + (u - at) * tz, tx, tz };
}
/** Where a place is, seen from the rails: how far along them, and how far to their right. */
export function byRails(x: number, z: number): [u: number, side: number] {
  let u = x + HALF[0];
  for (let i = 0; i < 4; i++) {
    const p = onRails(u);
    u += (x - p.x) * p.tx + (z - p.z) * p.tz;
  }
  const p = onRails(u);
  return [u, (z - p.z) * p.tx - (x - p.x) * p.tz];
}

/** Where a road meets the rails. */
export interface Crossing { d: number; u: number }
let found: { east: Crossing; west: Crossing } | null = null;
/** The two places where the main road crosses the rails. */
export function crossings(): { east: Crossing; west: Crossing } {
  if (found) return found;
  const all: Crossing[] = [];
  for (let d = 0; d < LAP; d += 0.5) {
    const [u, side] = byRails(...beside(d, 0));
    if (side * byRails(...beside(d + 0.5, 0))[1] <= 0) all.push({ d, u });
  }
  return (found = { east: all[0], west: all[1] });
}

/** How high the road lies. It is level where it crosses the rails. */
let hills: Table | null = null;
export function hill(d: number): number {
  if (!hills) {
    const { east, west } = crossings();
    hills = [[0, 11], [150, 11], [430, 12], [east.d - 60, RAIL_Y], [east.d + 60, RAIL_Y], [1020, 16], [1260, 15], [west.d - 60, RAIL_Y], [west.d + 60, RAIL_Y], [LAP, 11]];
  }
  return read(hills, d);
}
