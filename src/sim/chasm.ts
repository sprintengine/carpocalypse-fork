import { clamp, lerp, noise, rng, smoothstep } from './noise';
import type { MapData } from './maps/map';
import { ROCK_VARIANTS } from './props';
import type { Route, Sample, Track } from './track';
import type { Q4, V3 } from './vec';

/** The edge is straight for so many metres to both sides of the middle of the road. */
export const LIP = 16;
/** The shape of the cliff. The first drop is a wall. Then walls and ledges that lean outwards follow each other, and at the bottom lie the stones that fell off it. */
const FIRST = { long: 4, deep: 18 };
const STEP = { ledge: 9.5, falls: 5.5, wall: 5.5, deep: 11.5 };
const STEPS = { from: 4, to: 214 };
/** After that the land rises again, so that nobody rolls on for ever. */
const SCREE = { to: 300, slope: 0.3, rise: 0.55 };
/** From here on the sides rise. */
const GULLY = 42;
/** Where the steps end, in metres from the edge. */
export const FOOT = STEPS.to;
/** The land that the physics knows, and how far its corners are apart, in metres. */
export const LAND = { half: 84, from: -4.8, to: 367.2, cell: 2.4 };

/** How deep the land lies `z` metres after the edge, without anything rough about it. */
function profile(z: number): number {
  if (z <= 0) return 0;
  let y = -FIRST.deep * smoothstep(0, FIRST.long, z);
  const long = STEP.ledge + STEP.wall;
  const on = clamp(z, STEPS.from, STEPS.to) - STEPS.from;
  const n = Math.floor(on / long);
  const rest = on - n * long;
  y -= n * (STEP.falls + STEP.deep) + STEP.falls * Math.min(1, rest / STEP.ledge) + STEP.deep * smoothstep(0, STEP.wall, rest - STEP.ledge);
  return y - (clamp(z, STEPS.to, SCREE.to) - STEPS.to) * SCREE.slope + Math.max(0, z - SCREE.to - 20) * SCREE.rise;
}

/** The height of the cliff. The edge is at z = 0, and the road on top of it at y = 0. */
export function cliffAt(x: number, z: number): number {
  const wide = Math.abs(x);
  // The edge is straight where the road ends, and ragged beside it.
  const beside = smoothstep(LIP, LIP + 10, wide);
  const down = smoothstep(4, 20, z);
  const at = z + (noise(x * 0.05 + 3, z * 0.012) * 9 + noise(x * 0.19, 7.3) * 2.2) * Math.max(beside * 0.8, down);
  let y = profile(at);
  const rough = Math.max(down, beside * 0.6);
  y += (noise(x * 0.14 + 11, z * 0.14) * 2.2 + noise(x * 0.31, z * 0.31 + 5) * 1.1) * rough;
  // The sides of the gully. They end where the land begins.
  const side = Math.max(0, wide - GULLY - noise(z * 0.035, x > 0 ? 2.5 : 8.5) * 9);
  // The same number on every computer, whatever it makes of the last digits.
  return Math.round((y + side * 2.6 + noise(x * 0.1, z * 0.1 + 40) * Math.min(6, side * 0.5)) * 64) / 64;
}

