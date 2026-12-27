import { clamp, rng } from './noise';
import { racing } from './out';
import type { Race, Racer } from './race';
import { v3, type V3 } from './vec';
import type { VehicleKind } from './vehicle';

/** The rides of a fair that stand in the road. Only a map with a `net` can have them. */
export interface Fair {
  /** The mouth of the clown, on a road of its own: where his teeth are, the way through it, and how far along the lap that is. */
  mouth: { road: string; x: number; z: number; tx: number; tz: number; s: number; half: number };
  /** The merry-go-round: a floor in the main road that turns. */
  floor: { x: number; z: number; r: number };
  /** Shallow water that people drive through: `flat` says how much shorter than wide it is. */
  pond: { x: number; z: number; r: number; flat: number };
  /** Bumpers as on a pinball table. */
  bumpers: { x: number; z: number; r: number }[];
  /** Where popcorn lies deep on the main roads, in metres of the lap. */
  corn: readonly (readonly [from: number, to: number])[];
  /** Roofs over the roads that are only drawn, as circles close together: the tunnel, the cannon, the head of the clown and the merry-go-round. */
  roofs: { x: number; z: number; r: number }[];
}

/** The clown bites every so many seconds. His teeth are down for `shut`, and they rattle for `warn` before. Whoever is under them keeps this share of their speed. */
export const BITE = { every: 9, warn: 1.6, shut: 2.4, keep: 0.3, again: 2.6 };
/** How fast the floor turns, in radians a second and against the clock as seen from above, and how much of its speed tyres take over in a second. */
export const FLOOR = { turn: -0.75, take: 1.5 };
/** How fast a bumper pushes a jeep away, and how much of the speed that they lose they get back along its edge. Whoever is higher than `high` above the road flies over it. */
export const BUMP = { push: 6, up: 1.5, round: 0.35, high: 1.65 };
/** Popcorn slows people down towards `pace`. Heavy vehicles plough through it, and that is what keeps this map fair for them. */
export const CORN = { pace: 19, drag: 2.3 };
export const DEEP: Record<VehicleKind, number> = { jeep: 1.2, buggy: 0.9, bike: 1.2, truck: 0.1, tanker: 0.1 };

/** 0 while the mouth is open, 1 while the teeth rattle, and 2 while they are down. `since` is the seconds since they came down, and negative before that. It follows from the time of the race alone. */
export function biteAt(time: number): { state: 0 | 1 | 2; since: number } {
  const since = (((time + 3) % BITE.every) + BITE.every) % BITE.every - (BITE.every - BITE.shut);
  return { state: since > 0 ? 2 : since > -BITE.warn ? 1 : 0, since };
}
/** How far the floor has turned. */
export const turnAt = (time: number): number => time * FLOOR.turn;

/** How far before and behind the teeth somebody is under them, and how far beyond the edge of the road they reach. */
const JAW = { deep: 2.6, wide: 1.5 };
/** Nobody is put down so close to the teeth, in metres before and behind them. Whoever starts here can see what they do. */
const CLEAR = { before: 13, behind: 5 };
/** Bots look at the clown from this far away, and one in so many of them never learns. */
const WISE = { far: 70, never: 0.2 };
/** Tents and stalls stand between the lawns and the roads. A bot that is further than `off` metres beside its road, or `below` metres under it, for this many seconds is put back on it. */
const STRAY = { off: 5, below: 2.5, most: 4 };
/** A person under the striped roofs or the coaster who pushes against something for this many seconds is put back as well. The road above them would hide from the race that they are off it. */
const WEDGED = 2.4;
const { hypot } = Math;

/** Where a place is, seen from the teeth: how far behind them as the road goes, and how far to its right. */
function byTeeth({ mouth: m }: Fair, x: number, z: number): [along: number, side: number] {
  return [(x - m.x) * m.tx + (z - m.z) * m.tz, (z - m.z) * m.tx - (x - m.x) * m.tz];
}
/** Whether nothing of the fair moves or stands at a place on the road, so that something may lie there or somebody may be put there. */
export function fairClear(f: Fair, x: number, z: number): boolean {
  const [along, side] = byTeeth(f, x, z);
  if (Math.abs(side) < f.mouth.half + JAW.wide && along > -CLEAR.before && along < CLEAR.behind) return false;
  return f.bumpers.every((b) => hypot(b.x - x, b.z - z) > b.r + 3);
}
/** Whether a roof hides the sky here, so that nothing can fall down on the road. */
export const roofed = (f: Fair, x: number, z: number): boolean => f.roofs.some((o) => hypot(o.x - x, o.z - z) < o.r);

