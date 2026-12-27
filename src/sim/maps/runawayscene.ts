import { fbm } from '../noise';
import type { Scatter } from './map';
import { beside, byRails, crossings, HALF, onLap, onRails, RAIL_Y, railLength } from './runawayroute';
import { runawayLand } from './runawayland';
import { farOf, runawayWays } from './runawayways';

/**
 * What stands beside the roads of Runaway Train: the walls of the mine, the poles along the rails, stones and plants. The
 * picture is drawn from the same numbers, so that everything is solid where it looks solid.
 */

/** The mine goes from here to there along its road. Its walls stand `half` metres from the middle of the road, and its roof is `high` metres above it. */
export const MINE = { road: 'mine', from: 70, to: 344, half: 6.1, high: 6.6, thick: 1.2, piece: 9 };
/** The two tunnels of the railway. The rails go into the mountain `west` and `east` metres along them. Beyond that everything is dark. */
export const MOUTHS = { west: 30, east: 984, half: 4.6, high: 7.4 };
/** The poles for the wires stand this far to the left of the rails, one every so many metres. */
export const POLES = { off: -8.5, every: 34, r: 0.17, high: 7.6 };

interface Spot { x: number; y: number; z: number; tx: number; tz: number }
/** The place `d` metres along the road of the mine, as high as the road is there. */
export function inMine(): (d: number) => Spot {
  const { points } = runawayWays().find((w) => w.name === MINE.road)!;
  const far = farOf(points);
  const at = (d: number): number[] => {
    const i = Math.min(points.length - 2, Math.max(0, far.findIndex((f) => f > d) - 1));
    const t = (d - far[i]) / (far[i + 1] - far[i]);
    return [0, 1, 2].map((k) => points[i][k] + (points[i + 1][k] - points[i][k]) * t);
  };
  return (d) => {
    const [[x, z, y], [ax, az], [bx, bz]] = [at(d), at(d - 1), at(d + 1)];
    const l = Math.hypot(bx - ax, bz - az);
    return { x, y, z, tx: (bx - ax) / l, tz: (bz - az) / l };
  };
}
/** The walls and the roof of the mine. */
export function mineWalls(): Float32Array[] {
  const at = inMine();
  const n = Math.ceil((MINE.to - MINE.from) / MINE.piece);
  const spots = Array.from({ length: n + 1 }, (_, i) => at(MINE.from + ((MINE.to - MINE.from) * i) / n));
  const block = (a: Spot, b: Spot, left: number, right: number, low: number, high: number): Float32Array =>
    new Float32Array([a, b].flatMap((p) => [left, right].flatMap((o) => [low, high].flatMap((y) => [p.x - p.tz * o, p.y + y, p.z + p.tx * o]))));
  const { half, high, thick } = MINE;
  return spots.slice(1).flatMap((b, i) => [
    ...[-1, 1].map((side) => block(spots[i], b, side * half, side * (half + thick), -2, high)),
    block(spots[i], b, -half - thick, half + thick, high, high + thick),
  ]);
}

