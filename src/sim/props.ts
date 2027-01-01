import type RAPIER from '@dimforge/rapier3d-compat';
import { cleared } from './chasm';
import { buildCliffs, underCliff } from './cliffs';
import type { Way } from './maps/map';
import { nearestOf } from './nearest';
import { rng } from './noise';
import type { Track } from './track';

/** The kinds that every map can use. A map can add its own in `shapes`. */
export type PropKind = 'tree' | 'pine' | 'rock' | 'cactus' | 'bush' | 'fence' | (string & {});

/** How a kind of scenery behaves when something hits it. Sizes are in metres, for a scale of 1. */
export type PropShape =
  /** The boulder that `rockPoints` makes. */
  | { solid: 'boulder' }
  /** An upright cylinder that stands on the ground, such as a trunk. */
  | { solid: 'trunk'; radius: number; half: number; lift: number }
  /** Some shapes without dents, each given by its corners. */
  | { solid: 'hulls'; parts: (variant: number) => Float32Array[] }
  /** It flies to pieces. */
  | { solid: 'breaks' }
  /** Vehicles drive through it. */
  | { solid: 'no' };

const SHAPES: Record<string, PropShape> = {
  rock: { solid: 'boulder' },
  tree: { solid: 'trunk', radius: 0.36, half: 2.6, lift: 2.4 },
  pine: { solid: 'trunk', radius: 0.36, half: 2.6, lift: 2.4 },
  cactus: { solid: 'trunk', radius: 0.34, half: 1.3, lift: 1.3 },
  bush: { solid: 'no' },
  fence: { solid: 'breaks' },
};
/** The kinds of tree that a hard blow brings down. The giants of the jungle are not among them. */
export type Wood = 'oak' | 'ash' | 'sapling' | 'pine';
export const woodOf = (p: Prop): Wood | null =>
  p.kind === 'pine' || p.kind === 'snowpine' ? 'pine' : p.kind === 'tree' ? (['oak', 'ash', 'oak', 'ash', 'sapling', 'oak'] as const)[p.variant % 6] : null;
/** How much of a blow each of them stands at a size of 1, as mass times lost speed. It takes this much from whoever brings it down. */
const TOUGH: Record<Wood, number> = { oak: 13_000, ash: 7500, sapling: 2800, pine: 8500 };
export const toughOf = (wood: Wood, scale: number): number => TOUGH[wood] * scale ** 1.5;
export const shapeOf = (track: Track, kind: PropKind): PropShape => track.map.shapes?.[kind] ?? SHAPES[kind] ?? { solid: 'no' };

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
  if (!list) made.set(track, (list = track.before(() => work(track).map((p) => ({ p, was: track.heightAt(p.x, p.z) }))).flatMap(({ p, was }) => (cleared(track, p.x, p.z, 3) ? [] : [{ ...p, y: p.y + track.heightAt(p.x, p.z) - was }]))));
  return list;
}

