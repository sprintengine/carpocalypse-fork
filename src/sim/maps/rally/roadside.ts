import { fbm, smoothstep } from '../../noise';
import type { Sample } from '../../track';
import type { Scatter } from '../map';

/** A point beside the road: `out` metres to the right of its edge, or to the left of the other one when it is negative. */
export function edge(p: Sample, out: number): [x: number, z: number] {
  const o = Math.sign(out) * p.half + out;
  return [p.x - p.tz * o, p.z + p.tx * o];
}

/** Calls `f` for a sample every so many metres of the whole stage. */
export function each({ track }: Scatter, metres: number, f: (p: Sample, i: number, all: Sample[]) => void, from = 0): void {
  const all = track.routes.flatMap((r) => r.samples);
  const every = Math.max(1, Math.round(metres / track.main.step));
  for (let i = Math.round(from / track.main.step); i < all.length; i += every) f(all[i], i, all);
}

/** A wood along both sides of the road: thick near it, where people drive past, and thinner further away. `kind` picks what grows. */
export function wood(kit: Scatter, { count, wide = 62, near = 5.5, steep = 0.8, far = 0, thin = 0.5 }: { count: number; wide?: number; near?: number; steep?: number; far?: number; /** How much of it is left out in clearings. */ thin?: number }, kind: (x: number, z: number, pick: number) => string | null, [low, high]: [number, number] = [0.9, 1.7]): void {
  const { track, r, roadDist, slope, add } = kit;
  const all = track.routes.flatMap((q) => q.samples);
  const { halfX, halfZ } = track.world;
  const plant = (x: number, z: number): void => {
    const [pick, size] = [r(), r()];
    if (Math.abs(x) > halfX - 8 || Math.abs(z) > halfZ - 8 || roadDist(x, z) < near || slope(x, z) > steep) return;
    if (smoothstep(-0.2, 0.25, fbm(x * 0.012 + 40, z * 0.012, 2)) < pick * thin * 2) return;
    const what = kind(x, z, r());
    if (what) add(what, x, z, low + size * (high - low), 0.1);
  };
  for (let i = 0; i < count; i++) {
    const p = all[Math.floor(r() * all.length)];
    const out = near + r() ** 1.6 * wide;
    plant(...edge(p, r() < 0.5 ? out : -out));
  }
  for (let i = 0; i < far; i++) plant((r() * 2 - 1) * halfX, (r() * 2 - 1) * halfZ);
}

/** People who watch, in a loose row beside the road from `from` to `to` metres along the stage. They look at the road. */
export function crowd(kit: Scatter, from: number, to: number, side: 1 | -1, out = 6.5, many = 0.8): void {
  const { r, put, roadDist } = kit;
  each(kit, 2, (p) => {
    const d = p.s;
    if (d < from || d > to || r() > many) return;
    for (let row = 0; row < 2; row++) {
      if (row && r() < 0.5) continue;
      const [x, z] = edge(p, side * (out + row * 1.3 + r() * 0.6));
      if (roadDist(x, z) > out - 1.5) put(`fan-${Math.floor(r() * 6)}`, x, z, Math.atan2(p.x - x, p.z - z) + (r() - 0.5) * 0.7, 0.92 + r() * 0.16);
    }
  });
}

/** Tall sticks at both edges of the road, which show where it goes. */
export function sticks(kit: Scatter, kind: string, metres: number, out = 0.9): void {
  each(kit, metres, (p) => {
    for (const side of [-1, 1]) {
      const [x, z] = edge(p, side * out);
      if (kit.roadDist(x, z) > out - 0.4) kit.put(kind, x, z, Math.atan2(p.tx, p.tz));
    }
  });
}
