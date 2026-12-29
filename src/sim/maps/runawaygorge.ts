import { nearestOf } from '../nearest';
import { fbm, lerp, smoothstep } from '../noise';
import { curve, WATER_Y } from '../track';
import type { P } from './map';

/** The gorge of Runaway Train. A river comes along the back of the mesa, turns, and runs through the middle of the map. */

/** The middle of the river, from its source to the edge of the land, and how far to each side of it the cliffs begin there. */
export const RIVER: readonly (readonly [x: number, z: number, rim: number])[] = [
  [-440, -238, 24], [-330, -246, 24], [-220, -240, 23], [-110, -243, 23], [-45, -236, 24], [-4, -195, 26], [2, -130, 30], [4, -80, 36],
  [4, -20, 40], [4, 40, 42], [2, 88, 32], [2.8, 114, 19.6], [2.8, 156, 19.6], [4, 200, 44], [4, 240, 46], [0, 310, 34],
];
/** The middle of the river in short steps, for the picture of its water. */
export const stream = (): { x: number; z: number }[] => RIVER.slice(1).flatMap(([x, z], i) => {
  const [a, b] = RIVER[i];
  const n = Math.ceil(Math.hypot(x - a, z - b) / 3.5);
  return Array.from({ length: n }, (_, k) => ({ x: a + ((x - a) * k) / n, z: b + ((z - b) * k) / n }));
});
/** Half of the width of the deep water, and where the bank ends that comes up out of it. */
const WET = { deep: 9, bank: 14, bed: WATER_Y - 3.2, floor: WATER_Y + 2.6 };

let near: ((x: number, z: number) => [off: number, rim: number]) | null = null;
function river(): (x: number, z: number) => [off: number, rim: number] {
  // The third number of a point is the width here, because `curve` lets it change smoothly.
  const line = curve(RIVER.map(([x, z, rim]): P => [x, z, rim]));
  const nearest = nearestOf(line.map(([x, z]) => [x, z]));
  return (x, z) => { const [a, b, rim] = line[nearest(x, z)]; return [Math.hypot(a - x, b - z), rim]; };
}
/** How far a place is from the middle of the river, and how far the cliffs are there. */
export const toRiver = (x: number, z: number): [off: number, rim: number] => (near ??= river())(x, z);
/** Whether a place lies between the cliffs, or so many metres behind them. */
export const inGorge = (x: number, z: number, more = 0): boolean => { const [off, rim] = toRiver(x, z); return off < rim + more; };

/** Cuts the gorge into the land, which is `y` high there. */
export function carve(x: number, z: number, y: number): number {
  const [off, rim] = toRiver(x, z);
  if (off > rim) return y;
  const rough = fbm(x * 0.06, z * 0.06);
  const floor = lerp(WET.bed, WET.floor, smoothstep(WET.deep, WET.bank, off + rough * 2)) + smoothstep(WET.bank, rim - 4, off) * (1.4 + rough * 1.5);
  // The wall has one ledge halfway up.
  const up = (off - rim + 6) / 6;
  const wall = smoothstep(0, 0.45, up) * 0.5 + smoothstep(0.6, 1, up) * 0.5;
  return lerp(floor, Math.max(y, floor), wall);
}
