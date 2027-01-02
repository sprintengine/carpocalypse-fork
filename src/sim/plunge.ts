import RAPIER from '@dimforge/rapier3d-compat';
import { bare, cliffAt, FOOT, LAND, LIP, stonesOf, toLocal, toWorld, type Chasm, type Stone } from './chasm';
import { rockPoints } from './props';
import type { Race, Racer } from './race';
import type { Track } from './track';
import { add, len, mul, v3, type V3 } from './vec';

const made = new WeakMap<Track, { points: Float32Array; corners: Uint32Array; stones: readonly Stone[] }>();
/** The corners and the triangles of the cliff of a map, which are those of its picture, and its boulders. */
function landOf(track: Track): { points: Float32Array; corners: Uint32Array; stones: readonly Stone[] } {
  const old = made.get(track);
  if (old) return old;
  const { half, from, to, cell } = LAND;
  const [nx, nz] = [Math.round((2 * half) / cell), Math.round((to - from) / cell)];
  const points = new Float32Array((nx + 1) * (nz + 1) * 3);
  const corners: number[] = [];
  let p = 0;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const [x, z] = [i * cell - half, from + j * cell];
    // One row of corners lies exactly on the edge.
    const e = Math.abs(z) < cell / 2 ? 0 : z;
    points.set([x, cliffAt(x, e), e], p);
    p += 3;
    // Before the edge it only closes the gap to the land of the map.
    if (i === nx || j === nz || (e < 0 && Math.abs(x + cell / 2) > LIP) || (e > 3 && !bare(track, x + cell / 2, z + cell / 2))) continue;
    const a = j * (nx + 1) + i;
    corners.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
  }
  const all = { points, corners: new Uint32Array(corners), stones: stonesOf(track) };
  made.set(track, all);
  return all;
}

/** Puts the cliff into the world of a race. */
export function addChasm(world: RAPIER.World, track: Track, c: Chasm, groups: number): void {
  if (c.hole) return;
  const turn = { x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) };
  const rock = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(c.at.x, c.at.y, c.at.z).setRotation(turn));
  const { points, corners, stones } = landOf(track);
  world.createCollider(RAPIER.ColliderDesc.trimesh(points, corners, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.45).setRestitution(0.25).setCollisionGroups(groups), rock);
  for (const s of stones) {
    const hull = RAPIER.ColliderDesc.convexHull(rockPoints(s.variant).map((n) => Math.round(n * s.size * 256) / 256));
    if (hull) world.createCollider(hull.setTranslation(s.x, s.y, s.z).setRotation(s.turn).setFriction(0.4).setRestitution(0.35).setCollisionGroups(groups), rock);
  }
  // Nobody sees these walls, and hardly anybody gets to them. On the map itself there are none, because other roads may be there.
  for (const side of [-1, 1]) for (let z = 10; z < LAND.to; z += 20) {
    const [x, y] = toWorld(c, side * (LAND.half - 3), z);
    if (Math.abs(x) > c.map.x || Math.abs(y) > c.map.z) world.createCollider(RAPIER.ColliderDesc.cuboid(1, 400, 10).setTranslation(side * (LAND.half - 3), 0, z).setCollisionGroups(groups), rock);
  }
  world.createCollider(RAPIER.ColliderDesc.cuboid(LAND.half, 400, 1).setTranslation(0, 0, LAND.to - 3).setCollisionGroups(groups), rock);
}

/** Off the edge everybody falls so much harder, in m/s², and the air slows them down by this share a second, or the fast ones would sail over most of the rocks. */
const FALLS = { pull: 9, air: 0.32 };
/** A blow takes a wheel off from `wheel` m/s on, and the driver flies out at `driver`. Two blows in one crash only take one wheel. */
const BLOW = { wheel: 6, driver: 9, apart: 0.12, rolls: 3.5 };
/** Whoever gets stuck on a ledge within so many seconds of the first blow, slower than `below` m/s, slides on down by so many m/s². */
const SLIDES = { seconds: 12, below: 14, by: 20 };
/** A wreck counts as lying still below this speed, in m/s, for so many seconds, and after the last number it is over anyway. */
const STILL = { speed: 0.9, seconds: 0.6, most: 24 };
/** After this many blows it burns. */
const BURNS = 4;

