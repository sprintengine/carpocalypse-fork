import type RAPIER from '@dimforge/rapier3d-compat';
import { smoothstep } from './noise';
import type { Race, Racer } from './race';
import type { Ragdoll } from './ragdoll';
import { v3 } from './vec';
import { G_WORLD } from './vehicle';

/** A place where a container can stand, with its long side along X, or along Z when it is `turned`. */
export interface Slot { x: number; z: number; turned: boolean }
/** One container that a crane moves about. It stands in `slots[k]` at step `k`, and after the last step the first one follows. */
export interface Load { crane: number; slots: Slot[] }
/** The cranes of an arena. All of them follow the clock of the race, so nobody has to send where anything is. */
export interface Cranes {
  loads: Load[];
  /** How many steps there are until everything is back where it began. */
  steps: number;
  /** How high the ground is on which the containers stand. */
  ground: number;
}

/** Half the size of a container, in metres, along its long side, upwards, and across. */
export const BOX = { long: 6.1, high: 1.45, wide: 1.45 } as const;
/** In every step, which takes `every` seconds, some containers move. Lights and a horn say so for `warn` seconds, and then it takes `moves` seconds, at the end of the step. */
export const SHIFT = { every: 22, warn: 4, moves: 7 };
/** How a container moves: up for so many seconds, across, and down for the rest. `up` is how high it goes. */
const LIFT = { rises: 1.9, across: 2.7, up: 12.4 };
/** Whoever is under a container when it comes down is thrown out to its side, this fast in m/s, by at most `step` metres at once. */
const FLING = { out: 9, up: 6, step: 1.2 };
/** About how far the limbs of a driver reach from the middle of each part. */
const LIMB = 0.35;

const same = (a: Slot, b: Slot): boolean => a.x === b.x && a.z === b.z;
/** The step that it is, and how many seconds of it have gone. Before the start everything stands still. */
export function shiftAt(c: Cranes, time: number): { k: number; t: number } {
  const all = Math.max(0, time);
  const n = Math.floor(all / SHIFT.every);
  return { k: n % c.steps, t: all - n * SHIFT.every };
}
const next = (c: Cranes, k: number): number => (k + 1) % c.steps;
export const shifts = (c: Cranes, l: Load, k: number): boolean => !same(l.slots[k], l.slots[next(c, k)]);

/** Where a container is. `y` is its middle. `warns` is from 0 to 1 while the lights flash, and `goes` how much of the way it has behind it, or null while it stands. */
export interface Carried extends Slot { y: number; yaw: number; from: Slot; to: Slot; warns: number; goes: number | null }
export function carried(c: Cranes, l: Load, time: number): Carried {
  const { k, t } = shiftAt(c, time);
  const [from, to] = [l.slots[k], l.slots[next(c, k)]];
  const foot = c.ground + BOX.high;
  const yaw = (s: Slot): number => (s.turned ? Math.PI / 2 : 0);
  const due = shifts(c, l, k);
  const u = t - (SHIFT.every - SHIFT.moves);
  const warns = due ? Math.min(1, Math.max(0, (u + SHIFT.warn) / SHIFT.warn)) : 0;
  if (!due || u <= 0) return { ...from, y: foot, yaw: yaw(from), from, to, warns, goes: null };
  const across = smoothstep(0, 1, (u - LIFT.rises) / LIFT.across);
  const down = Math.max(0, (u - LIFT.rises - LIFT.across) / (SHIFT.moves - LIFT.rises - LIFT.across));
  const up = smoothstep(0, 1, u / LIFT.rises) * (1 - down ** 1.5);
  return {
    x: from.x + (to.x - from.x) * across, z: from.z + (to.z - from.z) * across, turned: across < 0.5 ? from.turned : to.turned,
    y: foot + LIFT.up * up, yaw: yaw(from) + (yaw(to) - yaw(from)) * across, from, to, warns, goes: u / SHIFT.moves,
  };
}