/**
 * The rides in one race. Every computer lets them push all vehicles, as it does with waves, because everything about them
 * follows from the time of the race and from where a vehicle is.
 */
export class Rides {
  private readonly bitten: number[];
  private readonly bumped: number[];
  private readonly deep: boolean[];
  /** For how long each bot has been away from the roads, and each person wedged below one. */
  private readonly stray: number[];
  /** The bots that never learn when the clown bites. */
  private readonly never: boolean[];

  constructor(private readonly race: Race, private readonly fair: Fair, seed: number) {
    // They have dice of their own, so that the bots throw the same as they would without them.
    const rand = rng(seed * 6271 + 9);
    this.bitten = race.racers.map(() => -BITE.again);
    this.bumped = race.racers.map(() => -1);
    this.deep = race.racers.map(() => false);
    this.stray = race.racers.map(() => 0);
    this.never = race.racers.map(() => rand() < WISE.never);
  }

  /** The most speed that a bot should have now. Most of them lift off when they would be under the teeth just as those come down. */
  most(r: Racer): number {
    const { mouth } = this.fair;
    if (r.route.name !== mouth.road || r.finishedAt !== null || this.never[r.id]) return Infinity;
    const gap = mouth.s - r.s - JAW.deep - 2.4;
    if (gap < 0 || gap > WISE.far) return Infinity;
    const { time } = this.race;
    const v = Math.max(5, r.vehicle.speed);
    const shut = (t: number): boolean => biteAt(time + t).state === 2;
    if (!shut(gap / v) && !shut((gap + 8) / v)) return Infinity;
    // They get there just when his mouth opens again.
    let t = gap / v;
    while (t < BITE.every && (shut(t) || shut(t + 8 / v))) t += 0.1;
    return Math.max(4, gap / t);
  }

  /** Runs after every physics step. */
  step(dt: number): void {
    if (this.race.time <= 0) return;
    for (const r of this.race.racers) if (r.outAt === null && !r.wait) {
      this.bite(r);
      this.wade(r, dt);
      this.soak(r);
      this.turn(r, dt);
      this.bump(r, dt);
      this.fetch(r, dt);
    }
  }

  /** Bots go straight for the road, also when a row of stalls stands before it. People find the way round, unless they are wedged. */
  private fetch(r: Racer, dt: number): void {
    const { race: { track }, stray } = this;
    if (r.remote || r.ragdoll || !racing(r)) {
      stray[r.id] = 0;
      return;
    }
    const { pos, body, grounded } = r.vehicle;
    const under = pos.y < track.sampleAt(r.route, r.s).y - STRAY.below;
    const wedged = (): boolean => under && grounded > 0 && (r.controls.throttle > 0.3 || r.controls.brake > 0.3) && hypot(body.linvel().x, body.linvel().z) < 1;
    stray[r.id] = (r.bot ? under || r.offTrack > STRAY.off : wedged()) ? stray[r.id] + dt : 0;
    if (stray[r.id] > (r.bot ? STRAY.most : WEDGED)) this.race.reset(r);
  }

  /** Whoever is under the teeth is chewed for a moment, and spat out forwards. */
  private bite(r: Racer): void {
    const { race, fair } = this;
    if (biteAt(race.time).state !== 2 || r.ragdoll || race.time - this.bitten[r.id] < BITE.again) return;
    const { pos, body } = r.vehicle;
    const [along, side] = byTeeth(fair, pos.x, pos.z);
    if (Math.abs(along) > JAW.deep || Math.abs(side) > fair.mouth.half + JAW.wide) return;
    this.bitten[r.id] = race.time;
    const { x, z } = body.linvel();
    body.setLinvel(v3(x * BITE.keep, 3, z * BITE.keep), true);
    race.events.push({ type: 'bite', id: r.id, at: pos });
  }

