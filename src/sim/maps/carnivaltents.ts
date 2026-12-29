import { rollAt, WHEEL, wheelTimes } from '../bigwheel';
import { nearestOf } from '../nearest';
import { rng } from '../noise';
import type { PropShape } from '../props';
import { carnivalLand } from './carnivalland';
import { beside, HALF, HUB, onLap, POND } from './carnivalroute';
import { carnivalWays } from './carnivalways';
import type { Scatter } from './map';

/**
 * What stands on the lawns of Night Carnival: round tents, stalls, the cheeks of the clown and the stand of the big wheel. The
 * picture is drawn from the same numbers, so that everything is solid where it looks solid.
 */

/**
 * A tent or a stall. `x` and `z` are its middle on the ground. `r` is the radius of a tent, and for a stall that of the circle
 * round it. `turn` is its yaw as three.js has it in `rotation.y`. A stall is `long` along its own Z and `wide` along its own X,
 * and its open side with the counter looks along its own +X, which is towards the road. `cloth` is the colour of its stripes
 * and the one between them. `stripes` is how many there are in all.
 */
export interface Tent { x: number; z: number; r: number; kind: 'tent' | 'stall'; turn: number; long?: number; wide?: number; cloth: readonly [string, string]; stripes: number }

/** How high the wall and the top of a tent are, as parts of its radius. The cone between them reaches from the wall to the top. */
export const TENT = { wall: 0.42, top: 1.05 };
/** The size of a stall in metres, and how high its back and its front are. */
export const STALL = { long: 11, wide: 5, back: 3.2, front: 4 };
const CLOTH = [['#d8283f', '#f3e8d2'], ['#1f9fc4', '#f3e8d2'], ['#7a3bd0', '#ffd23c'], ['#f08a1c', '#f3e8d2']] as const;
/** So much lawn stays free beside every road, so that whoever is pushed off it can drive back. */
export const ROOM = 6;
/** These stand inside bends, so that nobody cuts them. */
export const CORNERS: readonly (readonly [x: number, z: number, r: number])[] = [
  [-122, 179, 11], [-122, 233, 11], [92, 166, 13], [-141, 53, 7],
];
/** Rows of stalls, each from one place to another one. They stand wherever a way across the lawns would be much shorter than the road. */
export const ROWS: readonly (readonly [ax: number, az: number, bx: number, bz: number])[] = [
  // In the hairpin beside the clown, and between it and his road.
  [45, 165, 45, 205], [50, 207, 106, 207],
  // In the hairpin up the hill, and in both bends of the dam.
  [222, 134, 268, 134], [248, -146, 248, -96], [204.5, -202, 204.5, -138],
  // Between the teacups.
  [34, -164, 92, -164], [90, -160, 90, -127], [6, -166, 6, -122], [12, -116, 52, -116],
  // Beside the big wheel, in the bend behind it, and before the dodgems.
  [-14, -46, -52, -46], [-33, -41, -33, -19], [-87, -24, -87, 32], [-122, -50, -122, 18],
];
const { hypot } = Math;

let made: Tent[] | null = null;
/** All tents and stalls. They are worked out when somebody first needs them, not while the game loads. */
export const carnivalTents = (): readonly Tent[] => (made ??= place());

function place(): Tent[] {
  const roads = carnivalWays().flatMap((w) => w.points.map(([x, z]) => [x, z, w.gap ? 8 : w.half] as const));
  const wide = roads.map((p) => p[2]);
  const near = nearestOf(roads, wide);
  const free = (x: number, z: number): number => {
    const i = near(x, z);
    return hypot(roads[i][0] - x, roads[i][1] - z) - wide[i];
  };
  /** Tents stand on the lawns, and not on the hills round the fair. */
  const level = (x: number, z: number, q: number): boolean => {
    const mid = carnivalLand(x, z);
    return [0, 1, 2, 3, 4, 5].every((a) => Math.abs(carnivalLand(x + Math.cos(a) * q, z + Math.sin(a) * q) - mid) < q * 0.22);
  };
  // The big wheel rolls through between them.
  const rolls: { x: number; z: number }[] = [];
  for (let t = 0; t < wheelTimes().ends; t += 0.15) {
    const p = rollAt(t);
    if (p) rolls.push(p);
  }
  const out: Tent[] = [];
  // Two rows of stalls beside the straight at the start, so close to each other that nobody gets caught between two of them.
  for (let s = 42; s < 112; s += 12) for (const side of [-1, 1]) {
    const [x, z] = beside(s, side * 18);
    const { tx, tz } = onLap(s);
    if (free(x, z) < ROOM + STALL.wide / 2 || CORNERS.some((q) => hypot(q[0] - x, q[1] - z) < q[2] + 9)) continue;
    out.push({ x, z, r: hypot(STALL.long, STALL.wide) / 2, kind: 'stall', turn: Math.atan2(tx * side, tz * side), long: STALL.long, wide: STALL.wide, cloth: CLOTH[Math.floor(s / 12 + (side > 0 ? 1 : 0)) % 4], stripes: 7 });
  }
  for (const [i, [x, z, q]] of CORNERS.entries()) out.push({ x, z, r: q, kind: 'tent', turn: i, cloth: CLOTH[i % 4], stripes: 12 + (i % 3) * 2 });
  for (const [i, [ax, az, bx, bz]] of ROWS.entries()) {
    const n = Math.round(hypot(bx - ax, bz - az) / STALL.long);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      out.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, r: hypot(STALL.long, STALL.wide) / 2, kind: 'stall', turn: Math.atan2(bx - ax, bz - az), long: STALL.long, wide: STALL.wide, cloth: CLOTH[(i + k) % 4], stripes: 7 });
    }
  }
  const r = rng(11);
  for (let i = 0, tents = 0; i < 3000 && tents < 62; i++) {
    const [x, z] = [(r() * 2 - 1) * (HALF[0] - 30), (r() * 2 - 1) * (HALF[1] - 25)];
    const q = 6 + r() * 11;
    const lawn = free(x, z);
    if (lawn > 62 || lawn < q + ROOM || hypot(x - HUB[0], z - HUB[1]) < 44 + q || hypot(x - POND.x, (z - POND.z) * POND.flat) < POND.r + q + 4) continue;
    if (out.some((o) => hypot(o.x - x, o.z - z) < o.r + q + 2) || rolls.some((p) => hypot(p.x - x, p.z - z) < q + 6) || !level(x, z, q)) continue;
    out.push({ x, z, r: q, kind: 'tent', turn: r() * 3, cloth: CLOTH[i % 4], stripes: 12 + (i % 3) * 2 });
    tents++;
  }
  return out;
}

