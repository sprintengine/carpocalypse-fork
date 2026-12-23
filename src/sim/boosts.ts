import type { Route, Track } from './track';

/** A glowing strip on the road. Driving over it gives a short burst of speed. */
export interface Boost {
  route: Route;
  s: number;
  /** How far to the right of the middle of the road it lies. */
  lane: number;
  x: number;
  z: number;
  /** The direction to drive over it. */
  tx: number;
  tz: number;
  /** The top speed on it, compared with normal. It is lower where a jump lands just before a bend. */
  top: number;
}

export const BOOST = { half: 1.9, length: 13, seconds: 1, push: 13, bike: 0.35 };

const cache = new WeakMap<Track, Boost[]>();

/** Each strip covers only part of the road, so people have to aim for it. Most of them lead to a jump. */
export function buildBoosts(track: Track): Boost[] {
  const known = cache.get(track);
  if (known) return known;
  const out = track.map.strips.map((strip): Boost => {
    const { lane, top } = strip;
    const route = 'branch' in strip ? track.branches[strip.branch] : track.main;
    const i = 'branch' in strip
      ? route.samples.findIndex((p) => !p.solid) - 1 - Math.round(strip.beforeJump / route.step)
      : Math.round(strip.s / route.step);
    const p = route.samples[i];
    return { route, s: p.s, lane, x: p.x - p.tz * lane, z: p.z + p.tx * lane, tx: p.tx, tz: p.tz, top };
  });
  cache.set(track, out);
  return out;
}

/** True when a vehicle at this place, facing this way, is on the strip. */
export function onBoost(b: Boost, x: number, z: number, fx: number, fz: number): boolean {
  const dx = x - b.x;
  const dz = z - b.z;
  return Math.abs(dx * b.tx + dz * b.tz) < BOOST.length / 2 && Math.abs(dz * b.tx - dx * b.tz) < BOOST.half + 0.5 && fx * b.tx + fz * b.tz > 0.4;
}
