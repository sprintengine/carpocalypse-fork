import { nearestOf } from '../nearest';
import { clamp, fbm, lerp, smoothstep } from '../noise';
import { farOf } from './along';
import { HALF, hill, middles } from './coastroute';
import { coastWays } from './coastways';

/** The land is first worked out on squares of this size, in metres. */
const CELL = 8;
/** A place further than this from every road counts as this far away. */
const FAR = 40;

type Shape = (x: number, z: number) => number;

/** How far a place is from the edge of the nearest road, up to 40 metres. The broken pier stands in the sea, so it does not count. */
function clearOf(): Shape {
  const points: [x: number, z: number][] = [];
  const wide: number[] = [];
  for (const w of coastWays()) {
    const far = farOf(w.points);
    w.points.forEach(([x, z], i) => {
      if (w.name === 'pier' && far[i] > w.deck![0] + 6 && far[i] < w.deck![1] - 6) return;
      points.push([x, z]);
      wide.push(w.half);
    });
  }
  const nearest = nearestOf(points, wide);
  // Most of the land lies far from every road, and is known without a search. These are the squares that do not.
  const near = new Set<number>();
  const [square, round] = [10, 5];
  const key = (x: number, z: number): number => Math.floor(x / square) * 1000 + Math.floor(z / square);
  for (const [x, z] of points.filter((_, i) => i % 2 === 0)) for (let i = -round; i <= round; i++) for (let j = -round; j <= round; j++) near.add(key(x + i * square, z + j * square));
  return (x, z) => {
    if (!near.has(key(x, z))) return FAR;
    const i = nearest(x, z);
    return Math.min(FAR, Math.hypot(points[i][0] - x, points[i][1] - z) - wide[i]);
  };
}

/** How far to the right of the coast road every place is, and how high the road is that lies nearest. */
function sides(): { off: Shape; high: Shape } {
  const line = middles().filter((_, i) => i % 4 === 0);
  const nearest = nearestOf(line.map((m) => [m.x, m.z]));
  const heights = line.map((m) => hill(m.d));
  const [nx, nz] = HALF.map((h) => Math.ceil((h * 2) / CELL) + 2);
  const [off, high] = [new Float32Array(nx * nz), new Float32Array(nx * nz)];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const [x, z] = [i * CELL - HALF[0], j * CELL - HALF[1]];
    const n = nearest(x, z);
    const m = line[n];
    off[i * nz + j] = Math.sign((x - m.x) * -m.tz + (z - m.z) * m.tx) * Math.hypot(m.x - x, m.z - z);
    high[i * nz + j] = heights[n];
  }
  // Inland, where the slopes of two coasts meet, the land passes slowly from one height to the other.
  for (let pass = 0; pass < 160; pass++) {
    for (let k = nz + 1; k < nx * nz - nz - 1; k++) if (Math.abs(off[k]) > 48) high[k] = (high[k - 1] + high[k + 1] + high[k - nz] + high[k + nz]) / 4;
  }
  const between = (a: Float32Array): Shape => (x, z) => {
    const [u, v] = [clamp((x + HALF[0]) / CELL, 0, nx - 1.01), clamp((z + HALF[1]) / CELL, 0, nz - 1.01)];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const k = i * nz + j;
    return lerp(lerp(a[k], a[k + 1], v - j), lerp(a[k + nz], a[k + nz + 1], v - j), u - i);
  };
  return { off: between(off), high: between(high) };
}

export interface Lie {
  /** How far a place is from the edge of the nearest road. */
  clear: Shape;
  /** How far to the right of the coast road it is. */
  off: Shape;
  high: Shape;
}
let known: Lie | null = null;
export const lie = (): Lie => (known ??= { clear: clearOf(), ...sides() });

/** Cliffs rise on the left of the road. On its right stands a low edge of rock, and behind that the land drops to the sea. */
export function coastLand(x: number, z: number): number {
  const { clear, off, high } = lie();
  const raw = off(x, z);
  const rough = fbm(x * 0.03, z * 0.03);
  // The open sea, which is half of the map.
  if (raw > 90) return -1 + rough;
  const [y, e] = [high(x, z), clear(x, z)];
  const o = raw + fbm(x * 0.016 + 40, z * 0.016) * 26 * smoothstep(30, 60, Math.abs(raw));
  /** 0 where the road runs along the water, and 1 where it is high above it. */
  const above = smoothstep(4, 9, y);
  const mound = y - 0.3 + smoothstep(1.5, 9, e) * (2.6 + rough * 1.4) * (o < 0 ? 1 : lerp(0.3, 1, above));
  const cliff = y - 0.3 + smoothstep(2, 14, e) * 5 + smoothstep(8, 40, e) * (20 + rough * 9);
  const inland = lerp(mound, cliff, smoothstep(-22, -40, o));
  const drop = lerp(smoothstep(4, 11, e) * smoothstep(15, 25, o), smoothstep(5, 17, e) * smoothstep(20, 36, o), above);
  return lerp(o < 0 ? inland : mound, -1 + rough, drop);
}
