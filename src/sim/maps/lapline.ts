import { lerp } from '../noise';

/**
 * A road that goes round, as a smooth line through a few corners. Everything on such a map is measured along it, from 0 to the
 * length of the lap: a side road is only a list of how far beside it and how far above it is.
 */

/** Pairs of a distance and a value. In between, the value changes smoothly. */
export type Table = readonly (readonly [d: number, value: number])[];
export type XZ = [x: number, z: number];
/** The distance between two points of the road, in metres of the race. */
export const STEP = 2.5;
/** A place on the road and the way that it goes there. Its right is at [-tz, tx]. */
export interface Mid { x: number; z: number; tx: number; tz: number }

/** The same closed line, with `count` points that are all equally far apart. */
function even(line: readonly XZ[], count: number): XZ[] {
  const n = line.length;
  const far = [0];
  line.forEach(([x, z], i) => far.push(far[i] + Math.hypot(line[(i + 1) % n][0] - x, line[(i + 1) % n][1] - z)));
  let j = 0;
  return Array.from({ length: count }, (_, i): XZ => {
    const d = (i / count) * far[n];
    while (far[j + 1] < d) j++;
    const [a, b, t] = [line[j], line[(j + 1) % n], (d - far[j]) / (far[j + 1] - far[j])];
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  });
}

/** A corner, and how tight the road goes round it. */
export type Bend = readonly [x: number, z: number, r?: number];

/** A line through some corners that goes straight between two of them, and round each on a circle as big as the corner says. */
function rounded(corners: readonly Bend[], closed: boolean): XZ[] {
  const n = corners.length;
  return corners.flatMap(([x, z, r = 0], i): XZ[] => {
    if (!r || (!closed && (i === 0 || i === n - 1))) return [[x, z]];
    const [a, c] = [corners[(i + n - 1) % n], corners[(i + 1) % n]];
    const [la, lc] = [Math.hypot(a[0] - x, a[1] - z), Math.hypot(c[0] - x, c[1] - z)];
    const [ax, az, cx, cz] = [(a[0] - x) / la, (a[1] - z) / la, (c[0] - x) / lc, (c[1] - z) / lc];
    const between = Math.acos(Math.max(-1, Math.min(1, ax * cx + az * cz)));
    if (Math.PI - between < 0.01) return [[x, z]];
    // From the corner to where the circle begins, and to its middle.
    const cut = r / Math.tan(between / 2);
    const [mx, mz] = [ax + cx, az + cz];
    const far = r / Math.sin(between / 2) / Math.hypot(mx, mz);
    const [ox, oz] = [x + mx * far, z + mz * far];
    const [from, to] = [Math.atan2(z + az * cut - oz, x + ax * cut - ox), Math.atan2(z + cz * cut - oz, x + cx * cut - ox)];
    const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    const steps = Math.ceil(Math.abs(turn) * r);
    return Array.from({ length: steps + 1 }, (_, k): XZ => [ox + r * Math.cos(from + (turn * k) / steps), oz + r * Math.sin(from + (turn * k) / steps)]);
  });
}

/** A road with two ends that goes round its corners like `rounded`, with a point about every `STEP` metres. */
export function trail(corners: readonly Bend[]): XZ[] {
  const line = rounded(corners, false);
  const far = [0];
  for (let i = 1; i < line.length; i++) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const count = Math.round(far[far.length - 1] / STEP);
  let j = 0;
  let points = Array.from({ length: count + 1 }, (_, i): XZ => {
    const d = Math.min(far[far.length - 1], (i / count) * far[far.length - 1]);
    while (j < line.length - 2 && far[j + 1] < d) j++;
    const [a, b, t] = [line[j], line[j + 1], (d - far[j]) / (far[j + 1] - far[j] || 1)];
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  });
  for (let pass = 0; pass < EASE; pass++) points = points.map((p, i): XZ => {
    if (!i || i === count) return p;
    const [a, b] = [points[i - 1], points[i + 1]];
    return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
  });
  return points;
}
/** How often the start and the end of each bend are made softer. */
const EASE = 6;

/** The way that the road goes at each point of a line that goes round. */
function ways(points: readonly XZ[]): Mid[] {
  const count = points.length;
  return points.map(([x, z], i): Mid => {
    const [a, b] = [points[(i + count - 1) % count], points[(i + 1) % count]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { x, z, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
  });
}

/** A line that goes round, with bends that are as tight as each corner says. */
function wind(corners: readonly Bend[], count: number): Mid[] {
  let points = even(rounded(corners, true), count);
  for (let pass = 0; pass < EASE; pass++) points = points.map((p, i): XZ => {
    const [a, b] = [points[(i + count - 1) % count], points[(i + 1) % count]];
    return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
  });
  return ways(points);
}

function draw(corners: readonly XZ[], count: number): Mid[] {
  const n = corners.length;
  let line = corners.flatMap((b, i) => {
    const [a, c, d] = [corners[(i + n - 1) % n], corners[(i + 1) % n], corners[(i + 2) % n]];
    return Array.from({ length: 40 }, (_, k): XZ => {
      const t = k / 40;
      const curve = (q: 0 | 1): number => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3);
      return [curve(0), curve(1)];
    });
  });
  // No bend begins all at once.
  for (let pass = 0; pass < 3; pass++) {
    const points = even(line, count);
    line = points.map((_, i): XZ => {
      let [x, z] = [0, 0];
      for (let k = -8; k <= 8; k++) {
        const p = points[(i + k + count) % count];
        x += p[0] / 17;
        z += p[1] / 17;
      }
      return [x, z];
    });
  }
  return ways(even(line, count));
}

/** A lap through these corners that counts as `lap` metres. The line is worked out when somebody first needs it, not while the game loads. */
export class LapLine {
  private drawn: Mid[] | null = null;
  /** With `tight`, each corner is as tight as it says. Without it, the whole line is one long sweep past them. */
  constructor(private readonly corners: readonly Bend[], readonly lap: number, private readonly tight = false) {}

  /** The points of the road, one for every `STEP` metres. */
  get middles(): Mid[] {
    return (this.drawn ??= (this.tight ? wind(this.corners, this.lap / STEP) : draw(this.corners.map(([x, z]): XZ => [x, z]), this.lap / STEP)));
  }
  /** The place at a distance along the lap. It goes round, so any number is fine. */
  at(d: number): Mid {
    const line = this.middles;
    const u = (((d % this.lap) + this.lap) % this.lap) / STEP;
    const i = Math.floor(u) % line.length;
    const [a, b, t] = [line[i], line[(i + 1) % line.length], u % 1];
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t) };
  }
  /** The place that is `off` metres to the right of the road at a distance along it. */
  beside(d: number, off: number): XZ {
    const p = this.at(d);
    return [p.x - p.tz * off, p.z + p.tx * off];
  }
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
