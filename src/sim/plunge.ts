import RAPIER from '@dimforge/rapier3d-compat';
import { cliffAt, GULLY, LAND, ROAD, stepAt, type Chasm } from './chasm';
import { clamp, lerp, rng, smoothstep } from './noise';
import { rockPoints, ROCK_VARIANTS } from './props';
import { len, mul, rotate, sub, v3, type Q4, type V3 } from './vec';
import { G_WORLD, type Spec } from './vehicle';

/** How somebody came over the finish line of a race. Everything about their fall follows from this, so every screen works out the same one. */
export interface Leap {
  /** How fast they were, in m/s. */
  speed: number;
  /** How far to the side of the road, from -1 to 1. */
  lane: number;
  /** How far they pointed away from the road, in radians. */
  turn: number;
}

export interface Stone extends V3 { size: number; variant: number; turn: Q4 }
/** The boulders on the ledges and at the bottom. */
export const STONES: readonly Stone[] = (() => {
  const r = rng(77);
  return Array.from({ length: 90 }, () => {
    const z = 14 + r() ** 0.85 * 190;
    const x = (r() * 2 - 1) * (GULLY + 4);
    const size = Math.round((0.9 + r() ** 3 * 3.4) * 64) / 64;
    // Exact numbers again: a turn about the upright axis, out of a square root and not out of a sine.
    const w = Math.round(r() * 64) / 64;
    // It lies in a hollow and not in the air, also where the land is steep.
    const low = Math.min(...[[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([i, j]) => cliffAt(x + i * size * 0.6, z + j * size * 0.6)));
    return { x: Math.round(x * 64) / 64, z: Math.round(z * 64) / 64, y: low + size * 0.25, size, variant: Math.floor(r() * ROCK_VARIANTS), turn: { x: 0, y: Math.sqrt(1 - w * w), z: 0, w } };
  });
})();

let land: { points: Float32Array; corners: Uint32Array } | null = null;
/** The corners and the triangles of the land. The picture uses the same ones, so a car hits what people see. */
export function landOf(): { points: Float32Array; corners: Uint32Array } {
  if (land) return land;
  const { half, from, to, cell } = LAND;
  const [nx, nz] = [Math.round((2 * half) / cell), Math.round((to - from) / cell)];
  const points = new Float32Array((nx + 1) * (nz + 1) * 3);
  const corners = new Uint32Array(nx * nz * 6);
  let [p, c] = [0, 0];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const [x, z] = [i * cell - half, from + j * cell];
    // One row of corners lies exactly on the edge.
    const e = Math.abs(z) < cell / 2 ? 0 : z;
    points[p++] = x;
    points[p++] = cliffAt(x, e);
    points[p++] = e;
    if (i === nx || j === nz) continue;
    const a = j * (nx + 1) + i;
    for (const k of [a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2]) corners[c++] = k;
  }
  return (land = { points, corners });
}

const DT = 1 / 60;
const GRAVITY = 21;
/** A fast car flies further, but even the fastest still meets the rocks: this is how fast somebody leaves the edge, in m/s. */
const OVER = { least: 11, more: 42, half: 55 };
/** It counts as lying still below this speed, in m/s, for so many seconds, and after the last number it is over anyway. */
const STILL = { speed: 0.7, seconds: 0.5, most: 20 };
/** Nobody gets stuck on the first ledge: for so many seconds after the first blow, whoever is slower than this is pulled on down, by so many m/s². */
const PULL = { seconds: 5, below: 9, by: 15 };
/** A change of speed of this many m/s in one step is a hit. */
const HIT = 4;

export const overEdge = (speed: number): number => OVER.least + (OVER.more * Math.max(0, speed)) / (Math.max(0, speed) + OVER.half);

/** A blow on the way down. */
export interface Smash {
  /** In seconds since they came over the line. */
  t: number;
  /** How much speed it cost, in m/s. */
  force: number;
  at: V3;
  /** Where on the vehicle, which way out of the rock, and how fast it went against it, all as the vehicle sees them. */
  on: V3;
  way: V3;
  speed: V3;
}

/** What falls: the vehicle as a box, without its wheels. */
export type Body = Pick<Spec, 'half' | 'boxY' | 'wheelY' | 'wheelR'>;

