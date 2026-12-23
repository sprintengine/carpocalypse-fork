import type RAPIER from '@dimforge/rapier3d-compat';
import { buildCliffs, underCliff } from './cliffs';
import { fbm, rng, smoothstep } from './noise';
import { Track, WATER_Y, WORLD } from './track';

export type PropKind = 'tree' | 'pine' | 'rock' | 'cactus' | 'bush' | 'fence';

export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  variant: number;
}

export const ROCK_VARIANTS = 6;

/** Points of a chunky boulder of about 1 m radius. The picture and the collider are both built from these. */
export function rockPoints(variant: number): Float32Array {
  const r = rng(900 + variant);
  const n = 26;
  const out = new Float32Array(n * 3);
  const sx = 0.85 + r() * 0.4;
  const sy = 0.6 + r() * 0.35;
  const sz = 0.85 + r() * 0.4;
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const a = i * 2.39996;
    const q = Math.sqrt(1 - y * y);
    const v = [Math.cos(a) * q, y, Math.sin(a) * q];
    // Pushing the sphere towards a cube gives flat, blocky faces.
    const p = Math.pow(v.reduce((s, c) => s + Math.abs(c) ** 4, 0), -0.25) * (0.88 + r() * 0.16);
    out[i * 3] = v[0] * p * sx;
    out[i * 3 + 1] = v[1] * p * sy;
    out[i * 3 + 2] = v[2] * p * sz;
  }
  return out;
}

const made = new WeakMap<Track, Prop[]>();

/** Places the scenery. It is seeded, so every machine gets the same trees in the same places. */
export function buildProps(track: Track): Prop[] {
  let list = made.get(track);
  // It takes a while, and a server runs many races on one track, so it is done once.
  if (!list) made.set(track, (list = work(track)));
  return list;
}

function work(track: Track): Prop[] {
  const r = rng(77);
  const out: Prop[] = [];
  const cliffs = buildCliffs(track);
  const roads = [track.main, ...track.branches].flatMap((b) => b.samples.map((p) => ({ p, gap: !p.solid })));
  const roadDist = (x: number, z: number): number => {
    let d = Infinity;
    for (const { p, gap } of roads) d = Math.min(d, Math.hypot(p.x - x, p.z - z) - p.half - (gap ? 6 : 0));
    return d;
  };
  const slope = (x: number, z: number): number =>
    Math.max(
      Math.abs(track.heightAt(x + 2, z) - track.heightAt(x - 2, z)),
      Math.abs(track.heightAt(x, z + 2) - track.heightAt(x, z - 2)),
    ) / 4;
  const add = (kind: PropKind, x: number, z: number, scale: number, sink = 0): void => {
    out.push({
      kind, x, z, y: track.heightAt(x, z) - sink, yaw: r() * Math.PI * 2, scale, variant: Math.floor(r() * ROCK_VARIANTS),
    });
  };
  for (let i = 0; i < 9000; i++) {
    const x = (r() * 2 - 1) * (WORLD.halfX - 12);
    const z = (r() * 2 - 1) * (WORLD.halfZ - 12);
    const y = track.heightAt(x, z);
    const edge = roadDist(x, z);
    const pick = r();
    const size = r();
    if (edge < 3.5 || slope(x, z) > 0.62 || cliffs.some((c) => underCliff(c, x, z, 1))) continue;
    if (y < WATER_Y + 0.4) {
      if (pick < 0.12 && edge > 6) add('rock', x, z, 0.8 + size * 1.3, 0.3);
      continue;
    }
    const green = track.maskAt(x, z, 2);
    const forest = smoothstep(-130, -215, x) * smoothstep(-235, -190, z);
    if (forest > 0.35 && edge > 3.5) {
      if (pick < 0.34) add(size > 0.42 ? 'tree' : 'pine', x, z, 0.85 + r() * 0.6);
      else if (pick < 0.55) add('bush', x, z, 0.7 + size * 0.8);
      else if (pick < 0.58) add('rock', x, z, 0.7 + size * 1.2, 0.2);
    } else if (green > 0.45) {
      if (pick < 0.09 && edge > 4) add('tree', x, z, 0.65 + r() * 0.45);
      else if (pick < 0.36) add('bush', x, z, 0.6 + size * 0.9);
      else if (pick < 0.45) add('rock', x, z, 0.7 + size * 1.8, 0.3);
    } else {
      if (pick < 0.045 && edge > 3) add('cactus', x, z, 0.8 + size * 0.7);
      else if (pick < 0.12) add('rock', x, z, 0.6 + size * size * 3.2, 0.3);
      else if (pick < 0.18 && fbm(x * 0.03, z * 0.03) > 0) add('bush', x, z, 0.5 + size * 0.6);
    }
  }
  // Groups of boulders along the river, in the shallows and on the banks.
  for (let i = 0; i < 1100; i++) {
    const p = track.river[Math.floor(r() * track.river.length)];
    const x = p.x + (r() - 0.5) * 56;
    const z = p.z + (r() - 0.5) * 56;
    const over = track.heightAt(x, z) - WATER_Y;
    if (over < -0.9 || over > 0.9) continue;
    for (let j = 0; j < 4; j++) {
      const [bx, bz] = [x + (r() - 0.5) * 6 * j, z + (r() - 0.5) * 6 * j];
      const size = j ? 0.5 + r() * 0.7 : 1.1 + r() * 1.1;
      if (Math.abs(bx) > WORLD.halfX - 12 || Math.abs(bz) > WORLD.halfZ - 12 || Math.abs(track.heightAt(bx, bz) - WATER_Y) > 1.4) continue;
      if (roadDist(bx, bz) < 4 + size || cliffs.some((c) => underCliff(c, bx, bz, 1))) continue;
      add('rock', bx, bz, size, size * 0.25);
    }
  }
  // Fence posts along the drop beside the cliff road. They break when something hits them.
  const m = track.main;
  for (const p of m.samples) {
    if (p.s < 470 || p.s > 735 || p.s % 4 !== 0) continue;
    for (const side of [-1, 1]) {
      const px = p.x - p.tz * side * (p.half + 0.4);
      const pz = p.z + p.tx * side * (p.half + 0.4);
      const beyond = track.heightAt(p.x - p.tz * side * (p.half + 9), p.z + p.tx * side * (p.half + 9));
      if (beyond > p.y - 4 || track.branches.some((b) => b.samples.some((q) => Math.hypot(q.x - px, q.z - pz) < q.half + 1))) continue;
      out.push({ kind: 'fence', x: px, z: pz, y: track.heightAt(px, pz), yaw: Math.atan2(p.tx, p.tz), scale: 1, variant: 0 });
    }
  }
  return out;
}

