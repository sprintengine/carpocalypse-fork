import { type Bend, LapLine, type Mid, type Table, type XZ } from './lapline';

/**
 * The road of Runaway Train, and the rails that it meets again and again. Everything on that map is measured along one of the
 * two: `d` is metres of the lap, and `u` metres of the rails. The lap goes against the clock as seen from above: over the gorge,
 * beside the train and across its rails, through the slot canyon, down into the gorge and out again below the train, up the
 * cliff onto the mesa, and down over the rails once more.
 */

/** Half of the size of the land. Both are multiples of 5, because the ground is drawn in tiles. */
export const HALF: [x: number, z: number] = [400, 290];
/** How long the lap is, in metres of the race. The drawn line is as long. */
export const LAP = 2267.5;
/** Where the start line is. */
export const START = 45;

/** The corners of the road, and how tight it goes round each of them. */
const CORNERS: readonly Bend[] = [
  // The start and a double bend, and then the leap over the gorge.
  [-275, 190], [-165, 190, 22], [-165, 138, 22],
  // Round to the rails, beside the train, and over the rails right behind a bend.
  [150, 138, 18], [150, 102, 17.5], [95, 102, 20], [95, 62, 20], [117, 62, 18], [135, 23, 20], [205, 20, 200], [268, 14, 26], [290, -45, 70],
  // The slot canyon with its double bends.
  [290, -174, 22], [240, -174, 22], [217, -148, 22], [172, -148, 22], [149, -174, 22], [50, -174, 20],
  // Down to the river, round a hairpin below the high bridge of the train, and up on the other side.
  [50, -62, 25], [28, -30, 25], [28, 32, 22], [-20, 32, 22], [-20, -30, 25], [-40, -62, 25],
  // Four hairpins up the cliff.
  [-40, -165, 18], [-77, -165, 18], [-77, -120, 18], [-114, -120, 18], [-114, -165, 18], [-150, -165, 18],
  // Down from the mesa, and over the rails right behind a double bend.
  [-150, -122, 16], [-213, -58, 19], [-184, -36, 19],
  [-184, 120, 20], [-302, 120, 20], [-302, 190, 20],
];
const line = new LapLine(CORNERS, LAP, true);
/** The place at a distance along the lap. It goes round, so any number is fine. */
export const onLap = (d: number): Mid => line.at(d);
/** The place that is `off` metres to the right of the road at a distance along it. */
export const beside = (d: number, off: number): XZ => line.beside(d, off);

/** Where roads split and join, in metres of the lap. The two crossings on the level lie between `train` and `gulch`, and between `top` and `home`. */
export const PLACES = { gate: 0, leap: 247.5, race: 415, train: 537.5, gulch: 902.5, bridge: 1275, cliff: 1532.5, top: 1797.5, home: 2100 };
export type Place = keyof typeof PLACES;

/** How high the rails lie, and the land round them. The main road meets them at this height. The mesa is the highest place, and the road beside the river the lowest one. */
export const [RAIL_Y, MESA, LOW] = [24, 52, 7];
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
/** The two places where the main road crosses the rails on the level. It also passes far below them, in the gorge. */
export function crossings(): { east: Crossing; west: Crossing } {
  if (found) return found;
  const all: Crossing[] = [];
  for (let d = 0; d < LAP; d += 0.5) {
    const [u, side] = byRails(...beside(d, 0));
    if (side * byRails(...beside(d + 0.5, 0))[1] <= 0 && Math.abs(hill(d) - RAIL_Y) < 2) all.push({ d, u });
  }
  return (found = { east: all[0], west: all[1] });
}

/** A hole in a road that people fly over: where its lip is, and how long it is. */
export interface Hole { d: number; length: number }
/**
 * The height at a distance along a road. Its slope is even between two points of the table, and changes over 24 metres at each
 * of them. Only at a hole the road may end higher than it goes on.
 */
export function climb(table: Table, d: number, holes: readonly Hole[] = []): number {
  let [low, high] = [-Infinity, Infinity];
  for (const h of holes) {
    if (d <= h.d) high = Math.min(high, h.d);
    else if (d >= h.d + h.length) low = Math.max(low, h.d + h.length);
    else [low, high] = [d, d];
  }
  let sum = 0;
  for (let k = -4; k <= 4; k++) {
    const at = Math.max(low, Math.min(high, d + k * 3));
    const i = table.findIndex((q) => q[0] > at);
    if (i <= 0) sum += table[i < 0 ? table.length - 1 : 0][1];
    else {
      const [[a, y], [b, z]] = [table[i - 1], table[i]];
      sum += y + ((z - y) * (at - a)) / (b - a);
    }
  }
  return sum / 9;
}

/** The leap over the gorge. */
export const GORGE: Hole = { d: 285, length: 42 };
/** The steps on the way down from the mesa. */
export const STEPS: readonly Hole[] = [{ d: 1834, length: 8 }, { d: 1860, length: 8 }];

/** How high the road lies. The far side of each hole is lower. */
const HILLS: Table = [
  [0, RAIL_Y], [285, RAIL_Y], [327, 21], [372, 17.5], [405, 18], [470, 26], [545, 26], [625, RAIL_Y], [900, RAIL_Y],
  // The slot canyon is higher, and behind it the road goes down to the river and up onto the mesa in one go.
  [995, 33], [1108, 33], [1220, RAIL_Y], [1302, RAIL_Y], [1385, LOW], [1421, LOW], [1531, 22], [1786, MESA],
  [1818, MESA], [1834, 50.5], [1842, 46], [1860, 43], [1868, 38.5], [1940, RAIL_Y], [LAP, RAIL_Y],
];
/** How high the road lies. It is level where it crosses the rails. */
export const hill = (d: number): number => climb(HILLS, d, [GORGE, ...STEPS]);
