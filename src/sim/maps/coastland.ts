import { nearestOf } from '../nearest';
import { clamp, fbm, lerp, noise, smoothstep } from '../noise';
import { farOf } from './along';
import { HALF, middles, read, rounded, type Corner } from './coastroute';
import { coastWays } from './coastways';
import { squares } from './squares';

/** The land is first worked out on squares of this size, in metres. */
const CELL = 8;
/** A place further than this from every road counts as this far away. */
const FAR = 40;

type Shape = (x: number, z: number) => number;

/** How far a place is from the edge of the nearest road, up to 40 metres. The bridges in Wreck Bay stand in the sea, so they do not count. A road with a bridge counts as `extra` metres wider. */
function clearOf(extra: number): Shape {
  const places: number[][] = [];
  for (const w of coastWays()) {
    const far = farOf(w.points);
    w.points.forEach(([x, z], i) => {
      if (['pier', 'wreck'].includes(w.name) && far[i] > w.deck![0] + 6 && far[i] < w.deck![1] - 6) return;
      places.push([x, z, (w.widths ? read(w.widths, far[i]) : w.half) + (w.deck ? extra : 0)]);
    });
  }
  // Fifty metres are enough, because no road is ten metres wide to one side.
  const spots = squares(places, 10, 5);
  return (x, z) => {
    const near = spots(x, z);
    let e = FAR;
    for (let i = 0; i < near.length; i += 3) {
      const dx = near[i] - x;
      const dz = near[i + 1] - z;
      e = Math.min(e, Math.sqrt(dx * dx + dz * dz) - near[i + 2]);
    }
    return e;
  };
}

/** Where the land ends. It goes round from the start past the end of the land to the harbour, and the coves reach into it below the roads. */
const COAST: readonly Corner[] = [
  [-1150, 96, 0], [-522, 90, 30], [-478, 190, 30], [-410, 206, 20], [-320, 206, 20], [-275, 172, 20], [-258, 206, 16], [-64, 207, 8],
  // The two coves of the Needles.
  [-28, 200, 14], [-14, 158, 13], [12, 156, 13], [30, 204, 14], [128, 211, 8], [162, 204, 14], [174, 162, 13], [200, 160, 13], [216, 206, 14],
  // Gull Cove.
  [380, 211, 8], [386, 178, 12], [409, 178, 12], [415, 212, 8], [542, 214, 12], [570, 158, 12], [598, 158, 12], [602, 214, 12], [602, 307, 12], [892, 308, 30], [907, 280, 16],
  // Cape Fury.
  [907, 172, 16], [840, 128, 20], [844, 58, 20], [898, -14, 24], [878, -152, 20], [806, -168, 16], [786, -256, 14], [635, -257, 8],
  // Salt Cove, and the rocks before the Causeway.
  [630, -219, 14], [604, -219, 14], [601, -262, 8], [462, -264, 12], [430, -217, 10], [390, -217, 10], [363, -268, 12], [300, -258, 34], [240, -286, 34], [180, -258, 34], [120, -286, 34],
  // Wreck Bay and the last point.
  [38, -272, 14], [4, -198, 18], [-114, -194, 18], [-146, -272, 14], [-242, -297, 14], [-270, -238, 12], [-302, -238, 12], [-326, -284, 12],
  // The Low Road and the harbour.
  [-395, -270, 34], [-455, -298, 34], [-515, -270, 34], [-575, -298, 34], [-650, -284, 14], [-673, -228, 10], [-712, -226, 10], [-732, -287, 14], [-1150, -296, 0],
];
/** On the two stairs nothing stands between one leg and the next, so whoever leaves the upper one falls onto the lower one. */
const STAIRS = [[-222, -78, 98, 186], [644, 771, 200, 286]];
/** The harbour stands on flat ground, up to the foot of the hill behind its houses. */
const HARBOUR = [-1200, -775, -400, -229];
/** The land falls to the sea over this many metres. */
const CLIFF = 7;

