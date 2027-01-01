import { GRASS } from '../pools';
import { nearestOf } from '../nearest';
import { clamp, fbm, lerp, noise, smoothstep, terrace } from '../noise';
import type { Sample } from '../track';
import { curve } from '../track';
import type { MapData, P, Scatter, Way } from './map';
import { START_ROAD, startRoad } from './startroad';
import { TEXT } from '../../text';

/**
 * A lap through a flooded jungle: a river, trunks in the road, a cliff road up to a temple, a rope bridge, and a leap off the
 * cliff into a lake. `s` is the distance along the middle line, and `off` is how far to the right of it a place is. The right
 * side is the outside of the lap.
 */
const HALF: [number, number] = [350, 250];
const BED = 1.2;
const { hypot, min, max, abs, sin, cos, PI } = Math;
type XZ = [x: number, z: number];

/** The way that people fly when they leap. The road before the lip and the lake behind it lie along it. */
const LIP: XZ = [-166, -152];
const FLY: XZ = [-0.927, 0.375];
const flown = (d: number): XZ => [LIP[0] + FLY[0] * d, LIP[1] + FLY[1] * d];

const CORNERS: XZ[] = [
  [-112, 163], [-60, 165], [20, 165], [100, 160], [180, 162], [250, 138], [222, 78], [272, 38], [250, -12], [288, -62], [262, -118], [200, -146],
  [130, -160], [50, -168], [-30, -165], [-110, -162], [-140, -159.5], LIP, flown(30), flown(60), [-258, -115], [-281, -92], [-283, -58], [-268, 0], [-238, 52],
  [-180, 42], [-130, 75], [-165, 125],
];

/** The middle line, with a point on every metre. It is a closed loop that starts at the first corner. */
const LINE = ((): XZ[] => {
  const all = curve(CORNERS.map(([x, z]): P => [x, z, 0]), true);
  all.push(all[0]);
  const far = [0];
  for (let i = 1; i < all.length; i++) far.push(far[i - 1] + hypot(all[i][0] - all[i - 1][0], all[i][1] - all[i - 1][1]));
  const count = Math.round(far[far.length - 1]);
  let j = 0;
  return Array.from({ length: count }, (_, i): XZ => {
    const d = (i / count) * far[far.length - 1];
    while (far[j + 1] < d) j++;
    const t = (d - far[j]) / (far[j + 1] - far[j]);
    return [lerp(all[j][0], all[j + 1][0], t), lerp(all[j][1], all[j + 1][1], t)];
  });
})();
const L = LINE.length;
const wrap = (s: number): number => ((s % L) + L) % L;
/** Where on the lap the road is nearest to a place. */
const at = (x: number, z: number): number => LINE.reduce((b, p, i) => (hypot(p[0] - x, p[1] - z) < hypot(LINE[b][0] - x, LINE[b][1] - z) ? i : b), 0);

function onLine(s: number): { x: number; z: number; tx: number; tz: number } {
  const i = Math.floor(wrap(s));
  const f = wrap(s) - i;
  const [a, b, p, q] = [LINE[i], LINE[(i + 1) % L], LINE[wrap(i - 4)], LINE[(i + 5) % L]];
  const l = hypot(q[0] - p[0], q[1] - p[1]);
  return { x: lerp(a[0], b[0], f), z: lerp(a[1], b[1], f), tx: (q[0] - p[0]) / l, tz: (q[1] - p[1]) / l };
}
const middle = nearestOf(LINE.filter((_, i) => i % 6 === 0));
function nearest(x: number, z: number): { s: number; off: number } {
  const best = middle(x, z) * 6;
  const p = onLine(best);
  const s = wrap(best + clamp((x - p.x) * p.tx + (z - p.z) * p.tz, -4, 4));
  const q = onLine(s);
  return { s, off: Math.sign((x - q.x) * -q.tz + (z - q.z) * q.tx) * hypot(x - q.x, z - q.z) };
}

/** Reads a list of numbers along the lap, and goes smoothly from each of them to the next. */
const table = (list: [s: number, v: number][]) => (s: number): number => {
  const i = list.findIndex((q) => q[0] > s);
  if (i === 0) return list[0][1];
  if (i < 0) return list[list.length - 1][1];
  return lerp(list[i - 1][1], list[i][1], smoothstep(list[i - 1][0], list[i][0], s));
};

const [LEAP, GAP] = [at(...LIP), 46];
/** Here the road leaves the river. */
const BANK = at(100, 160);
const [FORK, LOG_END, BRIDGE, TRUNK_END] = [at(225, 91), at(158, -155), [at(-31, -165), at(-109, -162)], at(-158, 53)];
const [SPLIT, TEMPLE, SHORE] = [at(-114, -162), [at(89, -164), at(15, -168)], at(-284, -66)];
/** The road leaves the lake here, and goes under the roots of the great tree. */
const [ROOTS, GROVE] = [at(-261, 8), at(-196, 44)];