/** Where the hook of a crane is: over the container that it carries, or on its way to the next one. `y` is the top of what it holds. */
export function hookAt(c: Cranes, crane: number, time: number): { x: number; y: number; z: number; yaw: number } {
  const { k, t } = shiftAt(c, time);
  const own = c.loads.filter((l) => l.crane === crane);
  const rest = c.ground + BOX.high * 2 + LIFT.up;
  const due = own.find((l) => shifts(c, l, k));
  const before = own.find((l) => shifts(c, l, (k + c.steps - 1) % c.steps));
  if (due) {
    const at = carried(c, due, time);
    if (at.goes !== null) return { x: at.x, y: at.y + BOX.high, z: at.z, yaw: at.yaw };
  }
  const [a, b] = [(before ?? due ?? own[0]).slots[k], (due ?? before ?? own[0]).slots[k]];
  const early = SHIFT.every - SHIFT.moves - SHIFT.warn;
  const over = smoothstep(2, early, t);
  // It lets go and rises, and comes down on the next one while the lights flash.
  const low = before && t < 2 ? 1 - smoothstep(0, 2, t) : due ? smoothstep(early, SHIFT.every - SHIFT.moves, t) : 0;
  const yaw = (s: Slot): number => (s.turned ? Math.PI / 2 : 0);
  return { x: a.x + (b.x - a.x) * over, z: a.z + (b.z - a.z) * over, y: rest - LIFT.up * low, yaw: yaw(a) + (yaw(b) - yaw(a)) * over };
}

/** The ways of an arena with cranes change, and this is the number of the ways that count now: two for each step. In the second, whatever is about to close is closed, and whatever is about to open still is, too. */
export function waysAt(c: Cranes, time: number): number {
  const { k, t } = shiftAt(c, time);
  return k * 2 + (t > SHIFT.every - SHIFT.moves - SHIFT.warn ? 1 : 0);
}
/** All places that are closed for one of those numbers. */
export function shut(c: Cranes, ways: number): Slot[] {
  const k = ways >> 1;
  return c.loads.flatMap((l) => (ways % 2 && shifts(c, l, k) ? [l.slots[k], l.slots[next(c, k)]] : [l.slots[k]]));
}
/** Every place that is closed at some time. */
export const slotsOf = (c: Cranes): Slot[] => c.loads.flatMap((l) => l.slots.filter((s, i) => l.slots.findIndex((o) => same(o, s)) === i));

/** The moving containers of one match, as solid things. */
export class Dock {
  private readonly boxes: RAPIER.RigidBody[];
  /** Where all of them are now. */
  now: Carried[];