export interface Stone extends V3 { size: number; variant: number; turn: Q4 }
let stones: readonly Stone[] | null = null;
/** The boulders on the ledges and at the bottom. */
function boulders(): readonly Stone[] {
  if (stones) return stones;
  const r = rng(77);
  return (stones = Array.from({ length: 190 }, () => {
    const z = 13 + r() ** 0.85 * 280;
    const x = (r() * 2 - 1) * (GULLY + 4);
    const size = Math.round((0.9 + r() ** 3 * 3.6) * 64) / 64;
    // Exact numbers again: a turn about the upright axis, out of a square root and not out of a sine.
    const w = Math.round(r() * 64) / 64;
    // It lies in a hollow and not in the air, also where the land is steep.
    const low = Math.min(...[[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([i, j]) => cliffAt(x + i * size * 0.6, z + j * size * 0.6)));
    return { x: Math.round(x * 64) / 64, z: Math.round(z * 64) / 64, y: low + size * 0.25, size, variant: Math.floor(r() * ROCK_VARIANTS), turn: { x: 0, y: Math.sqrt(1 - w * w), z: 0, w } };
  }));
}

/** Where the road ends at a cliff, behind the finish line of a map that goes one way. The cliff sees itself from its edge, which is at z = 0, and it falls along z. */
export interface Chasm {
  /** The middle of the edge. */
  at: V3;
  /** Which way it falls, as an angle from the Z axis towards the X axis, with its sine and cosine. */
  yaw: number;
  sin: number;
  cos: number;
  /** Half of the size of the map. */
  map: { x: number; z: number };
  /** The hole that people try to hit, on a map that has its own land there in place of the cliff. */
  hole?: MapData['hole'];
}

export const toLocal = (c: Chasm, x: number, z: number): [x: number, z: number] => {
  const [dx, dz] = [x - c.at.x, z - c.at.z];
  return [dx * c.cos - dz * c.sin, dx * c.sin + dz * c.cos];
};
export const toWorld = (c: Chasm, x: number, z: number): [x: number, z: number] => [c.at.x + x * c.cos + z * c.sin, c.at.z - x * c.sin + z * c.cos];

/** How high the floor of the cliff is at a place, or null anywhere else. */
export function floorOf(c: Chasm, x: number, z: number): number | null {
  if (c.hole) return null;
  const [a, b] = toLocal(c, x, z);
  if (b > LAND.from && b <= 0 && Math.abs(a) < LIP) return c.at.y;
  return b > 0 && b < LAND.to && Math.abs(a) < GULLY + 16 ? c.at.y + cliffAt(a, b) : null;
}

/** Whether the cliff is what people see and drive on at a place, as it sees itself. Beside it the land of the map may be lower, and other roads stay as they are. */
export function bare(track: Track, a: number, b: number): boolean {
  const c = track.chasm!;
  const [x, z] = toWorld(c, a, b);
  if (Math.abs(x) > c.map.x - 2 || Math.abs(z) > c.map.z - 2) return true;
  const y = c.at.y + cliffAt(a, b);
  return y < track.onceAt(x, z) + 0.4 && y > track.landAt(x, z) - 0.5;
}
/** The boulders of the cliff of a map. */
export const stonesOf = (track: Track): readonly Stone[] => (track.chasm!.hole ? [] : boulders()).filter((s) => bare(track, s.x, s.z));

/** How far the land around the cliff is lifted to the height of its edge, in metres, so that the cliff is as deep on every map. */
const SHELF = { full: 105, none: 200, under: 1.5, /** On the map itself only the land right beside the edge, or people would race on other land than before. */ map: { full: 44, none: 70, back: 20 } };

/** The height of the cliff and of the land around it. `land` is what would be there without it. */
export function chasmAt(c: Chasm, x: number, z: number, land: number): number {
  const [a, b] = toLocal(c, x, z);
  if (b < -60 || Math.abs(a) > SHELF.none || b > LAND.to + SHELF.none) return land;
  // Low land comes up to the edge, or a part of the cliff would hang in the air.
  const far = Math.max(Math.abs(a), b - LAND.to + SHELF.full);
  const wide = (1 - smoothstep(SHELF.full, SHELF.none, far)) * smoothstep(-60, 0, b);
  const { full, none, back } = SHELF.map;
  const close = (1 - smoothstep(full, none, Math.abs(a))) * smoothstep(-back, 0, b);
  const near = lerp(close, wide, smoothstep(0, 60, Math.hypot(Math.max(0, Math.abs(x) - c.map.x), Math.max(0, Math.abs(z) - c.map.z))));
  const shelf = c.at.y - SHELF.under + noise(x * 0.03, z * 0.03) * 1.2;
  const y = land < shelf ? lerp(land, shelf, near) : land;
  return b > 0 ? Math.min(y, c.at.y + cliffAt(a, b)) : y;
}

/** Inside this box the cliff is deeper than any sea or plain around the map, which then has a hole there: half of its width, and how long it is. */
export const BOX = { half: 108, long: LAND.to + SHELF.none - 8 };

/** The last road, and what is left of it: its samples up to the edge, and where it ends. */
export interface Cut { road: Route; samples: Sample[]; s1: number }

/** Where a map has its own land after the edge, only the ground that the road took with it goes away, so that the edge is a clean one. */
function trim(track: Track, c: Chasm): Map<number, number> {
  const { halfX, halfZ, nx, nz, cell } = track.world;
  const changed = new Map<number, number>();
  for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) {
    const [x, z] = [ix * cell - halfX, iz * cell - halfZ];
    const [a, b] = toLocal(c, x, z);
    if (b <= 1 || b > 24 || Math.abs(a) > 30) continue;
    const k = ix * (nz + 1) + iz;
    const [was, y] = [track.heights[k], track.map.land(x, z, Infinity)];
    if (was - y < 0.01) continue;
    changed.set(k, was);
    track.heights[k] = y;
  }
  return changed;
}