/** How high the road is. Behind the lip it follows the way that people fall, down to the bed of the lake. */
const high = table([
  [0, 5], [at(14, 165), 5], [at(44, 163), BED], [at(74, 161), BED], [at(104, 160), 4], [at(225, 152), 7], [at(262, 54), 20], [at(255, 0), 22], [LOG_END - 20, 33], [TEMPLE[0] - 10, 35],
  [BRIDGE[0], 35], [(BRIDGE[0] + BRIDGE[1]) / 2, 34], [BRIDGE[1], 35], [SPLIT + 14, 34.4], [LEAP, 34.4], [LEAP + 15, 32], [LEAP + 30, 22], [LEAP + GAP, BED], [SHORE - 6, BED], [SHORE + 24, 5],
  [ROOTS + 50, 5.5], [at(-132, 70), 7], [at(-160, 122), 7], [L, 5],
]);
/** Half of the width of the road. */
const wide = table([
  [0, 10], [at(8, 165), 10], [at(30, 165), 13], [at(84, 160), 13], [at(116, 160), 15], [at(225, 152), 15], [at(248, 128), 9], [FORK, 8], [at(262, 48), 7], [at(272, 28), 4.6], [at(240, -131), 4.6], [at(212, -142), 7],
  [TEMPLE[0] - 40, 8], [TEMPLE[0] - 10, 4], [TEMPLE[1] + 8, 4], [TEMPLE[1] + 20, 7], [BRIDGE[0] - 14, 7], [BRIDGE[0], 3.5], [BRIDGE[1], 3.5], [BRIDGE[1] + 16, 8], [LEAP, 9], [LEAP + GAP, 16], [SHORE - 20, 14], [SHORE + 10, 8],
  [ROOTS - 20, 7], [ROOTS + 40, 7], [ROOTS + 66, 12], [GROVE - 16, 13], [GROVE + 18, 13], [TRUNK_END + 20, 10], [L, 10],
]);

const flat = (a: P, b: P): number => hypot(b[0] - a[0], b[1] - a[1]);
const long = (p: P[]): number => p.reduce((n, q, i) => (i ? n + flat(p[i - 1], q) : 0), 0);
const along = (from: number, to: number): P[] => {
  const n = Math.round((to - from) / 3);
  return Array.from({ length: n + 1 }, (_, k): P => {
    const s = lerp(from, to, k / n);
    const p = onLine(s);
    return [p.x, p.z, high(s >= L ? L : s)];
  });
};

/** A shortcut: a smooth line through some places, which leaves the road and joins it again in the same direction. */
function cut(from: number, to: number, places: XZ[], rise: (d: number, total: number) => number): P[] {
  const [a, b] = [onLine(from), onLine(to)];
  const pts = curve([[a.x, a.z, 0], [a.x + a.tx * 8, a.z + a.tz * 8, 0], ...places.map(([x, z]): P => [x, z, 0]), [b.x - b.tx * 8, b.z - b.tz * 8, 0], [b.x, b.z, 0]]);
  const total = long(pts);
  let d = 0;
  return pts.map((p, i): P => {
    if (i) d += flat(pts[i - 1], p);
    return [p[0], p[1], rise(d, total)];
  });
}
/** The hollow log climbs beside the cliff road. */
const LOG_WAY = cut(FORK, LOG_END, [[213, 44], [207, 5], [198, -42], [170, -64], [160, -90], [188, -110], [195, -136]], (d, n) => lerp(high(FORK), high(LOG_END), smoothstep(-0.1, 1.1, d / n)));
/** The fallen trunk leads from the top of the cliff over a ravine, and then a path winds down through the trees. */
const TRUNK_WAY = cut(SPLIT, TRUNK_END, [[-136, -150], [-145, -130], [-147, -108], [-141, -58], [-124, -36], [-131, -13], [-162, -14], [-198, -8], [-196, 26]], (d, n) =>
  d < 118 ? lerp(high(SPLIT), 21, smoothstep(10, 150, d) / smoothstep(10, 150, 118)) : lerp(21, high(TRUNK_END), smoothstep(118, n - 45, d)));

const [long1, long2] = [long(LOG_WAY), long(TRUNK_WAY)];

