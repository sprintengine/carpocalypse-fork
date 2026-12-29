import { clamp, lerp } from '../noise';

/**
 * The road along Storm Coast, as a smooth line through corners. Everything on that map is measured along it. It winds down the
 * cliffs, turns round the end of the land, and goes back low above the sea, which is always on its right.
 */

/** Half of the size of the land. */
export const HALF: [x: number, z: number] = [980, 360];
/** Pairs of a distance and a value. In between, the value changes evenly. */
export type Table = readonly (readonly [d: number, value: number])[];

/** A corner of a road, and the radius of the bend that goes round it. */
export type Corner = readonly [x: number, z: number, r: number];
const ROUTE: readonly Corner[] = [
  // Lamp Head.
  [-700, 60, 0], [-500, 60, 50], [-450, 172, 38], [-340, 185, 34], [-300, 98, 28],
  // The upper stairs.
  [-75, 98, 21], [-75, 142, 21], [-225, 142, 21], [-225, 186, 21],
  // The Needles.
  [-55, 186, 28], [-36, 116, 28], [34, 112, 28], [60, 186, 28], [128, 192, 28], [152, 118, 28], [220, 116, 28], [245, 190, 32],
  // Gull Cove, and the lower stairs behind it.
  [530, 196, 28], [552, 130, 26], [618, 130, 26], [640, 200, 26], [775, 200, 21], [775, 243, 21], [640, 243, 21], [640, 286, 21],
  // Cape Fury.
  [885, 286, 45], [885, 185, 28], [805, 140, 28], [815, 40, 32], [872, -25, 32], [858, -128, 30], [785, -145, 26], [765, -235, 26],
  // The Long Fall.
  [460, -245, 28], [442, -192, 26], [378, -192, 26], [355, -250, 28],
  // The Causeway.
  [300, -238, 34], [240, -266, 34], [180, -238, 34], [120, -266, 34],
  // Wreck Bay.
  [45, -250, 30], [15, -178, 28], [-125, -174, 28], [-155, -250, 28],
  // The last point.
  [-240, -275, 22], [-252, -216, 22], [-318, -216, 22], [-338, -262, 28],
  // The Low Road.
  [-395, -250, 34], [-455, -278, 34], [-515, -250, 34], [-575, -278, 34],
  // The harbour.
  [-645, -262, 28], [-658, -206, 25], [-725, -204, 25], [-745, -265, 28], [-930, -272, 0],
];

/** The distance between two points of the road. */
export const STEP = 2.5;
/** A place on the road and the way that it goes there. Its right is at [-tz, tx]. */
export interface Mid { x: number; z: number; tx: number; tz: number; d: number }

/** Turns corners into a line with a point about every `step` metres. Each corner becomes a part of a circle, and no bend begins all at once. */
export function rounded(corners: readonly Corner[], step = STEP): [x: number, z: number][] {
  const line: [number, number][] = [];
  corners.forEach(([x, z, r], i) => {
    const [a, b] = [corners[i - 1], corners[i + 1]];
    if (!a || !b) return void line.push([x, z]);
    const [la, lb] = [Math.hypot(a[0] - x, a[1] - z), Math.hypot(b[0] - x, b[1] - z)];
    const [ux, uz, vx, vz] = [(a[0] - x) / la, (a[1] - z) / la, (b[0] - x) / lb, (b[1] - z) / lb];
    const half = Math.acos(clamp(ux * vx + uz * vz, -1, 1)) / 2;
    if (half > 1.56) return void line.push([x, z]);
    const [reach, deep] = [r / Math.tan(half), r / Math.sin(half)];
    const [mx, mz] = [ux + vx, uz + vz];
    const m = Math.hypot(mx, mz);
    const [cx, cz] = [x + (mx / m) * deep, z + (mz / m) * deep];
    const from = Math.atan2(z + uz * reach - cz, x + ux * reach - cx);
    const to = Math.atan2(z + vz * reach - cz, x + vx * reach - cx);
    const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    const n = Math.max(2, Math.ceil((Math.abs(turn) * r) / 2));
    for (let k = 0; k <= n; k++) line.push([cx + Math.cos(from + (turn * k) / n) * r, cz + Math.sin(from + (turn * k) / n) * r]);
  });
  let out = even(line, step);
  const wide = Math.round(EASE / step);
  for (let pass = 0; pass < 2; pass++) {
    const raw = out;
    out = raw.map((p, i) => {
      const k = Math.min(wide, i, raw.length - 1 - i);
      let [x, z] = [0, 0];
      for (let j = i - k; j <= i + k; j++) {
        x += raw[j][0];
        z += raw[j][1];
      }
      return k ? [x / (2 * k + 1), z / (2 * k + 1)] : p;
    });
  }
  return even(out, step);
}
/** How many metres a bend needs to begin, about. */
const EASE = 7.5;

/** The same line with points that are all equally far apart, as near to `step` metres as its length allows. */
function even(line: readonly (readonly [number, number])[], step: number): [number, number][] {
  const far = [0];
  for (let i = 1; i < line.length; i++) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const n = Math.round(far[far.length - 1] / step);
  let j = 1;
  return Array.from({ length: n + 1 }, (_, i) => {
    const d = (i / n) * far[far.length - 1];
    while (j < line.length - 1 && far[j] < d) j++;
    const [a, b, t] = [line[j - 1], line[j], (d - far[j - 1]) / (far[j] - far[j - 1] || 1)];
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  });
}

function draw(): Mid[] {
  const line = rounded(ROUTE);
  return line.map(([x, z], i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { x, z, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l, d: i * STEP };
  });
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
  return lerp(a[1], b[1], (d - a[0]) / (b[0] - a[0]));
}

/** How high the road lies: from the cliffs down to the sea, which stands at 2 metres. The two steep places are where people come down after a big jump. */
const HILLS: Table = [
  [0, 142], [470, 141], [560, 138], [1030, 96], [1203, 90], [1323, 92], [1461, 86], [1590, 88], [1696, 88], [1774, 65], [1810, 64], [2030, 63],
  [2430, 28], [2510, 27], [2785, 31], [3130, 36], [3280, 35], [3319, 35], [3399, 13], [3480, 10], [3635, 3.4], [3660, 3.2], [3960, 3.2], [4083, 6], [4235, 7], [4375, 11], [4405, 11], [4493, 3.2],
];
/** Every change of the slope takes this many metres to both sides. */
const ROUND = 24;
export function hill(d: number): number {
  let sum = 0;
  for (let k = -6; k <= 6; k++) sum += read(HILLS, d + (k / 6) * ROUND);
  return sum / 13;
}