/**
 * Ends the road `past` metres behind the finish line, and cuts the cliff there. The road that people race on does not change. It says which
 * corners of the land are different now, and how they were before, because the trees and the rocks are placed as if nothing had happened.
 */
export function dig(track: Track, past: number): { chasm: Chasm; changed: Map<number, number>; cut: Cut } {
  const { halfX, halfZ, nx, nz, cell } = track.world;
  const last = track.routes.reduce((a, b) => (b.s1 > a.s1 ? b : a));
  const end = track.sampleAt(last, track.placeOf(track.distance(1)) + past);
  const yaw = Math.atan2(end.tx, end.tz);
  const c: Chasm = { at: { x: end.x, y: Math.round(end.y * 64) / 64, z: end.z }, yaw, sin: Math.sin(yaw), cos: Math.cos(yaw), map: { x: halfX, z: halfZ }, hole: track.map.hole };
  if (c.hole) return { chasm: c, changed: trim(track, c), cut: { road: last, samples: last.samples.slice(0, last.samples.indexOf(end) + 1), s1: end.s } };
  const roads = track.routes.filter((r) => r !== last).flatMap((r) => r.samples.filter((p) => p.solid && Math.hypot(p.x - end.x, p.z - end.z) < 700));
  const changed = new Map<number, number>();
  for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) {
    const [x, z] = [ix * cell - halfX, iz * cell - halfZ];
    const [a, b] = toLocal(c, x, z);
    if (Math.abs(a) > SHELF.none || b < -60 || b > LAND.to + SHELF.none) continue;
    const k = ix * (nz + 1) + iz;
    const was = track.heights[k];
    let y = chasmAt(c, x, z, was);
    // The last metres before the edge are level, so that it is a clean one.
    const level = smoothstep(-24, -9, b) * (1 - smoothstep(end.half + 1, end.half + 9, Math.abs(a)));
    if (b <= 1 && level > 0) y = lerp(y, c.at.y, level);
    if (Math.abs(y - was) < 0.01) continue;
    // Other roads stay as they are, with the land right beside them.
    let free = 24;
    for (const p of roads) {
      const q = Math.hypot(p.x - x, p.z - z) - p.half;
      if (q < free) free = q;
    }
    const keep = smoothstep(1.5, 8, free);
    y = lerp(was, y, keep);
    if (Math.abs(y - was) < 0.01) continue;
    changed.set(k, was);
    // The cliff itself is finer than the land of the map, and lies a little above this.
    track.heights[k] = b > 1 && y < was - 2 && y < c.at.y - 3 ? y - 1.5 * keep : y;
  }
  // The road ends here.
  const samples = last.samples.slice(0, last.samples.indexOf(end) + 1).map((p) => {
    const [, b] = toLocal(c, p.x, p.z);
    return b > -24 ? { ...p, y: lerp(p.y, c.at.y, smoothstep(-24, -9, b)) } : p;
  });
  return { chasm: c, changed, cut: { road: last, samples, s1: end.s } };
}

/** Whether something that stands here would be in the way of whoever flies off the cliff, or stand on land that is gone. */
export function cleared(track: Track, x: number, z: number): boolean {
  const c = track.chasm;
  if (!c) return false;
  const [a, b] = toLocal(c, x, z);
  if (c.hole) return b > -30 && b < 230 && Math.abs(a) < 30;
  return b > -6 && b < LAND.to && Math.abs(a) < GULLY + 24 + Math.max(0, b);
}