/** What people have built beside the roads, as boxes: the middle, the turn, half of the width, half of the length, and the height. */
export interface Built { what: 'cart' | 'tower' | 'shed' | 'stack'; x: number; z: number; yaw: number; half: [number, number]; high: number }
let built: Built[] | null = null;
export function buildings(): Built[] {
  if (built) return built;
  const at = inMine();
  const byMine = (what: Built['what'], d: number, o: number, turn: number, half: [number, number], high: number): Built => { const p = at(d); return { what, x: p.x - p.tz * o, z: p.z + p.tx * o, yaw: Math.atan2(p.tx, p.tz) + turn, half, high }; };
  const byTrain = (what: Built['what'], u: number, o: number, half: [number, number], high: number): Built => { const p = onRails(u); return { what, x: p.x - p.tz * o, z: p.z + p.tx * o, yaw: Math.atan2(p.tx, p.tz), half, high }; };
  return (built = [
    ...[36, 40.4, 44.8].map((d) => byMine('cart', d, 9.6, 0, [0.95, 1.6], 1.9)),
    byMine('stack', 54, 10.4, 0.3, [1.5, 2.6], 1.7),
    byTrain('tower', 652, 12.5, [2.6, 2.6], 12), byTrain('shed', 622, 14, [3, 6.5], 4.6), byTrain('stack', 604, 11.5, [1.5, 2.6], 1.7), byTrain('tower', 262, 13, [2.6, 2.6], 12),
  ]);
}
/** The same boxes for the physics. `land` says how high the ground is. */
export const builtWalls = (land: (x: number, z: number) => number): Float32Array[] => buildings().map(({ x, z, yaw, half, high }) => {
  const [c, s, y] = [Math.cos(yaw), Math.sin(yaw), land(x, z)];
  return new Float32Array([-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, high].flatMap((up) => [x + c * a * half[0] + s * b * half[1], y + up, z - s * a * half[0] + c * b * half[1]]))));
});

/** Every place where a pole for the wires stands. */
export function poles(roadDist: (x: number, z: number) => number): { u: number; x: number; z: number }[] {
  const out: { u: number; x: number; z: number }[] = [];
  for (let u = MOUTHS.west + 14; u < Math.min(railLength(), MOUTHS.east) - 8; u += POLES.every) {
    const p = onRails(u);
    const [x, z] = [p.x - p.tz * POLES.off, p.z + p.tx * POLES.off];
    if (roadDist(x, z) > 3 && runawayLand(x, z) < RAIL_Y + 5) out.push({ u, x, z });
  }
  return out;
}

/** The posts with lamps before the rails: how far before them, how far to each side of the middle of the road, and how much larger than the real thing. Another pair stands `early` metres before the rails, where people still can choose another road. */
export const SIGNAL = { before: 14.5, off: 10.9, early: 176, size: 1.15 };
/** All of them. `crossing` is the number of the rails that they warn of. */
export function signals(): { x: number; z: number; yaw: number; crossing: number }[] {
  const { east, west } = crossings();
  return [east, west].flatMap((c, crossing) => [SIGNAL.before, SIGNAL.early].flatMap((far) => [-1, 1].map((side) => {
    const [x, z] = beside(c.d - far, side * SIGNAL.off);
    const { tx, tz } = onLap(c.d - far);
    return { x, z, yaw: Math.atan2(tx, tz), crossing };
  })));
}

/** Stones and plants of the desert. They keep away from the roads and from the rails, also where somebody may land. */
export function runawayScatter({ r, roadDist, slope, add, put }: Scatter): void {
  for (const p of poles(roadDist)) put('pole', p.x, p.z, Math.atan2(onRails(p.u).tx, onRails(p.u).tz));
  for (const { x, z, yaw } of signals()) put('signal', x, z, yaw);
  for (let i = 0; i < 5200; i++) {
    const [x, z] = [(r() * 2 - 1) * (HALF[0] - 12), (r() * 2 - 1) * (HALF[1] - 12)];
    const [what, size, side] = [r(), r(), r()];
    const [far, rails] = [roadDist(x, z), Math.abs(byRails(x, z)[1])];
    // Most of it lies where people can see it.
    if (far < 4 || rails < 11 || buildings().some((b) => Math.hypot(b.x - x, b.z - z) < 10) || side > 1.25 - far / 70) continue;
    const steep = slope(x, z);
    const here = fbm(x * 0.03 + 50, z * 0.03);
    if (what < 0.20) {
      if (far > 8 && steep < 0.8 && here > -0.1) add('rock', x, z, 0.7 + size * size * (far > 16 ? 4.2 : 1.8), 0.3 + size * 0.5);
    } else if (steep > 0.3) continue;
    else if (what < 0.265) { if (far > 6) add('cactus', x, z, 0.85 + size * 0.75); }
    else if (what < 0.62 && here < 0.12) add('bush', x, z, 0.5 + size * 0.6);
  }
}