/** What became of somebody since they drove off the edge. */
export interface Plunging {
  /** When that was. */
  at: number;
  blows: number;
  /** When the first and the last blow were. */
  first: number;
  last: number;
  still: number;
  /** The wreck lies still at the bottom. */
  done: boolean;
  burns: boolean;
  /** They flew into the hole that the map has there. */
  holed: boolean;
}

/**
 * The cliff at the end of a map that goes one way. It is a part of the land, and whoever comes over the line drives on and off the edge by
 * themselves. This only sees to it that they come down hard, and that nothing much is left of them at the bottom.
 */
export class Plunge {
  constructor(private readonly race: Race, private readonly chasm: Chasm) {}

  /** Runs for everybody after every physics step. */
  step(dt: number): void {
    for (const r of this.race.racers) {
      if (r.gone || !this.race.there(r) || r === this.race.phantom?.racer) continue;
      const { pos } = r.vehicle;
      const [a, b] = toLocal(this.chasm, pos.x, pos.z);
      if (!r.plunge && b > 1 && b < LAND.to && Math.abs(a) < LAND.half) r.plunge = { at: this.race.time, blows: 0, first: Infinity, last: -Infinity, still: 0, done: false, burns: false, holed: false };
      if (r.plunge && !r.plunge.done) this.fall(r, r.plunge, b, dt);
    }
  }

  private fall(r: Racer, p: Plunging, along: number, dt: number): void {
    const v = r.vehicle;
    const { body } = v;
    const { time } = this.race;
    const { sin, cos } = this.chasm;
    const way = v3(sin, 0, cos);
    const now = body.linvel();
    const pace = len(now);
    const { hole } = this.chasm;
    let more: V3 = v3(0, hole ? 0 : -FALLS.pull * dt, 0);
    if (hole) p.holed ||= v.pos.y < hole.mouth - 2 && Math.hypot(v.pos.x - hole.x, v.pos.z - hole.z) < hole.wide;
    else if (!v.grounded) more = add(more, mul(v3(now.x, 0, now.z), -FALLS.air * dt));
    if (!hole && time - p.first < SLIDES.seconds && pace < SLIDES.below && along < FOOT) more = add(more, mul(add(way, v3(0, 0.3, 0)), SLIDES.by * dt));
    if (!r.remote || p.blows) body.setLinvel(add(now, more), true);
    // Nobody is hurt by rolling over the edge, only by what comes after it.
    if (v.impact > BLOW.wheel && time - p.last > BLOW.apart && time > p.at + 0.15) this.blow(r, p, way);
    p.still = pace < STILL.speed ? p.still + dt : 0;
    p.done = p.still > STILL.seconds || time - p.at > STILL.most;
  }

  private blow(r: Racer, p: Plunging, way: V3): void {
    const v = r.vehicle;
    const { time } = this.race;
    p.blows++;
    if (p.first === Infinity) p.first = time;
    p.last = time;
    p.burns ||= p.blows >= BURNS;
    if (r.remote) return;
    // It tumbles head over heels, and a little to the side.
    const side = (((r.id * 7 + p.blows * 5) % 5) - 2) * 0.5;
    if (p.blows < 4) v.body.setAngvel(add(v.body.angvel(), v3(way.z * BLOW.rolls + way.x * side, side, -way.x * BLOW.rolls + way.z * side)), true);
    const { lost } = v;
    if (v.impact > BLOW.driver) this.race.throwRider(r);
    // The wheels come off one after the other, and not all at once as in a wreck on the road.
    const left = (v.kind === 'bike' ? [0b0011, 0b1100] : [1, 2, 4, 8]).filter((w) => (lost & w) !== w);
    v.lost = lost | (left.length ? left[(r.id + p.blows) % left.length] : 0);
  }
}
