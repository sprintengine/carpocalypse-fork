import { along, block, type Spot } from './along';
import type { Scatter } from './map';
import { runawayLand } from './runawayland';
import { beside, crossings, onLap, onRails, RAIL_Y, railLength } from './runawayroute';
import { runawayWays } from './runawayways';
import { MINE, mineEnds, ROOM, runawayScatter } from './runawayworks';

/**
 * What stands beside the roads of Runaway Train: the roof of the mine, the poles of the railway, and what people have built. The
 * picture is drawn from the same numbers, so that everything is solid where it looks solid.
 */

/** The two tunnels of the railway. The rails go into the mountain `west` and `east` metres along them. Beyond that everything is dark. */
export const MOUTHS = { west: 30, east: 984, half: 4.6, high: 7.4 };
/** The poles for the wires stand this far to the left of the rails, one every so many metres. */
export const POLES = { off: -8.5, every: 34, r: 0.17, high: 7.6 };

/** The rock above the mine is so thick. */
export const THICK = 1.2;
/** The place `d` metres along the road of the mine, as high as the road is there. */
export const inMine = (): ((d: number) => Spot) => along(runawayWays().find((w) => w.name === MINE.road)!.points);
/** The roof of the mine. The land lies below it, so without this whoever drives up on the ridge would fall through. */
function mineRoof(): Float32Array[] {
  const at = inMine();
  const [from, to] = mineEnds();
  const n = Math.ceil((to - from) / MINE.piece);
  const spot = (i: number): Spot => at(from + ((to - from) * i) / n);
  return Array.from({ length: n }, (_, i) => block(spot(i), spot(i + 1), -MINE.out, MINE.out, MINE.high, MINE.high + THICK));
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
    ...[22, 26.4, 30.8].map((d) => byMine('cart', d, 9.6, 0, [0.95, 1.6], 1.9)),
    byMine('stack', 40, 10.8, 0.3, [1.5, 2.6], 1.7),
    byTrain('tower', 652, 12.5, [2.6, 2.6], 12), byTrain('shed', 622, 14, [3, 6.5], 4.6), byTrain('stack', 604, 11.5, [1.5, 2.6], 1.7), byTrain('tower', 262, 13, [2.6, 2.6], 12),
  ]);
}
/** The same boxes for the physics, and the roof of the mine. */
export const builtWalls = (): Float32Array[] => [...mineRoof(), ...buildings().map(({ x, z, yaw, half, high }) => {
  const [c, s, y] = [Math.cos(yaw), Math.sin(yaw), runawayLand(x, z)];
  return new Float32Array([-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, high].flatMap((up) => [x + c * a * half[0] + s * b * half[1], y + up, z - s * a * half[0] + c * b * half[1]]))));
})];

let standing: { u: number; x: number; z: number }[] | null = null;
/** Every place where a pole for the wires stands. They keep away from the roads, and from the bridges over them as well. */
export function poles(): { u: number; x: number; z: number }[] {
  if (standing) return standing;
  const out: { u: number; x: number; z: number }[] = [];
  const roads = runawayWays().flatMap((w) => w.points.map(([x, z]) => [x, z, w.half + ROOM + 1]));
  for (let u = MOUTHS.west + 14; u < Math.min(railLength(), MOUTHS.east) - 8; u += POLES.every) {
    const p = onRails(u);
    const [x, z] = [p.x - p.tz * POLES.off, p.z + p.tx * POLES.off];
    if (roads.every(([a, b, far]) => Math.hypot(a - x, b - z) > far) && runawayLand(x, z) < RAIL_Y + 5) out.push({ u, x, z });
  }
  return (standing = out);
}

/** The posts with lamps before the rails. They stand so near to the road that they break like a fence. These numbers say how far before them, how far to each side of the middle of the road, and how much larger than the real thing. Another pair stands `early` metres before the rails, where people still can choose another road. */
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

/** The poles and the signals, and then everything that grows and lies there. Nothing of that is where people have built. */
export function runawayProps(s: Scatter): void {
  const { put, add } = s;
  for (const p of poles()) put('pole', p.x, p.z, Math.atan2(onRails(p.u).tx, onRails(p.u).tz));
  for (const { x, z, yaw } of signals()) put('signal', x, z, yaw);
  runawayScatter({ ...s, add: (kind, x, z, ...more) => { if (buildings().every((b) => Math.hypot(b.x - x, b.z - z) > 10)) add(kind, x, z, ...more); } });
}