/** How far every place is from the edge of the land, below zero in the sea, how far to the right of the coast road, and how high the roads near it are. */
function sides(): { inside: Shape; off: Shape; high: Shape } {
  const line = middles().filter((_, i) => i % 4 === 0);
  const nearest = nearestOf(line.map((m) => [m.x, m.z]));
  const [nx, nz] = HALF.map((h) => Math.ceil((h * 2) / CELL) + 2);
  const [inside, off, high] = Array.from({ length: 3 }, () => new Float32Array(nx * nz));
  const coast = rounded(COAST, 4);
  const edge = nearestOf(coast);
  // Bridges and the rocks in the sea do not lift the land around them.
  const roads = coastWays().filter((w) => !w.deck && !SEA.includes(w.name)).flatMap((w) => w.points.filter((_, i) => i % 3 === 0));
  const road = nearestOf(roads);
  const fixed = new Uint8Array(nx * nz);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const k = i * nz + j;
    const [x, z] = [i * CELL - HALF[0], j * CELL - HALF[1]];
    const m = line[nearest(x, z)];
    off[k] = Math.sign((x - m.x) * -m.tz + (z - m.z) * m.tx) * Math.hypot(m.x - x, m.z - z);
    const n = edge(x, z);
    const [a, b] = [coast[Math.max(0, n - 1)], coast[Math.min(coast.length - 1, n + 1)]];
    inside[k] = Math.sign((x - coast[n][0]) * (b[1] - a[1]) - (z - coast[n][1]) * (b[0] - a[0])) * Math.hypot(coast[n][0] - x, coast[n][1] - z);
    const r = roads[road(x, z)];
    high[k] = r[2];
    fixed[k] = Math.hypot(r[0] - x, r[1] - z) < 17 ? 1 : 0;
  }
  // Between the roads the land passes slowly from one height to the other.
  for (let pass = 0; pass < 200; pass++) for (let i = 1; i < nx - 1; i++) for (let k = i * nz + 1; k < i * nz + nz - 1; k++) {
    if (!fixed[k]) high[k] = (high[k - 1] + high[k + 1] + high[k - nz] + high[k + nz]) / 4;
  }
  const between = (a: Float32Array): Shape => (x, z) => {
    const [u, v] = [clamp((x + HALF[0]) / CELL, 0, nx - 1.01), clamp((z + HALF[1]) / CELL, 0, nz - 1.01)];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const k = i * nz + j;
    return lerp(lerp(a[k], a[k + 1], v - j), lerp(a[k + nz], a[k + nz + 1], v - j), u - i);
  };
  return { inside: between(inside), off: between(off), high: between(high) };
}
/** These paths go over rocks that stand in the sea, which are a little wider than they are. */
const SEA = ['needles 1', 'needles 2', 'gull road', 'salt rocks', 'last point', 'last holes'];

const LEDGE = [2.2, 7] as const;

/** How high the rocks in the sea are, far below everything where there are none. */
function rocks(): Shape {
  const ways = coastWays().filter((w) => SEA.includes(w.name));
  const points = ways.flatMap((w) => w.points);
  const wide = ways.flatMap((w) => w.points.map(() => w.half));
  const nearest = nearestOf(points, wide);
  const [square, near] = [16, new Set<number>()];
  const key = (x: number, z: number): number => Math.floor(x / square) * 1000 + Math.floor(z / square);
  for (const [x, z] of points) for (const i of [-square, 0, square]) for (const j of [-square, 0, square]) near.add(key(x + i, z + j));
  return (x, z) => {
    if (!near.has(key(x, z))) return -Infinity;
    const i = nearest(x, z);
    const e = Math.hypot(points[i][0] - x, points[i][1] - z) - wide[i] + noise(x * 0.11, z * 0.11) * 1.2;
    return lerp(points[i][2] - 0.3, -1, smoothstep(...LEDGE, e));
  };
}

export interface Lie {
  /** How far a place is from the edge of the nearest road. */
  clear: Shape;
  /** The same, with room beside the dry roads for whoever rolls off the planks. */
  roomy: Shape;
  /** How far it is from the edge of the land. It is below zero in the sea. */
  inside: Shape;
  /** How far to the right of the coast road it is. */
  off: Shape;
  high: Shape;
  rocks: Shape;
}
let known: Lie | null = null;
export const lie = (): Lie => (known ??= { clear: clearOf(0), roomy: clearOf(4), rocks: rocks(), ...sides() });

/** Rock stands between the roads, so that nobody cuts across, and higher hills lie away from them. At its edge the land drops to the sea. */
export function coastLand(x: number, z: number): number {
  const { roomy, inside, high, rocks: stands } = lie();
  const rough = fbm(x * 0.03, z * 0.03);
  const shore = inside(x, z) + noise(x * 0.09, z * 0.09) * 1.5;
  const bed = Math.max(-1 + rough, stands(x, z));
  if (shore < -CLIFF) return bed;
  const [y, e] = [high(x, z), roomy(x, z)];
  const bare = STAIRS.some(([west, east, north, south]) => x > west && x < east && z > north && z < south);
  const [west, east, north, south] = HARBOUR;
  const out = Math.max(west - x, x - east, north - z, z - south);
  const rock = bare ? 0 : smoothstep(0, 16, out) * (smoothstep(1, 7, e) * (5.5 + rough * 2) + smoothstep(8, 40, e) * (17 + rough * 9));
  const top = y - 0.3 + rock * smoothstep(1, 14, shore);
  return Math.max(bed, lerp(-1 + rough, top, smoothstep(-CLIFF, 0, shore)));
}