/** The ground as a world of its own, where nothing else is. */
export function gorge(): RAPIER.World {
  const world = new RAPIER.World(v3(0, -GRAVITY, 0));
  world.timestep = DT;
  const { points, corners } = landOf();
  world.createCollider(RAPIER.ColliderDesc.trimesh(points, corners).setFriction(0.75).setRestitution(0.2).setCollisionGroups(G_WORLD));
  // Nobody sees these walls, and hardly anybody gets to them.
  for (const side of [-1, 1]) world.createCollider(RAPIER.ColliderDesc.cuboid(1, 300, 400).setTranslation(side * (LAND.half - 4), 0, 200).setCollisionGroups(G_WORLD));
  for (const s of STONES) {
    const hull = RAPIER.ColliderDesc.convexHull(rockPoints(s.variant).map((n) => Math.round(n * s.size * 256) / 256));
    if (hull) world.createCollider(hull.setTranslation(s.x, s.y, s.z).setRotation(s.turn).setFriction(0.5).setRestitution(0.3).setCollisionGroups(G_WORLD));
  }
  return world;
}

/** One vehicle that falls down the cliff. Nobody else is there, because everybody falls alone: then it does not matter who comes when. */
export class Fall {
  /** Where it is after every step since it left the edge: three numbers for the place and four for how it is turned. */
  readonly path: number[] = [];
  readonly smashes: Smash[] = [];
  /** How long it took to the edge, in seconds. */
  readonly edge: number;
  readonly over: number;
  /** How fast they come over the line, and how many metres later the edge is. */
  private readonly from: number;
  private readonly long: number;
  /** How far from the edge it has come to lie, in metres, or null while it still falls. */
  metres: number | null = null;
  private world: RAPIER.World | null;
  private readonly body: RAPIER.RigidBody;
  private still = 0;
  private readonly x0: number;
  private readonly dx: number;
  private readonly high: number;

