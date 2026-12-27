import { clamp, lerp } from '../noise';

/**
 * The road along Storm Coast. Everything on that map is measured along it: a side road is only a list of how far beside it
 * and how far above it is, and the land rises on its left and drops to the sea on its right.
 */

/** Half of the size of the land. */
export const HALF: [x: number, z: number] = [1810, 604];
/** Pairs of a distance and a value. In between, the value changes smoothly. */
export type Table = readonly (readonly [d: number, value: number])[];

/** A straight of so many metres, or a bend of a radius through a number of degrees. Right is positive. */
type Part = readonly [length: number] | readonly [radius: number, turn: number];
const ROUTE: readonly Part[] = [
  // Lamp Head and the first headland.
  [215], [150, 50], [95], [125, -104], [90], [125, 104], [70], [150, -50], [40], [150, 62], [95], [105, -124], [100],
  // Gull Cove and the Long Fall.
  [115, 118], [70], [170, -72], [60], [230, 34], [120], [260, -36], [130],
  // Cape Fury, where the road turns round the end of the land, and the headland behind it.
  [185, -164], [110], [150, 76], [80], [110, -122], [80], [170, 58],
  // The Causeway and Wreck Bay.
  [470], [150, -56], [75], [105, 122], [75], [150, -66], [150], [140, 66], [80], [105, -120], [90], [150, 54],
  // The Low Road and the harbour.
  [1010],
];

/** The distance between two points of the road. */
export const STEP = 2.5;
/** A place on the road and the way that it goes there. Its right is at [-tz, tx]. */
export interface Mid { x: number; z: number; tx: number; tz: number; d: number }

const { abs, cos, sin, min, max, PI } = Math;

function draw(): Mid[] {
  const bends = ROUTE.flatMap(([long, turn]) => {
    if (turn === undefined) return Array.from({ length: Math.ceil(long / STEP) }, () => 0);
    const angle = (turn * PI) / 180;
    const n = Math.round((long * abs(angle)) / STEP);
    return Array.from({ length: n }, () => angle / n);
  });
  // No bend begins all at once.
  const soft = bends.map((_, i) => {
    let [sum, all] = [0, 0];
    for (let k = -12; k <= 12; k++) {
      sum += (bends[i + k] ?? 0) * (13 - abs(k));
      all += 13 - abs(k);
    }
    return sum / all;
  });
  let [x, z, a] = [0, 0, 0];
  const line = soft.map((bend, i): Mid => {
    const m = { x, z, tx: cos(a), tz: sin(a), d: i * STEP };
    a += bend;
    x += cos(a) * STEP;
    z += sin(a) * STEP;
    return m;
  });
  const middle = (list: number[]): number => (min(...list) + max(...list)) / 2;
  const [cx, cz] = [middle(line.map((m) => m.x)), middle(line.map((m) => m.z))];
  return line.map((m) => ({ ...m, x: m.x - cx, z: m.z - cz }));
}

let drawn: Mid[] | null = null;
/** The points of the road. They are worked out when somebody first needs them, not while the game loads. */
export const middles = (): Mid[] => (drawn ??= draw());
export const longOf = (): number => (middles().length - 1) * STEP;

/** The place at a distance along the road. */
export function onCoast(d: number): Mid {
  const line = middles();
  const i = clamp(d / STEP, 0, line.length - 1.001);
  const [a, b, t] = [line[Math.floor(i)], line[Math.floor(i) + 1], i % 1];
  return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t), d };
}

/** The place that is `off` metres to the right of the road at a distance along it. */
export function beside(d: number, off: number): [x: number, z: number] {
  const p = onCoast(d);
  return [p.x - p.tz * off, p.z + p.tx * off];
}

export function read(table: Table, d: number): number {
  const i = table.findIndex((q) => q[0] > d);
  if (i === 0) return table[0][1];
  if (i < 0) return table[table.length - 1][1];
  const [a, b] = [table[i - 1], table[i]];
  const t = (d - a[0]) / (b[0] - a[0]);
  // Without any sudden change in the bend, so that people can hold a side road flat out.
  return lerp(a[1], b[1], t * t * t * (t * (t * 6 - 15) + 10));
}

/** How high the road lies: from the cliffs down to the sea, which stands at 2 metres. */
const HILLS: Table = [
  [0, 142], [150, 141], [740, 124], [1320, 112], [1800, 92], [2200, 80], [2610, 55], [3460, 32], [4280, 6],
  [4410, 3.2], [4880, 3.2], [5500, 14], [6200, 6], [6400, 3.2],
];
export const hill = (d: number): number => read(HILLS, d);