const hull = (points: number[][]): Float32Array => new Float32Array(points.flat());
/** The tent for a radius of 1, and the stall in metres. */
export const SHAPES: Record<string, PropShape> = {
  tent: {
    solid: 'hulls',
    parts: () => [hull([...Array.from({ length: 14 }, (_, i) => (i / 14) * Math.PI * 2).flatMap((a) => [-0.3, TENT.wall].map((y) => [Math.cos(a), y, Math.sin(a)])), [0, TENT.top, 0]])],
  },
  // The race throws people off it before they touch it. This is for whatever flies about, and for whoever lands on it.
  bumper: { solid: 'trunk', radius: 1, half: 0.75, lift: 0.35 },
  stall: {
    solid: 'hulls',
    parts: () => [hull([-1, 1].flatMap((l) => [-1, 1].flatMap((w) => [-1.5, w < 0 ? STALL.back : STALL.front].map((y) => [(w * STALL.wide) / 2, y, (l * STALL.long) / 2]))))],
  },
};
export function carnivalScatter({ put, track }: Scatter): void {
  for (const b of track.map.fair!.bumpers) put('bumper', b.x, b.z, 0, b.r);
  for (const { kind, x, z, turn, r } of carnivalTents()) put(kind, x, z, turn, kind === 'tent' ? r : 1);
}

/**
 * The cheeks of the clown, on both sides of the road through his mouth. Each point is how far it is behind his teeth, as the
 * road goes there, and how far to the right of its middle. Both cheeks are pointed at their ends, so that people slide along
 * them. The right one is thin, because the main road is close there. They are `high` metres high.
 */
export const CHEEKS = {
  high: 9,
  left: [[-9, -7.6], [0, -6.6], [22, -6.6], [30, -8], [22, -13], [4, -15], [-5, -12]],
  right: [[-9, 7.6], [0, 6.6], [22, 6.6], [28, 7.2], [20, 9], [4, 9.6], [-5, 9]],
} as const;
/** The solid cheeks. `at` is where the teeth are and how high the road is there. */
export const cheeks = (at: { x: number; y: number; z: number; tx: number; tz: number }): Float32Array[] =>
  [CHEEKS.left, CHEEKS.right].map((side) => hull(side.flatMap(([d, o]) => [-3, CHEEKS.high].map((y) => [at.x + at.tx * d - at.tz * o, at.y + y, at.z + at.tz * d + at.tx * o]))));

/**
 * The stand of the big wheel, which stays behind when it rolls away. On both sides of the wheel two legs lead from the ground
 * up to the axle. `foot` is how far apart they stand along the wheel, `side` how far beside its middle, and `thick` half of the width of a leg.
 * The axle is as high above the ground as the wheel is big.
 */
export const STAND = { foot: 11, side: 3, thick: 0.6, axle: WHEEL.r };
/** The solid legs. `y` is how high the ground is under the wheel. */
export function stand(y: number): Float32Array[] {
  const { way } = rollAt(0)!;
  const [c, s] = [Math.cos(way), Math.sin(way)];
  const { foot, side, thick, axle } = STAND;
  return [-1, 1].flatMap((across) => [-1, 1].map((along) => hull([[foot * along, -2], [0, axle]].flatMap(([d, up]) => [-thick, thick].flatMap((a) => [-thick, thick].map((b) => {
    const [l, o] = [d + a, side * across + b];
    return [HUB[0] + c * l - s * o, y + up, HUB[1] + s * l + c * o];
  }))))));
}
