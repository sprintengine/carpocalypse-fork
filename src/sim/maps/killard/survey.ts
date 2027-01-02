import { clamp, lerp, noise, smoothstep } from '../../noise';
import data from './land.json';
import things from './things.json';

/**
 * The real land around Killard Point and Ballyhornan in County Down, at two thirds of its size and with hills that are half as high
 * again. The heights come from the Copernicus DEM, the coast, the roads and the houses from OpenStreetMap by way of Overture Maps,
 * and how green each field is from a picture of Sentinel-2. North is towards -z.
 */
export const HALF = data.half as [number, number];
const { cell, cols } = data;
const bytes = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const high = new Int16Array(bytes(data.heights).buffer);
const what = bytes(data.what);

/** A flat field of concrete, in its own metres: `x` and `z` are its middle, and `half` is half of its size. */
export const PAD = { x: 254, z: -364, half: [72, 40] as [number, number], y: 0 };
/** How far a place is outside the concrete. */
export const offPad = (x: number, z: number): number => Math.hypot(Math.max(0, Math.abs(x - PAD.x) - PAD.half[0]), Math.max(0, Math.abs(z - PAD.z) - PAD.half[1]));

/** The hill behind the radar station, where the road ends in the air. It leaves towards +X from here. */
export const END = { x: 470, z: -320, y: 62 };
/** Burney's Hole: a round hole in the headland with the sea at its bottom. A wide bowl of rock lies around it. */
export const BURNEY = { x: 588, z: -320, wide: 18, mouth: 12, floor: -5, bowl: 50 };

/** The white house on the Killard road that the race flies over and round: the middle, and half of its length from west to east and of its width. */
export const HOME = { x: -215, z: -964, half: [6.6, 3.7] as [number, number], eaves: 3.3, ridge: 6.9 };
/** The wall along the road in front of it, from north to south. It has gaps for the gates, and where the race goes through. */
export const WALL = { x: -204.6, runs: [[-991, -982], [-976.5, -966]] as [number, number][], high: 1.15 };
/** The wood behind it, which is half an acre and dense. */
export const WOOD = { x: [-297, -226] as [number, number], z: [-1004, -912] as [number, number] };
/** The cabbage palms in its front garden: where, and how high. */
export const PALMS: [number, number, number][] = [[-206.4, -968.8, 5.4], [-205.9, -966.4, 4.3], [-207, -964.4, 5], [-207.2, -958.6, 6], [-208.4, -957.8, 4.8]];

/** How high the land is. It is the real one, but for the radar station, which got a level field, the hill at the end and the hole behind it. */
export function land(x: number, z: number): number {
  const off = offPad(x, z);
  let y = off > 46 ? real(x, z) : lerp(PAD.y, real(x, z), smoothstep(3, 46, off));
  // The hill ends in a wall of rock.
  const side = Math.abs(z - END.z) + noise(x * 0.06, z * 0.06 + 9) * 5;
  const on = (1 - smoothstep(13, 52, side)) * smoothstep(END.x - 130, END.x - 50, x) * (1 - smoothstep(END.x + 1, END.x + 13 + side * 0.25, x));
  if (on > 0) y = lerp(y, Math.max(y, END.y), on);
  const far = Math.hypot(x - BURNEY.x, z - BURNEY.z);
  if (far < BURNEY.bowl + 26) {
    const ragged = far + noise(x * 0.11 + 4, z * 0.11) * 2.4;
    y = lerp(BURNEY.mouth + Math.max(0, ragged - BURNEY.wide) * 0.1 + noise(x * 0.16, z * 0.16) * 0.9, y, smoothstep(BURNEY.bowl - 14, BURNEY.bowl + 26, far));
    y = lerp(BURNEY.floor, y, smoothstep(BURNEY.wide - 4, BURNEY.wide + 1, ragged));
  }
  return y;
}
function real(x: number, z: number): number {
  const u = clamp((x + HALF[0]) / cell, 0, cols - 1.001);
  const v = clamp((z + HALF[1]) / cell, 0, high.length / cols - 1.001);
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const at = (m: number, n: number): number => high[n * cols + m] / 100;
  return lerp(lerp(at(i, j), at(i + 1, j), u - i), lerp(at(i, j + 1), at(i + 1, j + 1), u - i), v - j);
}