  /** `seed` is that of the race, so that the same leap does not always end in the same way. */
  constructor(readonly leap: Leap, readonly shape: Body, seed: number, id: number, private readonly chasm: Chasm) {
    const r = rng(seed * 31 + id * 7919 + 5);
    this.over = Math.round(overEdge(leap.speed) * 64) / 64;
    // Everybody gets to the edge, also whoever only just rolls over the line.
    this.from = Math.max(9, leap.speed);
    this.long = chasm.long;
    this.edge = (2 * this.long) / (this.from + this.over);
    this.high = shape.wheelR - shape.wheelY;
    // Whoever slides over the line goes on to the side.
    this.dx = Math.round(clamp(leap.turn, -0.5, 0.5) * 0.3 * this.over * 64) / 64;
    this.x0 = Math.round(clamp(leap.lane, -1, 1) * (ROAD - 2) * 64) / 64;
    const world = (this.world = gorge());
    const turn = (): number => Math.round((r() * 2 - 1) * 64) / 64;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(this.x0, this.high, 0).setLinvel(this.dx, 1.5, this.over)
      .setAngvel(v3(0.55 + turn() * 0.45, turn() * 0.5, turn() * 0.9)).setLinearDamping(0.02).setAngularDamping(0.25).setCcdEnabled(true).setCanSleep(false));
    const { half } = shape;
    // Rounded corners roll on where sharp ones would dig in.
    const round = Math.min(half.x, half.y) * 0.45;
    world.createCollider(RAPIER.ColliderDesc.roundCuboid(half.x - round, half.y - round, half.z - round, round).setTranslation(0, shape.boxY, 0)
      .setDensity(160).setFriction(0.6).setRestitution(0.3).setCollisionGroups((0x0002 << 16) | 0x0001), this.body);
  }

  get done(): boolean {
    return !this.world;
  }

  /** How many seconds since they came over the line are known by now. */
  get known(): number {
    return this.edge + this.path.length / 7 * DT;
  }

  /** When it came to lie still, in seconds since they came over the line. */
  get ends(): number {
    return this.metres === null ? Infinity : this.known;
  }

  /** Works out one more step. */
  step(): void {
    const { world, body } = this;
    if (!world) return;
    const [was, q] = [body.linvel(), body.rotation()];
    const first = this.smashes[0]?.t;
    if (first !== undefined && this.known - first < PULL.seconds && len(was) < PULL.below) body.setLinvel(v3(was.x, was.y + PULL.by * 0.3 * DT, was.z + PULL.by * DT), true);
    world.step();
    const [p, v, turned] = [body.translation(), body.linvel(), body.rotation()];
    this.path.push(p.x, p.y, p.z, turned.x, turned.y, turned.z, turned.w);
    const change = v3(v.x - was.x, v.y - was.y + GRAVITY * DT, v.z - was.z);
    const force = len(change);
    if (force > HIT) {
      const back = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
      const way = rotate(back, mul(change, 1 / force));
      const { half, boxY } = this.shape;
      // The corner that points at the rock.
      const k = Math.max(Math.abs(way.x) / half.x, Math.abs(way.y) / half.y, Math.abs(way.z) / half.z) || 1;
      const on = v3(-way.x / k, boxY - way.y / k, -way.z / k);
      const at = rotate(turned, on);
      this.smashes.push({ t: this.known, force, at: v3(p.x + at.x, p.y + at.y, p.z + at.z), on, way, speed: rotate(back, was) });
    }
    this.still = len(v) < STILL.speed ? this.still + DT : 0;
    if (this.still > STILL.seconds || this.path.length / 7 * DT > STILL.most) {
      this.metres = Math.max(0, Math.round(p.z * 10) / 10);
      this.stop();
    }
  }

  /** Works out everything up to this many seconds after the line. */
  until(t: number): void {
    while (this.world && this.known < t) this.step();
  }

  /** Where it is, `t` seconds after it came over the line. What is not worked out yet looks like the last that is. */
  at(t: number, p: V3, q: Q4): void {
    if (t < this.edge || !this.path.length) {
      const s = clamp(t, 0, this.edge);
      const d = s * this.from + ((this.over - this.from) * s * s) / (2 * this.edge);
      const on = stepAt(this.chasm, d);
      const k = smoothstep(0, 1, d / this.long);
      // They come from where they were on the road, pointing wherever they pointed.
      const side = lerp(clamp(this.leap.lane, -1, 1) * this.chasm.half, this.x0, k);
      const yaw = on.yaw + clamp(this.leap.turn, -1, 1) * (1 - Math.min(1, d / 30)) ** 2;
      Object.assign(p, { x: on.x + Math.cos(on.yaw) * side, y: on.y + this.high, z: on.z - Math.sin(on.yaw) * side });
      const [a, b, e, f] = [Math.sin(yaw / 2), Math.cos(yaw / 2), Math.sin(-on.pitch / 2), Math.cos(on.pitch / 2)];
      Object.assign(q, { x: b * e, y: a * f, z: -a * e, w: b * f });
      return;
    }
    const { path } = this;
    const last = path.length / 7 - 1;
    const f = clamp((t - this.edge) / DT, 0, last);
    const i = Math.floor(f);
    const [a, b, k] = [i * 7, Math.min(last, i + 1) * 7, f - i];
    const mix = (n: number, sign = 1): number => path[a + n] + (path[b + n] * sign - path[a + n]) * k;
    Object.assign(p, { x: mix(0), y: mix(1), z: mix(2) });
    const sign = path[a + 3] * path[b + 3] + path[a + 4] * path[b + 4] + path[a + 5] * path[b + 5] + path[a + 6] * path[b + 6] < 0 ? -1 : 1;
    const [x, y, z, w] = [mix(3, sign), mix(4, sign), mix(5, sign), mix(6, sign)];
    const l = Math.hypot(x, y, z, w) || 1;
    Object.assign(q, { x: x / l, y: y / l, z: z / l, w: w / l });
  }

  /** How fast it is then, in m/s. */
  speedAt(t: number): V3 {
    const { path } = this;
    const i = Math.round((t - this.edge) / DT);
    if (i < 1 || path.length < 14) {
      const k = clamp(t / this.edge, 0, 1);
      const [v, { yaw }] = [lerp(this.from, this.over, k), stepAt(this.chasm, k * this.long)];
      return v3(Math.sin(yaw) * v, 0, Math.cos(yaw) * v);
    }
    const k = Math.min(i, path.length / 7 - 1) * 7;
    return mul(sub(v3(path[k], path[k + 1], path[k + 2]), v3(path[k - 7], path[k - 6], path[k - 5])), 1 / DT);
  }

  /** Gives the memory of the physics back. What is known stays. */
  stop(): void {
    this.world?.free();
    this.world = null;
  }
}
