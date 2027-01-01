import { clamp, lerp, noise, smoothstep } from './noise';
import type { Track } from './track';
import type { V3 } from './vec';

/** Half as wide as the road that leads to the edge. */
export const ROAD = 8;
/** The shape of the cliff. The first drop is a wall. Then walls and ledges follow each other, and at the bottom lie the stones that fell off it. */
const FIRST = { long: 5, deep: 24 };
const STEP = { ledge: 10.5, falls: 4.5, wall: 4, deep: 8.5 };
const STEPS = { from: 5, to: 121 };
/** After that the land rises again, so that nobody rolls on for ever. */
const SCREE = { to: 190, slope: 0.3, rise: 0.55 };
/** From here on the sides rise, so that nobody tumbles out of the picture. */
export const GULLY = 26;
/** The land that the physics knows, and how far its corners are apart, in metres. */
export const LAND = { half: 60, from: -4.8, to: 297.6, cell: 2.4 };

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
  const beside = smoothstep(ROAD, ROAD + 8, wide);
  const down = smoothstep(4, 20, z);
  const at = z + (noise(x * 0.06 + 3, z * 0.012) * 7 + noise(x * 0.19, 7.3) * 2.2) * Math.max(beside * 0.8, down);
  let y = profile(at);
  const rough = Math.max(down, beside * 0.6);
  y += (noise(x * 0.14 + 11, z * 0.14) * 1.9 + noise(x * 0.31, z * 0.31 + 5) * 1.1) * rough;
  // The walls of the gully. They end where the land begins.
  const side = Math.max(0, wide - GULLY - noise(z * 0.035, x > 0 ? 2.5 : 8.5) * 7);
  // The same number on every computer, whatever it makes of the last digits.
  return Math.round((y + side * 2.6 + noise(x * 0.1, z * 0.1 + 40) * Math.min(6, side * 0.5)) * 64) / 64;
}

/** One place on the road from the finish line to the edge of the cliff, as the cliff sees it: its edge is at z = 0, and everybody falls along z. */
export interface Step { x: number; y: number; z: number; /** Which way it leads, and how steeply it climbs, in radians. */ yaw: number; pitch: number; d: number }

/** Where the cliff behind the finish line of a map is, and the road that leads off it. */
export interface Chasm {
  /** The middle of the edge. */
  at: V3;
  /** Which way people fly off it, as an angle from the Z axis towards the X axis, with its sine and cosine. */
  yaw: number;
  sin: number;
  cos: number;
  /** The road from the line to the edge, and how long it is. */
  way: Step[];
  long: number;
  /** Half as wide as the road at the line, where people come from. */
  half: number;
  /** Half of the size of the map. */
  map: { x: number; z: number };
}

export const toLocal = (c: Chasm, x: number, z: number): [x: number, z: number] => {
  const [dx, dz] = [x - c.at.x, z - c.at.z];
  return [dx * c.cos - dz * c.sin, dx * c.sin + dz * c.cos];
};
export const toWorld = (c: Chasm, x: number, z: number): [x: number, z: number] => [c.at.x + x * c.cos + z * c.sin, c.at.z - x * c.sin + z * c.cos];

/** How far the land around the cliff is lifted or lowered to the height of its edge, in metres, so that the cliff is as deep on every map. */
const SHELF = { full: 95, none: 200, under: 1.5, /** On the map itself only the land right beside the edge, or people would race on other land than before. */ map: { full: 34, none: 60, back: 20 } };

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
export const BOX = { half: 100, long: LAND.to + SHELF.none - 8 };

/** How far a place is from the middle of the road to the edge, and the nearest place on it. */
function onWay(c: Chasm, a: number, b: number): { far: number; y: number } {
  let [far, y] = [Infinity, 0];
  for (const s of c.way) {
    const d = Math.hypot(s.x - a, s.z - b);
    if (d < far) [far, y] = [d, s.y];
  }
  return { far, y };
}

/**
 * Lays the road to the edge into the land and cuts the cliff. No road that people race on changes. It says which corners of the land are
 * different now, and how they were before, because the trees and the rocks are placed as if nothing had happened.
 */