/** How much sand, bare rock and rough ground with gorse there is at a place, and how dry its grass is, each from 0 to 1. */
export function cover(x: number, z: number): [sand: number, rock: number, rough: number, dry: number] {
  const u = clamp((x + HALF[0]) / cell, 0, cols - 1.001);
  const v = clamp((z + HALF[1]) / cell, 0, high.length / cols - 1.001);
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (const [m, n] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const w = (m ? u - i : 1 - u + i) * (n ? v - j : 1 - v + j);
    const k = what[(j + n) * cols + i + m];
    const kind = k & 7;
    if (kind === 1) out[0] += w;
    else if (kind === 2 || kind === 0) out[1] += w;
    else if (kind === 4) out[2] += w;
    out[3] += (w * (k >> 3)) / 31;
  }
  const bare = 1 - smoothstep(BURNEY.bowl - 20, BURNEY.bowl + 2, Math.hypot(x - BURNEY.x, z - BURNEY.z) + noise(x * 0.09, z * 0.09) * 9);
  if (bare > 0) { out[1] = Math.max(out[1], bare); out[2] *= 1 - bare; }
  return out;
}

/** The houses: the middle, the width, the length, and the turn of the long side. */
export const HOUSES = things.houses.map(([x, z, wide, long, yaw]) => ({ x, z, wide, long, yaw })).filter((h) => Math.hypot(h.x - HOME.x, h.z - HOME.z) > 13);
const line = (flat: number[]): [number, number][] => Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]);
/** The roads that are there, with tarmac or without. */
export const LANES = (things.roads as [number, number[]][]).map(([tar, flat]) => ({ tar: !!tar, line: line(flat) }));
/** What stands around the fields: a hedge, a wall of stones, or a bank with a bit of both. */
export const BOUNDS = (things.hedges as [number, number[]][]).map(([kind, flat]) => ({ kind: (['hedge', 'wall', 'bank'] as const)[kind], line: line(flat) }));

/** The lighthouse on Angus Rock in the mouth of Strangford Lough, where it really is. */
export const ANGUS = { x: 580, z: -1620 };

{
  let [sum, n] = [0, 0];
  for (let a = -1; a <= 1; a += 0.25) for (let b = -1; b <= 1; b += 0.25) { sum += real(PAD.x + a * PAD.half[0], PAD.z + b * PAD.half[1]); n++; }
  PAD.y = sum / n;
}
/**
 * What stands on the concrete: the block under the big dish, the operations block, the power house, the feet of the two height finders, the guard house,
 * and three pillboxes. All of it is solid. The places are in metres from the middle of the field, and the sizes are width, height and length.
 */
export const STATION = {
  dish: { x: 2, z: -14, yaw: 0, size: [15, 4.2, 11] }, ops: { x: 45, z: 27, yaw: 0, size: [30, 5, 12] }, power: { x: -42, z: 28, yaw: 0, size: [15, 5.4, 9] },
  north: { x: -46, z: -30, yaw: 0.2, size: [7, 3, 7] }, south: { x: -14, z: 34, yaw: -0.3, size: [7, 3, 7] }, guard: { x: 40, z: -34, yaw: 0, size: [6, 3.2, 5] },
  box1: { x: -66, z: 30, yaw: 0.3, size: [4.6, 3, 4.6] }, box2: { x: 66, z: 14, yaw: 0.8, size: [4.6, 3, 4.6] }, box3: { x: 20, z: -35, yaw: 0.1, size: [4.6, 3, 4.6] },
} satisfies Record<string, { x: number; z: number; yaw: number; size: [number, number, number] }>;