  private wade(r: Racer, dt: number): void {
    const { vehicle: v, route, s } = r;
    // Popcorn lies on the main roads only, and a road beside them has the same metres of the lap.
    const deep = !!v.grounded && route.name.startsWith('main') && r.offTrack < 0 && this.fair.corn.some(([from, to]) => s > from && s < to);
    if (deep) {
      const { x, y, z } = v.body.linvel();
      const pace = hypot(x, z);
      const k = 1 - (Math.max(0, pace - CORN.pace) / (pace || 1)) * CORN.drag * DEEP[v.kind] * dt;
      v.body.setLinvel(v3(x * k, y, z * k), true);
      if (!this.deep[r.id] && !r.ragdoll) this.race.events.push({ type: 'corn', id: r.id, at: v.pos });
    }
    this.deep[r.id] = deep;
  }

  /** The pond puts out burning tyres and washes the oil off them, like a river. */
  private soak({ vehicle: v }: Racer): void {
    const { x, z, r, flat } = this.fair.pond;
    if (v.grounded && hypot(v.pos.x - x, (v.pos.z - z) * flat) < r - 3) v.douse();
  }

  /** The floor carries along whoever stands on it. */
  private turn({ vehicle: v }: Racer, dt: number): void {
    const { floor } = this.fair;
    const [x, z] = [v.pos.x - floor.x, v.pos.z - floor.z];
    if (!v.grounded || hypot(x, z) > floor.r) return;
    const now = v.body.linvel();
    const k = FLOOR.take * FLOOR.turn * dt;
    v.body.setLinvel(v3(now.x - z * k, now.y, now.z + x * k), true);
  }

  /** A bumper throws people off just before they touch it, so that it is not like hitting a wall. */
  private bump(r: Racer, dt: number): void {
    const { race, fair: { bumpers } } = this;
    const { pos, fwd, body, spec } = r.vehicle;
    for (const [i, b] of bumpers.entries()) {
      const [dx, dz] = [b.x - pos.x, b.z - pos.z];
      if (hypot(dx, dz) > 9 || Math.abs(pos.y - race.track.heightAt(b.x, b.z)) > BUMP.high + spec.half.y) continue;
      // The point of the vehicle that is nearest to the bumper.
      const l = hypot(fwd.x, fwd.z) || 1;
      const [fx, fz] = [fwd.x / l, fwd.z / l];
      const along = clamp(dx * fx + dz * fz, -spec.half.z, spec.half.z);
      const side = clamp(dz * fx - dx * fz, -spec.half.x, spec.half.x);
      let [nx, nz] = [fx * along - fz * side - dx, fz * along + fx * side - dz];
      const gap = hypot(nx, nz);
      if (gap < 0.05) [nx, nz] = [-dx, -dz];
      const n = hypot(nx, nz) || 1;
      [nx, nz] = [nx / n, nz / n];
      const vel = body.linvel();
      const out = vel.x * nx + vel.z * nz;
      const push = BUMP.push * clamp((1400 / spec.mass) ** 0.4, 0.6, 1.3);
      if (out > push || gap - b.r > 0.25 + Math.max(0, -out) * dt * 1.5) continue;
      const round = vel.z * nx - vel.x * nz;
      const more = Math.sign(round) * Math.max(0, -out) * BUMP.round;
      const fresh = race.time - this.bumped[r.id] > 0.4;
      body.setLinvel(v3(vel.x + nx * (push - out) - nz * more, vel.y + (fresh ? BUMP.up : 0), vel.z + nz * (push - out) + nx * more), true);
      if (fresh && !r.ragdoll) race.events.push({ type: 'bump', id: r.id, at: pos, bumper: i });
      this.bumped[r.id] = race.time;
    }
  }

  /** Nobody comes back to the race under the teeth, or with their nose against a bumper. */
  safe(at: V3): boolean {
    return fairClear(this.fair, at.x, at.z);
  }

  /** Moves something that lies on the road out of a bumper, and out from under the teeth. */
  shove(at: V3): V3 {
    const { fair } = this;
    for (const b of fair.bumpers) {
      const [x, z] = [at.x - b.x, at.z - b.z];
      const d = hypot(x, z) || 1;
      if (d < b.r + 0.5) return v3(b.x + (x / d) * (b.r + 0.5), at.y, b.z + (z / d) * (b.r + 0.5));
    }
    const [along, side] = byTeeth(fair, at.x, at.z);
    if (Math.abs(along) > JAW.deep || Math.abs(side) > fair.mouth.half + JAW.wide) return at;
    const more = (along < 0 ? -JAW.deep : JAW.deep) - along;
    return v3(at.x + fair.mouth.tx * more, at.y, at.z + fair.mouth.tz * more);
  }
}