export interface Frame { x: number; y: number; z: number; tx: number; tz: number }
/** A place on a road, and the direction there. */
export function frameAt(pts: P[], d: number): Frame {
  let [i, run] = [1, 0];
  while (i < pts.length - 1 && run + flat(pts[i - 1], pts[i]) < d) run += flat(pts[i - 1], pts[i++]);
  const [a, b] = [pts[i - 1], pts[i]];
  const l = flat(a, b);
  const t = (d - run) / l;
  return { x: lerp(a[0], b[0], t), z: lerp(a[1], b[1], t), y: lerp(a[2], b[2], t), tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
}

/** The hollow log: its road, where it starts and ends, how wide it is inside, how thick its wood is, and how high its middle lies above the road. */
export const LOG = { way: LOG_WAY, from: 78, to: 136, inside: 4.7, bark: 0.9, up: 2.7 };
/** The fallen trunk that people drive along, and how thick it is. */
export const TRUNK = { way: TRUNK_WAY, from: 46, to: 118, radius: 3.7 };
/** Two pale roots stand like horns on both sides of the way onto the trunk, so that people see it from the road. */
export const HORNS = [-1, 1].map((side) => {
  const p = frameAt(TRUNK_WAY, 36);
  return [[7.4, -3, 0, 2], [7, 2, 0.4, 1.8], [7.8, 7, 1, 1.5], [7.2, 11.5, 2, 1.1], [5, 14.5, 3, 0.65], [2.4, 15.6, 4, 0.15]].map(([o, y, on, r]) => ({ x: p.x - p.tz * o * side + p.tx * on, y: p.y + y, z: p.z + p.tx * o * side + p.tz * on, r }));
});
const DOOR = [14, 24, 34, 44].map((d) => frameAt(TRUNK_WAY, d));
/** The temple stands over a stretch of the lap. `wall` is how far its walls are from the middle, and `roof` how high the ceiling is. */
export const HALL = { way: along(TEMPLE[0] - 20, TEMPLE[1] + 20), from: 20, to: 20 + TEMPLE[1] - TEMPLE[0], wall: 4.7, roof: 8.6 };
export const LAKE = { x: -264, z: -106, a: 62, b: 46 };

/** The great tree beside the road, whose roots arch over it. Each root is a line of points with a thickness. */
const HUB = ((): { x: number; z: number; y: number; radius: number } => {
  const p = onLine(ROOTS + 14);
  return { x: p.x - p.tz * 20, z: p.z + p.tx * 20, y: 5, radius: 6.4 };
})();
export const TREE = {
  ...HUB,
  roots: [-9, 4, 18, 31].map((d, k) => {
    const p = onLine(ROOTS + d);
    const tip = 11.5 + (k % 2) * 1.5;
    // It leaves the trunk, rises over the road and comes down on the other side.
    return Array.from({ length: 12 }, (_, i) => {
      const t = i / 11;
      const [ex, ez] = [p.x + p.tz * tip, p.z - p.tx * tip];
      const [bx, bz] = [HUB.x + (p.x - HUB.x) * 0.12, HUB.z + (p.z - HUB.z) * 0.12];
      return { x: lerp(bx, ex, t), z: lerp(bz, ez, t), y: i === 11 ? 1 : 3.5 + (10.5 + (k % 2) * 1.2) * sin(PI * (0.3 + 0.7 * t ** 1.25)) ** 0.8, r: lerp(2.1, 1.15, t) };
    });
  }),
};

/** A solid piece between two rings of points. */
const hull = (pts: number[]): Float32Array => new Float32Array(pts);
/** A piece of wood between two places, with six sides. */
function limb(a: { x: number; y: number; z: number; r: number }, b: { x: number; y: number; z: number; r: number }): Float32Array {
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const l = hypot(dx, dy, dz);
  const w = hypot(dx, dz) || 1;
  const side = [-dz / w, 0, dx / w];
  const up = [(-dx * dy) / (l * w), w / l, (-dz * dy) / (l * w)];
  return hull([a, b].flatMap((p) => Array.from({ length: 6 }, (_, i) => {
    const [c, s] = [cos((i * PI) / 3) * p.r, sin((i * PI) / 3) * p.r];
    return [p.x + side[0] * c + up[0] * s, p.y + up[1] * s, p.z + side[2] * c + up[2] * s];
  }).flat()));
}
/** A block beside a road, from one distance along it to another. `x` counts to the right. */
export function slab(way: P[], d0: number, d1: number, x0: number, x1: number, y0: number, y1: number): Float32Array {
  return hull([d0, d1].flatMap((d) => {
    const p = frameAt(way, d);
    return [x0, x1].flatMap((o) => [y0, y1].flatMap((y) => [p.x - p.tz * o, p.y + y, p.z + p.tx * o]));
  }));
}
function solids(): Float32Array[] {
  const out: Float32Array[] = [];
  // The log is a ring of staves. The ground closes it at the bottom.
  const n = 14;
  for (let d = LOG.from; d < LOG.to - 1; d += 7.25) {
    for (let i = 0; i < n; i++) {
      const [a0, a1] = [(i / n) * 2 * PI, ((i + 1) / n) * 2 * PI];
      if (LOG.up + sin((a0 + a1) / 2) * LOG.inside < -0.6) continue;
      out.push(hull([d, d + 7.25].flatMap((q) => {
        const p = frameAt(LOG.way, q);
        return [a0, a1].flatMap((a) => [LOG.inside, LOG.inside + LOG.bark].flatMap((r) => [p.x - p.tz * cos(a) * r, p.y + LOG.up + sin(a) * r, p.z + p.tx * cos(a) * r]));
      })));
    }
  }
  // The walls and the roof of the temple.
  const { from, to, wall, roof } = HALL;
  const step = (to - from) / 8;
  for (let i = 0; i < 8; i++) {
    const [a, b] = [from + i * step, from + (i + 1) * step];
    out.push(slab(HALL.way, a, b, wall, 26, -3, 9), slab(HALL.way, a, b, -26, -wall, -3, 9), slab(HALL.way, a, b, -wall - 1, wall + 1, roof, roof + 3));
  }
  // A pillar stands on both sides of each door.
  for (const d of [from - 1.8, to]) for (const x of [-wall - 2.2, wall]) out.push(slab(HALL.way, d, d + 1.8, x, x + 2.2, -3, roof));
  for (const root of [...TREE.roots, ...BACK, ...HORNS]) for (let i = 1; i < root.length; i++) out.push(limb(root[i - 1], root[i]));
  out.push(limb({ ...HUB, y: 0, r: HUB.radius + 1.5 }, { x: HUB.x + 0.01, z: HUB.z, y: 40, r: HUB.radius - 1.5 }));
  return out;
}

/** A tall tree whose roots stand out like fins. The picture is built from the same numbers. */
export const GIANT = { fins: 6, reach: 5.6, top: 6.5, low: 2.1, high: 1.15, tall: 47 };
export const finsOf = (variant: number): { a: number; reach: number; top: number }[] =>
  Array.from({ length: GIANT.fins }, (_, i) => ({ a: ((i + 0.35 * sin(i * 5 + variant * 3)) / GIANT.fins) * 2 * PI, reach: GIANT.reach * (0.78 + 0.22 * cos(i * 4 + variant)), top: GIANT.top * (0.8 + 0.3 * sin(i * 7 + variant)) }));
const ring = (x: number, y: number, z: number, r: number, n = 8): number[] => Array.from({ length: n }, (_, i) => [x + cos((i / n) * 2 * PI) * r, y, z + sin((i / n) * 2 * PI) * r]).flat();
const giant = (variant: number): Float32Array[] => [
  hull([...ring(0, -8, 0, GIANT.low), ...ring(0, GIANT.tall, 0, GIANT.high)]),
  ...finsOf(variant % 2).map(({ a, reach, top }) => {
    const [c, s] = [cos(a), sin(a)];
    const point = (r: number, y: number, w: number): number[] => [c * r - s * w, y, s * r + c * w];
    return hull([...[-0.75, 0.75].flatMap((w) => [...point(1.2, -8, w), ...point(1.2, top, w)]), ...[-0.3, 0.3].flatMap((w) => [...point(reach, -8, w), ...point(reach, 0.3, w), ...point(reach * 0.5, top * 0.36, w)])]);
  }),
];
/** Three trunks that have grown together. They stand in the road, 4 metres wide on each side of their middle. */
export const CLUMP = { radius: 4, stems: [0.4, 2.5, 4.6].map((a) => ({ x: cos(a) * 1.55, z: sin(a) * 1.55, lean: 0.03 })) };
const clump = (): Float32Array[] => [
  hull([...ring(0, -2, 0, CLUMP.radius, 12), ...ring(0, 0.8, 0, CLUMP.radius * 0.93, 12), ...ring(0, 5.5, 0, 2.6, 12)]),
  ...CLUMP.stems.map(({ x, z }) => hull([...ring(x, 0, z, 1.5), ...ring(x * 2.4, GIANT.tall, z * 2.4, 0.9)])),
];

/** The river comes through the gorge from the north, and leaves the map in the south. */
const GORGE = curve([[-70, -252, 0], [-69, -162, 0], [-50, -90, 0], [0, -20, 0], [62, 22, 0]]);
const RIVER = curve([[62, 22, 0], [70, 85, 0], [58, 165, 0], [48, 252, 0]]);
const OUTLET = curve([[-312, -100, 0], [-332, -84, 0], [-352, -78, 0]]);
const finders = new Map<P[], (x: number, z: number) => number>();
/** The point of a line that is nearest to a place, and how far away it is. */
function close(line: P[], x: number, z: number): [index: number, far: number] {
  let find = finders.get(line);
  if (!find) finders.set(line, (find = nearestOf(line)));
  const i = find(x, z);
  return [i, Math.sqrt((line[i][0] - x) ** 2 + (line[i][1] - z) ** 2)];
}
const off = (line: P[], x: number, z: number): number => close(line, x, z)[1];
const few = (line: P[]): P[] => line.filter((_, i) => i % 2 === 0);
const [GORGE2, RIVER2, OUTLET2, LOG2, TRUNK2] = [GORGE, RIVER, OUTLET, LOG_WAY, TRUNK_WAY].map(few);

/** How far a place is from the water of the lake, which is also below everybody who leaps. */
function lakeAt(x: number, z: number): number {
  const [dx, dz] = [x - LIP[0], z - LIP[1]];
  const d = clamp(dx * FLY[0] + dz * FLY[1], 21, 72);
  const round = (hypot((x - LAKE.x) / LAKE.a, (z - LAKE.z) / LAKE.b) - 1) * LAKE.b;
  return min(round, hypot(dx - FLY[0] * d, dz - FLY[1] * d) - 17);
}

/** On the inside: how far level ground goes on beside the road, and how wide the slope behind it is. */
const shelf = table([[0, 12], [FORK, 10], [FORK + 40, 2], [LOG_END - 40, 2], [TEMPLE[0], 24], [TEMPLE[1], 24], [BRIDGE[1], 14], [LEAP, 12], [SHORE, 12], [L, 12]]);
const fall = table([[0, 40], [FORK, 30], [FORK + 40, 8], [LOG_END - 20, 9], [TEMPLE[0], 14], [LEAP, 18], [SHORE, 40], [L, 40]]);
/** On the outside: how far from the road the land starts to rise, and how high it gets. */
const foot = table([[0, 8], [FORK, 5], [FORK + 40, 1.5], [LOG_END, 3], [TEMPLE[0], 26], [TEMPLE[1], 26], [BRIDGE[1], 14], [LEAP, 10], [SHORE - 30, 16], [SHORE + 14, 14], [ROOTS, 26], [L, 8]]);
const wall = table([[0, 9], [at(225, 152), 12], [FORK, 24], [FORK + 40, 38], [LOG_END, 50], [TEMPLE[0], 44], [LEAP, 42], [LEAP + GAP, 40], [SHORE, 32], [ROOTS, 12], [L, 9]]);

function land(x: number, z: number): number {
  const { s, off: side } = nearest(x, z);
  const [road, half] = [high(s), wide(s)];
  const [n, rough] = [fbm(x * 0.03, z * 0.03, 3), noise(x * 0.09, z * 0.09)];
  const floor = 5.5 + n * 5 + rough * 0.5;
  let y: number;
  if (side < 0) y = lerp(road + rough * 0.25, min(floor, road), smoothstep(shelf(s), shelf(s) + fall(s), -side - half + n * 5));
  else y = lerp(road + rough * 0.25, max(road, wall(s) + n * 12), terrace((side - half - foot(s) + n * 5) / 15));
  // The shortcuts have some ground beside them.
  const [i, log] = close(LOG2, x, z);
  if (log < 60) {
    const p = LOG2[i];
    const east = x > p[0];
    y = max(y, lerp(p[2] - 0.4 + rough * 0.3, y, smoothstep(east ? 6 : 10, east ? 15 : 42, log + n * 6)));
  }
  const [k, trunk] = close(TRUNK2, x, z);
  if (trunk < 40) {
    const d = (k / (TRUNK2.length - 1)) * long2;
    const p = TRUNK2[k][2];
    if (d > TRUNK.to) y = max(y, lerp(p - 0.4 + rough * 0.3, y, smoothstep(5, 24, trunk + n * 5)));
    // There is a ravine below the trunk.
    const ravine = smoothstep(TRUNK.from + 4, TRUNK.from + 13, d) * (1 - smoothstep(TRUNK.to - 13, TRUNK.to - 4, d)) * (1 - smoothstep(14, 26, trunk));
    y = lerp(y, min(y, p - 15 + n * 3), ravine);
  }
  // Hills close the view all around.
  const rim = min(HALF[0] - abs(x), HALF[1] - abs(z)) + n * 14;
  y = lerp(y, max(y, 30 + n * 24), terrace((46 - rim) / 32));
  const gorge = off(GORGE2, x, z) + rough * 1.5;
  y = lerp(0.6 + rough * 0.3, y, lerp(smoothstep(8, 34, gorge), terrace((gorge - 7) / 25), 0.7));
  const river = min(off(RIVER2, x, z) - 13, off(OUTLET2, x, z) - 9) + rough * 1.5;
  y = lerp(0.7 + rough * 0.3, y, smoothstep(0, 12, river));
  return lerp(BED - 0.1 + rough * 0.15, y, smoothstep(0, 7, lakeAt(x, z) + rough));
}

/** More roots of the great tree, which hold it up on the sides away from the road. */
export const BACK = ((): { x: number; y: number; z: number; r: number }[][] => {
  const [near] = TREE.roots;
  const facing = Math.atan2(near[11].z - TREE.z, near[11].x - TREE.x);
  const low = land(TREE.x, TREE.z);
  return Array.from({ length: 6 }, (_, i) => {
    const a = facing + 1.5 + (i / 5) * 3.4;
    const far = 15 + (i % 3) * 3;
    return Array.from({ length: 8 }, (_, j) => {
      const t = j / 7;
      const [x, z] = [TREE.x + cos(a + t * 0.2) * lerp(3, far, t), TREE.z + sin(a + t * 0.2) * lerp(3, far, t)];
      return { x, z, y: lerp(low + 9, land(x, z) - 0.6, t ** 0.75), r: lerp(1.9, 0.6, t) };
    });
  });
})();

const [CLUMPS_A, CLUMPS_B] = [[{ d: at(136, 159), lane: -1, r: 4 }, { d: at(200, 160), lane: 1, r: 4.5 }], [{ d: GROVE - SPLIT, lane: 0, r: 4 }]];
/** The width of the road, from one place on the lap to another. */
const widths = (from: number, to: number): [number, number][] => Array.from({ length: Math.ceil((to - from) / 4) + 1 }, (_, i): [number, number] => [i * 4, wide(min(from + i * 4, L))]);
const lap = (name: string, a: string, b: string, from: number, to: number, more: Partial<Way>): Way => ({ name, mark: 'none', from: a, to: b, half: 8, points: along(from, to), widths: widths(from, to), ...more });
/**
 * The second road from the start goes through the trees on the inside, and through the river. Behind it the two roads are one,
 * and it keeps to the left there, clear of the trunks, until the fork.
 */
const ASIDE = 9;
const START_WAY = startRoad(FORK, onLine, table([[0, -29], [at(96, 160), -29], [at(180, 162), -ASIDE], [at(225, 152), -ASIDE], [FORK - 4, 0]]), high);
const ways: Way[] = [
  lap('the giants', 'start', 'fork', 0, FORK, { posts: CLUMPS_A, patches: [{ ground: 'mud', from: at(100, 160), to: at(245, 143) }] }),
  lap('cliff road', 'fork', 'top', FORK, LOG_END, {}),
  {
    name: 'hollow log', mark: 'cut', colour: '#ffb52e', from: 'fork', to: 'top', half: 3, points: LOG_WAY, pull: 0.6,
    widths: [[0, 8], [22, 4], [50, 3], [long1 - 40, 3], [long1, 7.5]], patches: [{ ground: 'wood', from: LOG.from, to: LOG.to, fade: 4 }, { ground: 'moss', from: LOG.to + 4, to: long1 - 20 }],
  },
  lap('temple', 'top', 'split', LOG_END, SPLIT, {
    deck: [BRIDGE[0] - LOG_END, BRIDGE[1] - LOG_END], legs: false,
    patches: [{ ground: 'stone', from: TEMPLE[0] - LOG_END, to: TEMPLE[1] - LOG_END, fade: 6 }, { ground: 'wood', from: BRIDGE[0] - LOG_END, to: BRIDGE[1] - LOG_END, fade: 2 }],
  }),
  lap('the leap', 'split', 'join', SPLIT, TRUNK_END, {
    gap: { d: LEAP - SPLIT, length: GAP, ramp: 20, rise: 2.4, deep: 0 }, posts: CLUMPS_B, patches: [{ ground: 'mud', from: GROVE - SPLIT - 40, to: TRUNK_END - SPLIT }],
  }),
  {
    name: 'fallen trunk', mark: 'cut', colour: '#ffb52e', from: 'split', to: 'join', half: 2.6, points: TRUNK_WAY, pull: 0.55, rails: false, legs: false,
    widths: [[0, 8], [18, 4], [40, 2.6], [TRUNK.to, 2.6], [TRUNK.to + 20, 3.2], [long2 - 30, 3.2], [long2, 9]], deck: [TRUNK.from, TRUNK.to], patches: [{ ground: 'wood', from: TRUNK.from, to: TRUNK.to, fade: 4 }, { ground: 'moss', from: TRUNK.to + 60, to: long2 - 30 }],
  },
  lap('fast bends', 'join', 'start', TRUNK_END, L, {}),
  { name: 'start road', mark: 'none', colour: '#d9c7a0', from: 'clearing', to: 'fork', half: START_ROAD, points: START_WAY, start: 'left', posts: [{ d: at(200, 160), lane: 1 + ASIDE, r: 4.5 }], patches: [{ ground: 'mud', from: at(100, 160), to: at(245, 143) }] },
];

/** The trees stand well apart, so that light comes through between them. */
function scatter({ track, r, roadDist, slope, add, put }: Scatter): void {
  for (const w of [ways[0], ways[4]]) for (const { d, lane, r: size } of w.posts!) {
    const p = track.routes[ways.indexOf(w)].samples.reduce((a, b) => (abs(b.d - d) < abs(a.d - d) ? b : a));
    put('clump', p.x - p.tz * lane, p.z + p.tx * lane, d, size / CLUMP.radius);
  }
  const mid = frameAt(HALL.way, (HALL.from + HALL.to) / 2);
  const trees: XZ[] = [[HUB.x, HUB.z]];
  /** Whether a giant may stand here, `apart` metres from the next one. */
  const room = (x: number, z: number, apart: number, steep: number): boolean => {
    if (abs(x) > HALF[0] - 14 || abs(z) > HALF[1] - 14 || slope(x, z) > steep || track.heightAt(x, z) < 1.4 || off(GORGE2, x, z) < 16 || off(RIVER2, x, z) < 15) return false;
    if (hypot(x - mid.x, z - mid.z) < 46 || lakeAt(x, z) < 12 || trees.some(([a, b]) => hypot(a - x, b - z) < apart)) return false;
    // Whoever leaps needs a free sky.
    const d = clamp((x - LIP[0]) * FLY[0] + (z - LIP[1]) * FLY[1], -40, 130);
    return hypot(x - LIP[0] - FLY[0] * d, z - LIP[1] - FLY[1] * d) >= 27;
  };
  // The biggest ones stand right beside the road, with their roots just clear of it.
  for (let s = 0; s < L; s += 6) {
    const p = onLine(s);
    const side = (s / 6) % 2 ? 1 : -1;
    const size = 1.08 + r() * 0.22;
    for (const more of [0, 3, 6]) {
      const o = side * (wide(s) + GIANT.reach * size + 3 + more);
      const [x, z] = [p.x - p.tz * o, p.z + p.tx * o];
      // Its vines may not hang into the way of a road that lies higher.
      if (roadDist(x, z) < GIANT.reach * size + 2.5 || !room(x, z, 21, 0.9) || track.heightAt(x, z) + 28 * size < high(s) + 7) continue;
      trees.push([x, z]);
      add('giant', x, z, size, 0.8);
      break;
    }
  }
  for (let i = 0; i < 9000 && trees.length < 125; i++) {
    const [x, z, size] = [(r() * 2 - 1) * HALF[0], (r() * 2 - 1) * HALF[1], r()];
    if (roadDist(x, z) < 8.5 || !room(x, z, 29, 0.5)) continue;
    trees.push([x, z]);
    add('giant', x, z, 0.92 + size * 0.24, 0.4);
  }
  const free = (x: number, z: number, gap: number): boolean => abs(x) < HALF[0] - 6 && abs(z) < HALF[1] - 6 && roadDist(x, z) > gap && !trees.some(([a, b]) => hypot(a - x, b - z) < 3);
  /** A place beside a road, more often near to it than far away. */
  const beside = (far: number): Sample & { out: number } => {
    const { samples } = track.routes[Math.floor(r() * track.routes.length)];
    const p = samples[Math.floor(r() * samples.length)];
    const o = (r() < 0.5 ? -1 : 1) * (p.half + 1 + r() ** 1.6 * far);
    return { ...p, x: p.x - p.tz * o + (r() - 0.5) * 3, z: p.z + p.tx * o + (r() - 0.5) * 3, out: o };
  };
  for (let i = 0; i < 4600; i++) {
    const { x, z } = beside(34);
    const [pick, size] = [r(), r()];
    // Nothing hides the way onto the fallen trunk.
    if (DOOR.some((p) => hypot(p.x - x, p.z - z) < 15)) continue;
    if (!free(x, z, 1.4) || slope(x, z) > 1.1) continue;
    const y = track.heightAt(x, z);
    if (y < 1.7) {
      if (pick < 0.12 && y > 0.9) add('rock', x, z, 0.7 + size * 1.1, 0.3);
    } else if (pick < 0.52) add('broad', x, z, 0.75 + size * 0.75);
    else if (pick < 0.8) add('fern', x, z, 0.8 + size * 0.8);
    else if (pick < 0.86) add('bloom', x, z, 0.8 + size * 0.5);
    else if (pick < 0.94 && roadDist(x, z) > 3) add('rock', x, z, 0.6 + size * size * 2.2, 0.3);
  }
  // Red flowers lead onto the fallen trunk.
  for (let d = 24; d < 40; d += 2.6) for (const side of [-1, 1]) {
    const p = frameAt(TRUNK_WAY, d);
    const o = side * (max(5.2, 11 - (d - 14) * 0.35) + r());
    if (free(p.x - p.tz * o, p.z + p.tx * o, 1)) add('bloom', p.x - p.tz * o, p.z + p.tx * o, 0.9 + r() * 0.4);
  }
  // Boulders lie at both banks of the river and around the lake.
  for (let i = 0; i < 900; i++) {
    const p = i % 3 ? RIVER[Math.floor(r() * RIVER.length)] : [LAKE.x + (r() * 2 - 1) * 70, LAKE.z + (r() * 2 - 1) * 56];
    const [x, z, size] = [p[0] + (r() - 0.5) * 44, p[1] + (r() - 0.5) * 44, r()];
    // Whoever comes down fast slides on for a while.
    if (free(x, z, i % 3 ? 3 + size * 2 : 15) && abs(track.heightAt(x, z) - 2) < 0.8 && lakeAt(x, z) > -5) add('rock', x, z, 0.8 + size * 1.7, 0.4);
  }
  // Somebody has been here before.
  for (const [kind, s, side] of WRECKS) {
    const p = onLine(s);
    for (let o = wide(s) + 2.6; o < wide(s) + 9; o += 0.8) {
      const [x, z] = [p.x - p.tz * o * side, p.z + p.tx * o * side];
      if (roadDist(x, z) < 2.4 || trees.some(([a, b]) => hypot(a - x, b - z) < 9) || slope(x, z) > 0.45 || track.heightAt(x, z) < 1.9) continue;
      put(kind, x, z, Math.atan2(p.tx, p.tz) + side * 0.5 + s, 1);
      break;
    }
  }
}
const WRECKS: [kind: string, s: number, side: 1 | -1][] = [
  ['wreck', 44, 1], ['barrels', 58, -1], ['barrels', 104, 1], ['tank', at(30, 165), -1], ['wreck', at(92, 160), 1], ['barrels', at(98, 160), 1], ['barrels', at(160, 160), -1], ['wreck', at(224, 153), -1], ['barrels', FORK - 24, 1],
  ['tank', TEMPLE[0] - 32, 1], ['barrels', TEMPLE[0] - 26, -1], ['wreck', TEMPLE[1] + 26, 1], ['barrels', BRIDGE[0] - 10, -1], ['wreck', BRIDGE[1] + 14, 1], ['wreck', ROOTS - 34, -1], ['barrels', ROOTS + 52, -1], ['tank', GROVE - 14, 1],
  ['barrels', GROVE + 14, -1], ['wreck', at(-134, 88), 1], ['barrels', at(-150, 108), -1], ['tank', at(-163, 134), 1],
];

export const jungle: MapData = {
  ...TEXT.maps.jungle,
  skulls: 1,
  weather: 'rain',
  roofs: Array.from({ length: Math.ceil((HALL.to - HALL.from) / 3) + 1 }, (_, i) => frameAt(HALL.way, min(HALL.from + i * 3, HALL.to))).map(({ x, z }) => ({ x, z, r: HALL.wall + 1 })),
  also: ['hardcore', 'last', 'rally'],
  half: HALF,
  look: 'jungle',
  net: {
    loop: true, ways, finish: L,
    places: { start: 0, fork: FORK, top: LOG_END, split: SPLIT, join: TRUNK_END, clearing: 0 },
  },
  grounds: {
    clay: { on: 'dirt', grip: 1, colour: '#9a5a35', dust: '#b98a66' },
    mud: { on: 'mud', grip: 0.96, colour: '#6b3d24', dust: '#8a5a36', sound: 'mud' },
    wood: { grip: 0.95, colour: '#8a6441', dust: '#a58c68' },
    /** The soft floor of the forest, which only the shortcuts have. */
    moss: { grip: 0.95, top: 0.8, colour: '#6d6a2c', dust: '#8a8a4a' },
    stone: { grip: 1, colour: '#8b7455', dust: '#b8a88c' },
  },
  wet: 0.065,
  beside: GRASS,
  main: { points: [], half: 10 },
  branches: [],
  river: [...GORGE, ...RIVER.slice(1)].filter((_, i) => i % 6 === 0).map(([x, z]): XZ => [x, z]),
  cliff: [-5, 232, 30],
  startS: at(-50, 165),
  land,
  ground: ({ x, z, y, road }) => {
    const { s } = nearest(x, z);
    const giants = smoothstep(BANK, BANK + 18, s) * (1 - smoothstep(FORK - 60, FORK - 30, s));
    const grove = smoothstep(ROOTS + 60, GROVE - 20, s) * (1 - smoothstep(TRUNK_END, TRUNK_END + 20, s));
    return [road * 0.5 * max(giants, grove), 1, 1 - smoothstep(2.1, 3.4, y)];
  },
  surface: () => 'dirt',
  strips: [],
  scatter,
  solids: solids(),
  shapes: {
    giant: { solid: 'hulls', parts: giant },
    clump: { solid: 'hulls', parts: clump },
    wreck: { solid: 'hulls', parts: () => [hull([-0.95, 0.95].flatMap((x) => [-0.3, 1.5].flatMap((y) => [-2, 2].flatMap((z) => [x, y, z])))) ] },
    barrels: { solid: 'hulls', parts: () => [hull([...ring(0, -0.3, 0, 0.42), ...ring(0, 1.15, 0, 0.42)]), hull([...ring(0.95, -0.3, 0.25, 0.42), ...ring(0.95, 1.05, 0.25, 0.42)])] },
    tank: { solid: 'hulls', parts: () => [hull([-2.1, 2.1].flatMap((x) => [-0.3, 2.9].flatMap((y) => [-1.1, 1.1].flatMap((z) => [x, y, z])))) ] },
    broad: { solid: 'no' }, fern: { solid: 'no' }, bloom: { solid: 'no' },
  },
};
