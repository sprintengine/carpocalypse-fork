import type RAPIER from '@dimforge/rapier3d-compat';
import { cleared } from './chasm';
import { noise, rng } from './noise';
import type { Track } from './track';

/** A stack of rounded sandstone layers that stands against a canyon wall. */
export interface Cliff {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Half of the width along the wall, half of the height, and half of the depth into the wall. */
  sx: number;
  sy: number;
  sz: number;
  variant: number;
}

export const CLIFF_VARIANTS = 6;
/** How many points go around a layer, both in the picture and in the collider, so that their corners agree. */
export const CLIFF_SIDES = 20;

export interface Layer { y0: number; y1: number; r: number; ox: number; oz: number; twist: number; seed: number }

/** The layers of one kind of stack, from the bottom to the top. A stack reaches from -1 to 1 on every axis. */
export function cliffLayers(variant: number): Layer[] {
  const r = rng(4100 + variant * 17);
  const n = 2 + (variant % 3);
  const cuts = [0];
  for (let i = 0; i < n; i++) cuts.push(cuts[i] + (i % 2 === variant % 2 ? 1.5 + r() : 0.35 + r() * 0.35));
  return Array.from({ length: n }, (_, i) => ({
    y0: (cuts[i] / cuts[n]) * 2 - 1,
    y1: (cuts[i + 1] / cuts[n]) * 2 - 1,
    r: 1.02 - (i / n) * 0.24 - r() * 0.1,
    ox: (r() - 0.5) * 0.13,
    oz: (r() - 0.5) * 0.1,
    twist: (r() - 0.5) * 0.3,
    seed: r() * 50,
  }));
}

/** A point on the side of a layer. `a` is the angle around it, and `t` runs from its bottom edge to its top edge. */
export function layerPoint(l: Layer, a: number, t: number): [number, number, number] {
  const c = Math.cos(a);
  const s = Math.sin(a);
  // This sits between a circle and a square, which gives broad faces with round corners.
  const square = Math.pow(c ** 4 + s ** 4, -0.25);
  // Broad lumps, and upright folds that lean a little on the way up.
  const lump = 1 + noise(c * 1.6 + l.seed, s * 1.6 + l.seed) * 0.13 + noise(c * 4.2 + l.seed + t * 0.5, s * 4.2) * 0.07;
  const edge = 1 - 0.1 * Math.abs(2 * t - 1) ** 4;
  const q = square * lump * edge * l.r * 0.92;
  return [Math.cos(a + l.twist) * q + l.ox, l.y0 + (l.y1 - l.y0) * t, Math.sin(a + l.twist) * q + l.oz];
}

const made = new WeakMap<Track, Cliff[]>();

/** Puts the stacks against every steep wall, well clear of the road. */
export function buildCliffs(track: Track): Cliff[] {
  let list = made.get(track);
  // It takes a while, and a server runs many races on one track, so it is done once.
  if (!list) made.set(track, (list = track.before(() => work(track)).filter((c) => [-1, 0, 1].every((i) => !cleared(track, c.x + Math.cos(c.yaw) * c.sx * i, c.z - Math.sin(c.yaw) * c.sx * i, c.sz + 2)))));
  return list;
}

function work(track: Track): Cliff[] {
  const { stacks } = track.map;
  if (!stacks) return [];
  const r = rng(2024);
  const out: Cliff[] = [];
  const roads = [track.main, ...track.branches].flatMap((b) => b.samples);
  const h = (x: number, z: number): number => track.heightAt(x, z);
  const fits = (c: Cliff): boolean => {
    if (Math.abs(c.x) > track.world.halfX - 3 || Math.abs(c.z) > track.world.halfZ - 3) return false;
    if (!stacks(c)) return false;
    if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < (o.sx + c.sx) * 0.72)) return false;
    return !roads.some((p) => underCliff(c, p.x, p.z, p.half + c.sx * 0.12 + (p.solid ? 3 : 12)));
  };
  for (let i = 0; i < 16000; i++) {
    let x = (r() * 2 - 1) * (track.world.halfX - 6);
    let z = (r() * 2 - 1) * (track.world.halfZ - 6);
    const [r1, r2, r3, r4] = [r(), r(), r(), r()];
    const gx = (h(x + 3, z) - h(x - 3, z)) / 6;
    const gz = (h(x, z + 3) - h(x, z - 3)) / 6;
    const slope = Math.hypot(gx, gz);
    if (slope < 0.95) continue;
    const ux = gx / slope;
    const uz = gz / slope;
    // Walk down to the foot of the wall, and up to its rim.
    let top = h(x, z);
    for (let d = 2, y = top; d < 26; d += 2) {
      const next = h(x + ux * d, z + uz * d);
      if (next < y + 0.8) break;
      top = y = next;
    }
    let foot = h(x, z);
    for (let d = 0; d < 24; d += 2) {
      const next = h(x - ux * 2, z - uz * 2);
      if (next > foot - 0.8) break;
      foot = next;
      x -= ux * 2;
      z -= uz * 2;
    }
    const rise = top - foot;
    if (rise < 5) continue;
    const high = rise * (0.7 + r3 * 0.42);
    const yaw = Math.atan2(-ux, -uz);
    // Beside the road there is only room for a small stack, so try smaller ones before giving up.
    for (const f of [1, 0.65, 0.45]) {
      const sx = Math.min(12, 2.6 + rise * (0.13 + r1 * 0.2)) * f;
      const sz = sx * (0.7 + r2 * 0.35);
      const back = sz - (1.2 + r4 * 1.8) * f;
      const c = { x: x + ux * back, z: z + uz * back, y: foot - 2 + (high + 2) / 2, yaw, sx, sy: (high + 2) / 2, sz, variant: Math.floor(r1 * 997) % CLIFF_VARIANTS };
      if (!fits(c)) continue;
      out.push(c);
      break;
    }
  }
  return out;
}

/** True where a stack covers the ground. */
export function underCliff(c: Cliff, x: number, z: number, margin = 0): boolean {
  const dx = x - c.x;
  const dz = z - c.z;
  if (Math.abs(dx) + Math.abs(dz) > (c.sx + c.sz + margin) * 1.6) return false;
  const [s, k] = [Math.sin(c.yaw), Math.cos(c.yaw)];
  return Math.abs(dx * k - dz * s) < c.sx + margin && Math.abs(dx * s + dz * k) < c.sz + margin;
}

/** Every layer is solid by itself, so the ledges between them are solid too. */
export function addCliffColliders(R: typeof RAPIER, world: RAPIER.World, cliffs: Cliff[], groups: number): void {
  const shapes = Array.from({ length: CLIFF_VARIANTS }, (_, v) => cliffLayers(v).map((l) => {
    const pts: number[] = [];
    for (const t of [0, 0.2, 0.8, 1]) for (let i = 0; i < CLIFF_SIDES; i++) pts.push(...layerPoint(l, (i / CLIFF_SIDES) * Math.PI * 2, t));
    return pts;
  }));
  for (const c of cliffs) {
    for (const pts of shapes[c.variant]) {
      const hull = R.ColliderDesc.convexHull(new Float32Array(pts.map((v, i) => v * (i % 3 === 0 ? c.sx : i % 3 === 1 ? c.sy : c.sz))));
      if (!hull) continue;
      world.createCollider(hull
        .setTranslation(c.x, c.y, c.z)
        .setRotation({ x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) })
        .setFriction(0.4)
        .setCollisionGroups(groups));
    }
  }
}