export interface Landmark { x: number; y: number; z: number; yaw: number }

/** The built things beside the track. The picture and the colliders both read their places from here. */
export function landmarks(track: Track): { arch: Landmark & { half: number }; signs: Landmark[]; poles: Landmark[] } {
  const p = track.sampleAt(track.main, track.startS);
  const arch = { x: p.x, y: track.heightAt(p.x, p.z), z: p.z, yaw: Math.atan2(p.tx, p.tz), half: p.half + 1.6 };
  const signs: Landmark[] = [];
  const poles: Landmark[] = [];
  for (const b of track.branches) {
    const lip = b.samples.findIndex((q) => !q.solid) - 1;
    for (const i of [lip, lip - 6]) {
      for (const side of [-1, 1]) {
        const q = b.samples[i];
        const x = q.x - q.tz * side * (q.half + 1.2);
        const z = q.z + q.tx * side * (q.half + 1.2);
        poles.push({ x, z, y: track.heightAt(x, z), yaw: 0 });
      }
    }
    // The arrow board stands where the two roads have moved far enough apart to leave room for it.
    for (const q of b.samples) {
      const m = track.sampleAt(track.main, q.s);
      if (Math.hypot(q.x - m.x, q.z - m.z) < q.half + m.half + 9) continue;
      const x = (q.x + m.x) / 2;
      const z = (q.z + m.z) / 2;
      signs.push({ x, z, y: track.heightAt(x, z), yaw: Math.atan2(q.tx, q.tz) });
      break;
    }
  }
  return { arch, signs, poles };
}

export function addLandmarkColliders(R: typeof RAPIER, world: RAPIER.World, track: Track, groups: number): void {
  const { arch, signs, poles } = landmarks(track);
  const turn = (a: number): { x: number; y: number; z: number; w: number } => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
  for (const side of [-1, 1]) {
    world.createCollider(R.ColliderDesc.cuboid(0.45, 3.6, 0.45)
      .setTranslation(arch.x + Math.cos(arch.yaw) * arch.half * side, arch.y + 3.2, arch.z - Math.sin(arch.yaw) * arch.half * side)
      .setRotation(turn(arch.yaw)).setCollisionGroups(groups));
  }
  for (const s of signs) {
    world.createCollider(R.ColliderDesc.cuboid(2.2, 1.7, 0.12).setTranslation(s.x, s.y + 1.5, s.z).setRotation(turn(s.yaw)).setCollisionGroups(groups));
  }
  for (const p of poles) {
    world.createCollider(R.ColliderDesc.cylinder(1.6, 0.07).setTranslation(p.x, p.y + 1.6, p.z).setCollisionGroups(groups));
  }
}

/** Everything that looks solid is solid. Bushes can be driven through, and fences break. */
export function addPropColliders(R: typeof RAPIER, world: RAPIER.World, props: Prop[], groups: number): void {
  const hulls = Array.from({ length: ROCK_VARIANTS }, (_, i) => rockPoints(i));
  for (const p of props) {
    let desc: RAPIER.ColliderDesc | null = null;
    let lift = 0;
    if (p.kind === 'rock') {
      desc = R.ColliderDesc.convexHull(hulls[p.variant].map((v) => v * p.scale));
    } else if (p.kind === 'tree' || p.kind === 'pine') {
      lift = 2.4 * p.scale;
      desc = R.ColliderDesc.cylinder(2.6 * p.scale, 0.36 * p.scale);
    } else if (p.kind === 'cactus') {
      lift = 1.3 * p.scale;
      desc = R.ColliderDesc.cylinder(1.3 * p.scale, 0.34 * p.scale);
    }
    if (!desc) continue;
    desc
      .setTranslation(p.x, p.y + lift, p.z)
      .setRotation({ x: 0, y: Math.sin(p.yaw / 2), z: 0, w: Math.cos(p.yaw / 2) })
      .setFriction(0.4)
      .setCollisionGroups(groups);
    world.createCollider(desc);
  }
}