export function dig(track: Track, [lx, lz, degrees]: [number, number, number]): { chasm: Chasm; changed: Map<number, number> } {
  const { halfX, halfZ, nx, nz, cell } = track.world;
  const s = track.placeOf(track.distance(1));
  const road = track.net && !track.round ? track.routes.find((r) => r.s0 <= s && r.s1 >= s)! : track.main;
  const line = track.sampleAt(road, s);
  const yaw = (degrees * Math.PI) / 180;
  const c: Chasm = { at: { x: lx, y: 0, z: lz }, yaw, sin: Math.sin(yaw), cos: Math.cos(yaw), way: [], long: 0, half: line.half, map: { x: halfX, z: halfZ } };
  // A smooth bend from the line to the edge.
  const long = Math.hypot(lx - line.x, lz - line.z);
  const spots = Array.from({ length: 61 }, (_, i) => {
    const t = i / 60;
    const [a, b, e, f] = [2 * t ** 3 - 3 * t ** 2 + 1, t ** 3 - 2 * t ** 2 + t, 3 * t ** 2 - 2 * t ** 3, t ** 3 - t ** 2];
    const [x, z] = [a * line.x + b * long * line.tx + e * lx + f * long * c.sin, a * line.z + b * long * line.tz + e * lz + f * long * c.cos];
    // It crosses other roads on their level.
    return { x, z, y: track.maskAt(x, z, 0) > 0.6 ? track.heightAt(x, z) : null };
  });
  const pins = [...spots.flatMap((p, i) => (p.y === null ? [] : [[i, p.y]]))];
  c.at.y = Math.round((pins[pins.length - 1][1] + 1.2) * 64) / 64;
  pins.push([60, c.at.y]);
  let d = 0;
  spots.forEach((p, i) => {
    const b = pins.findIndex(([k]) => k >= i);
    const [from, to] = [pins[Math.max(0, b - 1)], pins[b]];
    const y = (to[0] === from[0] ? to[1] : lerp(from[1], to[1], smoothstep(from[0], to[0], i))) - c.at.y;
    const [a, z] = toLocal(c, p.x, p.z);
    const was = c.way[i - 1];
    if (was) {
      d += Math.hypot(a - was.x, z - was.z);
      Object.assign(was, { yaw: Math.atan2(a - was.x, z - was.z), pitch: Math.atan2(y - was.y, d - was.d) });
    }
    c.way.push({ x: a, y, z, yaw: 0, pitch: 0, d });
  });
  c.long = d;

  const kinds = track.grounds.length;
  const k0 = Math.round((line.x + halfX) / cell) * (nz + 1) + Math.round((line.z + halfZ) / cell);
  const roads = track.routes.flatMap((r) => r.samples.filter((p) => p.solid && Math.hypot(p.x - lx, p.z - lz) < 620));
  const changed = new Map<number, number>();
  for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) {
    const [x, z] = [ix * cell - halfX, iz * cell - halfZ];
    const [a, b] = toLocal(c, x, z);
    if (Math.abs(a) > SHELF.none || b < -160 || b > LAND.to + SHELF.none) continue;
    const k = ix * (nz + 1) + iz;
    const was = track.heights[k];
    let y = chasmAt(c, x, z, was);
    const on = b < 3 ? onWay(c, a, b) : { far: Infinity, y: 0 };
    const edge = on.far - ROAD;
    const beside = 1 - smoothstep(0.5, 9, edge);
    if (beside > 0) y = lerp(y, b > 0.5 ? y : c.at.y + on.y, beside);
    if (Math.abs(y - was) < 0.01 && edge > 2) continue;
    // Roads stay as they are, with the land right beside them.
    let free = 24;
    for (const p of roads) {
      const q = Math.hypot(p.x - x, p.z - z) - p.half;
      if (q < free) free = q;
    }
    // But the road to the edge has to come right up to them, without a ditch between the two.
    const keep = lerp(smoothstep(1.5, 8, free), smoothstep(0.2, 2, free), b > 0.5 ? 0 : beside);
    y = lerp(was, y, keep);
    const paved = (1 - smoothstep(-1.5, 1.8, edge)) * (b > 1 ? 0 : 1);
    if (paved > track.masks[k * 4]) {
      track.masks[k * 4] = paved;
      track.masks[k * 4 + 1] *= 1 - paved;
      track.across[k] = Math.min(30, on.far);
      if (keep > 0.5) for (let g = 0; g < kinds; g++) track.mix[k * kinds + g] = track.mix[k0 * kinds + g];
    }
    if (Math.abs(y - was) < 0.01) continue;
    changed.set(k, was);
    // The cliff itself is drawn finer, a little above this.
    track.heights[k] = b > 1 && y < was - 2 && y < c.at.y - 3 ? y - 1.5 * keep : y;
  }
  return { chasm: c, changed };
}

/** Whether something that stands here would be in the way of whoever flies off the cliff, or stand on land that is gone. */
export function cleared(track: Track, x: number, z: number, room = 2): boolean {
  const c = track.chasm;
  if (!c) return false;
  const [a, b] = toLocal(c, x, z);
  if (b > -8 && b < LAND.to && Math.abs(a) < GULLY + 20 + Math.max(0, b)) return true;
  return b < 3 && b > -160 && onWay(c, a, b).far < ROAD + room;
}

/** A place on the road to the edge, so many metres after the line. */
export function stepAt(c: Chasm, d: number): Step {
  const { way } = c;
  let i = 0;
  while (i < way.length - 2 && way[i + 1].d <= d) i++;
  const [p, q] = [way[i], way[i + 1]];
  const k = clamp((d - p.d) / (q.d - p.d || 1), 0, 1);
  const r = i + 1 < way.length - 1 ? q : p;
  return { x: lerp(p.x, q.x, k), y: lerp(p.y, q.y, k), z: lerp(p.z, q.z, k), yaw: lerp(p.yaw, r.yaw, k), pitch: lerp(p.pitch, r.pitch, k), d };
}
