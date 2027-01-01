import type { Puddle } from './maps/map';
import { SURFACES } from './surfaces';
import { WATER_Y, type Route, type Sample, type Track } from './track';

/** Water on the inside of a bend. Two tyres in it are held back, and that pulls the nose round. */
export const PUDDLE: Puddle = { name: 'Puddle', grip: 0.7, drag: 8, water: true };
/** A shallow one, on roads that are full of them. */
export const SHALLOW: Puddle = { name: 'Puddle', grip: 0.8, drag: 4, water: true };
/** Grass beside the road is heavy, and holds a little less than the road. */
export const GRASS: Puddle = { name: 'Grass', grip: SURFACES.grass.grip, drag: 2 };
/** One point along a puddle: its middle, the way across the road there, and half of its width. It gets narrow at both ends. */
export interface Dip { x: number; z: number; lx: number; lz: number; half: number; /** 0 at both ends and 1 in the middle. */ full: number }
export interface Pool { route: string; /** From where to where along the lap it lies. */ from: number; to: number; side: 1 | -1; dips: Dip[]; /** A circle around it. */ x: number; z: number; r: number }

/** A puddle reaches from so far inside the edge of the road to so far outside it, in metres. */
const REACH = { in: 3.4, out: 0.8 };
/** How much the road has to turn within `over` samples each way, in radians, and how many samples long a puddle can be. */
const BEND = { turn: 0.3, over: 7, least: 6, most: 17 };
/** Water lies only where the road hardly climbs, and where the ground beside it is hardly higher or lower. */
const LEVEL = { along: 0.08, across: 0.6 };
/** Two puddles on a lap have so many metres between them, and nothing that stands in the road or throws people is so near to one. */
const APART = 70;
const CLEAR = 26;
/** Half of the width that a road needs, so that there is a dry way past. */
const ROOM = 5;
/** So many metres before a jump or a bridge nobody should lose their hold. */
const BEFORE = 50;
/** The water that holds a tyre is a little smaller than what is seen of it. */
const WET = 0.86;

/** The way to the left of the road at a sample. */
const left = (p: Sample): [x: number, z: number] => [p.tz, -p.tx];
const turnOf = (a: Sample, b: Sample): number => Math.atan2(a.tz * b.tx - a.tx * b.tz, a.tx * b.tx + a.tz * b.tz);

/** Puts puddles into the sharpest bends where water can lie, as many as `most`. It comes out the same on every computer. */
export function poolsOf(track: Track, most: number): Pool[] {
  const found: { pool: Pool; sharp: number }[] = [];
  const stops = track.routes.flatMap((r) => (r.posts ?? []).map((p) => p.s)).concat((track.map.net?.ways ?? []).flatMap((w) => [...(w.strips ?? []), ...(w.kickers ?? [])].map(({ d }) => alongWay(track, w.name, d))));
  for (const route of track.routes) {
    if (route.start) continue;
    const { samples } = route;
    const turn = samples.map((_, i) => (i < BEND.over || i >= samples.length - BEND.over ? 0 : turnOf(samples[i - BEND.over], samples[i + BEND.over])));
    for (let i = 0; i < samples.length; i++) {
      const side = turn[i] > 0 ? 1 : -1;
      let to = i;
      while (to < samples.length && turn[to] * side > BEND.turn && dry(track, samples, to, side)) to++;
      if (to === i) continue;
      const long = Math.min(to - i, BEND.most);
      const begin = i + Math.floor((to - i - long) / 2);
      const part = samples.slice(begin, begin + long);
      if (long >= BEND.least && !stops.some((s) => part.some((p) => Math.abs(track.apart(p.s, s)) < CLEAR))) {
        found.push({ pool: poolAlong(route, part, side), sharp: Math.max(...turn.slice(begin, begin + long).map(Math.abs)) * Math.sqrt(long) });
      }
      i = to;
    }
  }
  const out: Pool[] = [];
  for (const { pool } of found.sort((a, b) => b.sharp - a.sharp)) {
    if (out.length < most && out.every((q) => Math.abs(track.apart(q.from, pool.from)) > APART)) out.push(pool);
  }
  return out.sort((a, b) => a.from - b.from);
}

const alongWay = (track: Track, way: string, d: number): number => {
  const { samples, step } = track.routes.find((r) => r.name === way)!;
  return samples[Math.min(samples.length - 1, Math.round(d / step))].s;
};

/** Whether a puddle can lie here: on a level road on the ground, with nothing else running through it. */
function dry(track: Track, samples: Sample[], i: number, side: 1 | -1): boolean {
  const p = samples[i];
  const [a, b] = [samples[i - 2], samples[i + 2]];
  if (!a || !b || [a, p, b].some((q) => !q.solid || q.deck || q.tilt || q.half < ROOM) || Math.abs(b.y - a.y) / (b.d - a.d) > LEVEL.along) return false;
  if (samples.slice(i, i + Math.ceil(BEFORE / 2)).some((q) => !q.solid || q.deck)) return false;
  // It does not rain indoors.
  if (track.map.roofs?.some((q) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < (q.r + 4) ** 2)) return false;
  const [lx, lz] = left(p);
  return [p.half - REACH.in, p.half - 1, p.half + REACH.out].every((off) => {
    const y = track.heightAt(p.x + lx * off * side, p.z + lz * off * side);
    return y > WATER_Y + 0.3 && Math.abs(y - p.y) < LEVEL.across;
  });
}

function poolAlong(route: Route, part: Sample[], side: 1 | -1): Pool {
  const n = part.length - 1;
  const dips = part.map((p, i): Dip => {
    const [lx, lz] = left(p);
    const off = side * (p.half + (REACH.out - REACH.in) / 2);
    const full = Math.sin((Math.PI * (i + 0.3)) / (n + 0.6));
    return { x: p.x + lx * off, z: p.z + lz * off, lx, lz, half: (Math.sqrt(full) * (REACH.in + REACH.out)) / 2, full };
  });
  const mid = dips[n >> 1];
  return { route: route.name, from: part[0].s, to: part[n].s, side, dips, x: mid.x, z: mid.z, r: Math.max(...dips.map((d) => Math.hypot(d.x - mid.x, d.z - mid.z) + d.half)) };
}

/** The puddle that a tyre is in here, or null. */
export function poolAt(pools: readonly Pool[], x: number, z: number): Puddle | null {
  for (const pool of pools) {
    if ((x - pool.x) ** 2 + (z - pool.z) ** 2 > pool.r ** 2) continue;
    for (const d of pool.dips) {
      const [dx, dz] = [x - d.x, z - d.z];
      if (Math.abs(dx * d.lz - dz * d.lx) < 1.1 && Math.abs(dx * d.lx + dz * d.lz) < d.half * WET) return PUDDLE;
    }
  }
  return null;
}
