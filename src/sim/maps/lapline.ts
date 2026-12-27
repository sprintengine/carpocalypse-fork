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
  const points = even(line, count);
  return points.map(([x, z], i): Mid => {
    const [a, b] = [points[(i + count - 1) % count], points[(i + 1) % count]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { x, z, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
  });
}

/** A lap through these corners that counts as `lap` metres. The line is worked out when somebody first needs it, not while the game loads. */
export class LapLine {
  private drawn: Mid[] | null = null;
  constructor(private readonly corners: readonly XZ[], readonly lap: number) {}

  /** The points of the road, one for every `STEP` metres. */
  get middles(): Mid[] {
    return (this.drawn ??= draw(this.corners, this.lap / STEP));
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