function work(track: Track): Prop[] {
  const r = rng(77);
  const out: Prop[] = [];
  const cliffs = buildCliffs(track);
  const roads = [track.main, ...track.branches].flatMap((b) => b.samples);
  /** Nothing grows under a jump either, or right beside it. */
  const wide = roads.map((p) => p.half + (p.solid ? 0 : 6));
  const near = nearestOf(roads.map((p) => [p.x, p.z]), wide);
  const roadDist = (x: number, z: number): number => {
    if (track.net) return track.edgeAt(x, z);
    const i = near(x, z);
    return Math.hypot(roads[i].x - x, roads[i].z - z) - wide[i];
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
  track.map.scatter({
    track, r, roadDist, slope, add,
    covered: (x, z) => cliffs.some((c) => underCliff(c, x, z, 1)),
    put: (kind, x, z, yaw, scale = 1) => out.push({ kind, x, z, y: track.heightAt(x, z), yaw, scale, variant: 0 }),
  });
  return out;
}

export interface Landmark { x: number; y: number; z: number; yaw: number }
/** An arch over a road, in the colour of its posts. It shows where the road goes from a split. */
export interface Gate extends Landmark { half: number; mark: Way['mark']; colour?: string }

/** The built things beside the track. The picture and the colliders both read their places from here. */
export function landmarks(track: Track): { arches: (Landmark & { half: number })[]; signs: Landmark[]; poles: Landmark[]; gates: Gate[] } {
  // One stands over each road on which people start.
  const arches = track.starts.map((road) => {
    const p = track.sampleAt(road, track.startS);
    return { x: p.x, y: track.heightAt(p.x, p.z), z: p.z, yaw: Math.atan2(p.tx, p.tz), half: p.half + 1.6 };
  });
  const signs: Landmark[] = [];
  const poles: Landmark[] = [];
  if (track.net) return { arches, signs, poles, gates: gates(track) };
  for (const b of track.branches.filter((q) => !q.start)) {
    const lip = b.samples.findIndex((q) => !q.solid) - 1;
    // A branch without a jump needs no flags.
    for (const i of lip < 0 ? [] : [lip, lip - 6]) {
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
  return { arches, signs, poles, gates: [] };
}

function gates(track: Track): Gate[] {
  const out: Gate[] = [];
  track.routes.forEach((r, i) => {
    const { mark, from, colour } = track.net!.ways[i];
    const last = r.name === 'finish' && !track.round;
    // Only a road that somebody can choose needs one, and the finish.
    if (!last && (mark === 'none' || track.net!.ways.filter((w) => w.from === from).length < 2)) return;
    // It stands at the first place where neither of its feet is on another road.
    const p = last ? r.samples[0] : r.samples.find((q) => q.d > 14 && q.d < 130 && q.solid && !q.deck
      && [-1, 1].every((side) => track.edgeAt(q.x - q.tz * side * (q.half + 1.6), q.z + q.tx * side * (q.half + 1.6)) > 1.1));
    if (p) out.push({ x: p.x, y: p.y, z: p.z, yaw: Math.atan2(p.tx, p.tz), half: p.half + 1.6, mark, colour });
  });
  return out;
}

/** The flags beside a jump are left out, because a thin cane should not stop a truck. */
export function addLandmarkColliders(R: typeof RAPIER, world: RAPIER.World, track: Track, groups: number): void {
  const { arches, signs, gates: over } = landmarks(track);
  const turn = (a: number): { x: number; y: number; z: number; w: number } => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
  // Nothing starts or ends on the roads of an arena.
  for (const arch of track.map.arena ? [] : [...arches, ...over]) for (const side of [-1, 1]) {
    world.createCollider(R.ColliderDesc.cuboid(0.45, 3.6, 0.45)
      .setTranslation(arch.x + Math.cos(arch.yaw) * arch.half * side, arch.y + 3.2, arch.z - Math.sin(arch.yaw) * arch.half * side)
      .setRotation(turn(arch.yaw)).setCollisionGroups(groups));
  }
  for (const s of signs) {
    world.createCollider(R.ColliderDesc.cuboid(2.2, 1.7, 0.12).setTranslation(s.x, s.y + 1.5, s.z).setRotation(turn(s.yaw)).setCollisionGroups(groups));
  }
}

/** Everything that looks solid is solid. Bushes can be driven through, and fences break. It answers which tree each trunk that can come down belongs to. */
export function addPropColliders(R: typeof RAPIER, world: RAPIER.World, track: Track, props: Prop[], groups: number): Map<number, RAPIER.Collider> {
  const trunks = new Map<number, RAPIER.Collider>();
  const hulls = Array.from({ length: ROCK_VARIANTS }, (_, i) => rockPoints(i));
  for (const corners of track.map.solids ?? []) {
    const desc = R.ColliderDesc.convexHull(corners);
    if (desc) world.createCollider(desc.setFriction(0.3).setCollisionGroups(groups));
  }
  for (const [i, p] of props.entries()) {
    let desc: RAPIER.ColliderDesc | null = null;
    let lift = 0;
    const shape = shapeOf(track, p.kind);
    if (shape.solid === 'hulls') {
      for (const part of shape.parts(p.variant)) {
        const one = R.ColliderDesc.convexHull(part.map((v) => v * p.scale));
        if (one) world.createCollider(one.setTranslation(p.x, p.y, p.z).setRotation({ x: 0, y: Math.sin(p.yaw / 2), z: 0, w: Math.cos(p.yaw / 2) }).setFriction(0.3).setCollisionGroups(groups));
      }
      continue;
    }
    if (shape.solid === 'boulder') {
      desc = R.ColliderDesc.convexHull(hulls[p.variant].map((v) => v * p.scale));
    } else if (shape.solid === 'trunk') {
      lift = shape.lift * p.scale;
      desc = R.ColliderDesc.cylinder(shape.half * p.scale, shape.radius * p.scale);
    }
    if (!desc) continue;
    desc
      .setTranslation(p.x, p.y + lift, p.z)
      .setRotation({ x: 0, y: Math.sin(p.yaw / 2), z: 0, w: Math.cos(p.yaw / 2) })
      .setFriction(0.4)
      .setCollisionGroups(groups);
    const made = world.createCollider(desc);
    if (woodOf(p)) trunks.set(i, made);
  }
  return trunks;
}