  constructor(R: typeof RAPIER, private readonly race: Race, readonly cranes: Cranes) {
    this.now = cranes.loads.map((l) => carried(cranes, l, race.time));
    this.boxes = this.now.map((p) => {
      const body = race.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z).setRotation({ x: 0, y: Math.sin(p.yaw / 2), z: 0, w: Math.cos(p.yaw / 2) }));
      race.world.createCollider(R.ColliderDesc.cuboid(BOX.long, BOX.high, BOX.wide).setFriction(0.4).setCollisionGroups(G_WORLD), body);
      return body;
    });
  }

  /** Moves them, just before the physics does its step. */
  place(): void {
    const { race, cranes } = this;
    const was = this.now;
    this.now = cranes.loads.map((l) => carried(cranes, l, race.time));
    this.now.forEach((p, i) => {
      const old = was[i];
      if (p.goes === null && old.goes === null && same(p, old)) return;
      const rot = { x: 0, y: Math.sin(p.yaw / 2), z: 0, w: Math.cos(p.yaw / 2) };
      // After a jump of the clock nothing may be swept aside on the way.
      if (Math.hypot(p.x - old.x, p.y - old.y, p.z - old.z) > 2) {
        this.boxes[i].setTranslation(p, true);
        this.boxes[i].setRotation(rot, true);
      }
      this.boxes[i].setNextKinematicTranslation(p);
      this.boxes[i].setNextKinematicRotation(rot);
      const at = v3(p.goes === null ? p.x : p.from.x, cranes.ground, p.goes === null ? p.z : p.from.z);
      if (p.goes !== null && old.goes === null) race.events.push({ type: 'crane', what: 'lifts', at });
      if (p.goes === null && old.goes !== null) race.events.push({ type: 'crane', what: 'lands', at });
    });
    this.now.forEach((p, i) => {
      if (p.warns && !was[i].warns) race.events.push({ type: 'crane', what: 'warns', at: v3(p.to.x, cranes.ground, p.to.z) });
    });
  }

  /** Looks who is under one that comes down. The computer that drives a vehicle decides that, and the others hear of it. */
  step(): void {
    for (const p of this.now) {
      if (p.goes === null || p.goes < 0.5) continue;
      for (const r of this.race.racers) {
        if (!r.remote && r.outAt === null) this.crush(r, p);
        if (r.ragdoll) this.clear(r.ragdoll, p);
      }
    }
  }

  /** Pushes a driver who flies or lies there out to the side, or they would be stuck in the steel for good. Every computer does that for everybody, because drivers in the air are not sent. */
  private clear({ bodies }: Ragdoll, p: Carried): void {
    const [lx, lz] = [Math.cos(p.yaw), -Math.sin(p.yaw)];
    const parts = Object.values(bodies);
    const sideOf = (b: RAPIER.RigidBody): number => (b.translation().x - p.x) * -lz + (b.translation().z - p.z) * lx;
    const n = Math.sign(sideOf(bodies.torso)) || 1;
    let deep = 0;
    for (const b of parts) {
      const at = b.translation();
      if (at.y + LIMB < p.y - BOX.high || at.y > p.y + BOX.high || Math.abs((at.x - p.x) * lx + (at.z - p.z) * lz) > BOX.long + LIMB) continue;
      deep = Math.max(deep, BOX.wide + LIMB - sideOf(b) * n);
    }
    if (deep <= 0) return;
    for (const b of parts) {
      const at = b.translation();
      b.setTranslation(v3(at.x - lz * n * deep, at.y, at.z + lx * n * deep), true);
      b.setLinvel(v3(-lz * n * FLING.out * 0.7, FLING.up * 0.5, lx * n * FLING.out * 0.7), true);
    }
  }

  private crush(r: Racer, p: Carried): void {
    const v = r.vehicle;
    const { half, boxY } = v.spec;
    const { pos, fwd } = v;
    const low = p.y - BOX.high;
    if (pos.y + boxY + half.y < low || pos.y > p.y) return;
    const [lx, lz] = [Math.cos(p.yaw), -Math.sin(p.yaw)];
    const [dx, dz] = [pos.x - p.x, pos.z - p.z];
    const [along, side] = [dx * lx + dz * lz, dx * -lz + dz * lx];
    const [fa, fs] = [Math.abs(fwd.x * lx + fwd.z * lz), Math.abs(fwd.x * -lz + fwd.z * lx)];
    if (BOX.long + half.z * fa + half.x * fs < Math.abs(along)) return;
    const deep = BOX.wide + half.z * fs + half.x * fa + 0.05 - Math.abs(side);
    if (deep <= 0) return;
    // Its long sides face the open lane, so that is where everybody goes.
    const n = Math.sign(side) || 1;
    const [nx, nz] = [-lz * n, lx * n];
    const at = v.body.translation();
    const out = Math.min(FLING.step, deep);
    v.body.setTranslation(v3(at.x + nx * out, at.y, at.z + nz * out), true);
    if (r.ragdoll || !v.crewed) return;
    this.race.events.push({ type: 'boxed', id: r.id, at: pos });
    this.race.throwRider(r);
    v.body.setLinvel(v3(nx * FLING.out, FLING.up, nz * FLING.out), true);
    v.body.setAngvel(v3(nz * 2.5, r.id % 2 ? 1.5 : -1.5, -nx * 2.5), true);
  }
}
