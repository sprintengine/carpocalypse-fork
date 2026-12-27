import { lerp } from '../noise';

/**
 * The road round Night Carnival. Everything on that map is measured along it, from 0 to `LAP`: a side road is only a list of
 * how far beside it and how far above it is. The lap goes against the clock as seen from above, and curls in towards the big
 * wheel from both sides.
 */

/** Half of the size of the land. */
export const HALF: [x: number, z: number] = [460, 290];
/** The big wheel stands here, in the middle of the lap. */
export const HUB: readonly [x: number, z: number] = [20, 30];
/** The duck pond, which is wider than it is long. It is so shallow that people drive through it, and its water stands `full` metres below its bank. The big wheel ends in it. */
export const POND = { x: -250, z: 152, r: 24, flat: 1.4, deep: 1.7, full: 0.7 };
/** How long the lap is, in metres of the race. The drawn line is 2337 metres long. */
export const LAP = 2400;
/** Where the start line is. */
export const START = 110;

/** Pairs of a distance and a value. In between, the value changes smoothly. */
export type Table = readonly (readonly [d: number, value: number])[];
type XZ = [x: number, z: number];
const CORNERS: readonly XZ[] = [
  // The straight with the stalls, and round the clown.
  [-301, 196], [-162, 202], [-19, 196], [124, 202], [244, 191], [325, 138], [340, 50], [287, -21],
  // The merry-go-round, and the straight beside the roller coaster.
  [196, -36], [143, -94], [160, -164], [100, -212], [-10, -206], [-119, -212], [-229, -202], [-315, -153],
  // Past the ghost train to the dodgems, and round the pond.
  [-334, -69], [-272, -13], [-177, -13], [-113, 34], [-143, 99], [-239, 92], [-334, 80], [-380, 138],
];

/** The distance between two points of the road, in metres of the race. */
export const STEP = 2.5;
const COUNT = LAP / STEP;
/** A place on the road and the way that it goes there. Its right is at [-tz, tx]. */
export interface Mid { x: number; z: number; tx: number; tz: number }

/** The same closed line, with `COUNT` points that are all equally far apart. */
function even(line: readonly XZ[]): XZ[] {
  const n = line.length;
  const far = [0];
  line.forEach(([x, z], i) => far.push(far[i] + Math.hypot(line[(i + 1) % n][0] - x, line[(i + 1) % n][1] - z)));
  let j = 0;
  return Array.from({ length: COUNT }, (_, i): XZ => {
    const d = (i / COUNT) * far[n];
    while (far[j + 1] < d) j++;
    const [a, b, t] = [line[j], line[(j + 1) % n], (d - far[j]) / (far[j + 1] - far[j])];
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  });
}

function draw(): Mid[] {
  const n = CORNERS.length;
  let line = CORNERS.flatMap((b, i) => {
    const [a, c, d] = [CORNERS[(i + n - 1) % n], CORNERS[(i + 1) % n], CORNERS[(i + 2) % n]];
    return Array.from({ length: 40 }, (_, k): XZ => {
      const t = k / 40;
      const curve = (q: 0 | 1): number => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3);
      return [curve(0), curve(1)];
    });
  });
  // No bend begins all at once.
  for (let pass = 0; pass < 3; pass++) {
    const points = even(line);
    line = points.map((_, i): XZ => {
      let [x, z] = [0, 0];
      for (let k = -8; k <= 8; k++) {
        const p = points[(i + k + COUNT) % COUNT];
        x += p[0] / 17;
        z += p[1] / 17;
      }
      return [x, z];
    });
  }
  const points = even(line);
  return points.map(([x, z], i): Mid => {
    const [a, b] = [points[(i + COUNT - 1) % COUNT], points[(i + 1) % COUNT]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { x, z, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
  });
}

let drawn: Mid[] | null = null;
/** The points of the road. They are worked out when somebody first needs them, not while the game loads. */
export const middles = (): Mid[] => (drawn ??= draw());

/** The place at a distance along the lap. It goes round, so any number is fine. */
export function onLap(d: number): Mid {
  const line = middles();
  const u = (((d % LAP) + LAP) % LAP) / STEP;
  const i = Math.floor(u) % COUNT;
  const [a, b, t] = [line[i], line[(i + 1) % COUNT], u % 1];
  return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t) };
}
/** The place that is `off` metres to the right of the road at a distance along it. */
export function beside(d: number, off: number): [x: number, z: number] {
  const p = onLap(d);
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

/** How high the road lies. It hardly climbs, because heavy vehicles lose too much on a hill. */
const HILLS: Table = [[0, 8], [560, 8], [860, 10], [1160, 11.5], [1560, 13], [1850, 11], [2110, 9], [LAP, 8]];
export const hill = (d: number): number => read(HILLS, d);
