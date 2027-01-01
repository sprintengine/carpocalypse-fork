import { clamp, rng, smoothstep } from './noise';

/** How many points the repeating picture of noise has each way. */
export const TILE = 256;
export type Lattice = (x: number, y: number) => number;
/** Smooth random values between the corners of a grid that repeats. */
export const lattice = (r: () => number, cells: number): Lattice => {
  const v = Float32Array.from({ length: cells * cells }, () => r());
  return (x, y) => {
    const [fx, fy] = [(x / TILE) * cells, (y / TILE) * cells];
    const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
    let [u, w] = [fx - ix, fy - iy];
    u = u * u * (3 - 2 * u);
    w = w * w * (3 - 2 * w);
    const at = (a: number, b: number): number => v[(a % cells) + (b % cells) * cells];
    return (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - w) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * w;
  };
};
/** What the picture starts from: the three sizes of its soft noise. Whoever draws it goes on with the same `r`. */
export function softly(r = rng(11)): { soft: Lattice; r: () => number } {
  const [a, b, c] = [lattice(r, 32), lattice(r, 64), lattice(r, 128)];
  return { soft: (x, y) => a(x, y) * 0.55 + b(x, y) * 0.3 + c(x, y) * 0.15, r };
}

let soft: Lattice | null = null;
/** The same noise as `fb` in the code for the graphics card. */
function fb(x: number, z: number): number {
  soft ??= softly().soft;
  const at = (v: number): number => ((((v / 32) * TILE - 0.5) % TILE) + TILE) % TILE;
  return soft(at(x), at(z));
}
/** From which value on there is water. The ground is drawn with the same one. */
const WATER = 0.615;
/** Whether the ground as `src/render/land.ts` draws it has water here, `across` metres from the middle of the road, where `wet` says how much water there is. */
export function pooled(x: number, z: number, across: number, wet: number): boolean {
  const low = fb(x * 0.16 + 4, z * 0.16 + 4);
  if (low + wet * 1.35 < WATER) return false;
  const wob = (fb(x * 0.07, z * 0.07) - 0.5) * 2.6;
  let ruts = 0;
  for (let i = 0; i < 4; i++) ruts = Math.max(ruts, 1 - smoothstep(0.22, 0.72, Math.abs(Math.abs(across + wob * 0.5) - 0.9 - i * 2.15)));
  return low + wet * (0.35 + clamp(ruts, 0, 1)) > WATER;
}
