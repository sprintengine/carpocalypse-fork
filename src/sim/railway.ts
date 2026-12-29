import { byRails, crossings, HALF, hill, onLap, onRails, RAIL_Y } from './maps/runawayroute';
import { Mire } from './mire';
import { lerp, rng, smoothstep } from './noise';
import type { Race, Racer } from './race';
import { Strays } from './stray';
import { TrainHits } from './trainhit';
import { TrainWise } from './trainwise';
import { WATER_Y } from './track';
import type { V3 } from './vec';
import type { VehicleKind } from './vehicle';

/** The railway of a map. Only one with a `net` can have it. */
export interface Rail {
  /** Where the main road crosses the rails: how far along the lap, and how far along the rails. The first one is where the train jumps them. */
  crossings: readonly { s: number; u: number }[];
  /** Where coal lies deep on the main roads, in metres of the lap. */
  coal: readonly (readonly [from: number, to: number])[];
}

/**
 * A long freight train that never stops. It runs over the land, on through the mountain and back again: `loop` metres in all.
 * It is `pace` m/s fast at the start of a race, and `more` faster after each second, up to `top`. No race that anybody has seen takes that long. A car is `long` metres long and takes `apart` with its coupling.
 */
export const TRAIN = { pace: 19, more: 0.042, top: 40, loop: 1100, cars: 16, long: 12.4, apart: 13.4, wide: 3.2, high: 4.3 };
/** The bells ring at a crossing for so many seconds before the train is there. */
export const BELL = 6;
/**
 * In the last lap the train jumps the rails at the first crossing. So many cars slide onto the road. The first one stops `far` metres
 * behind the crossing, and the others `apart` metres behind each other, `lane` metres to the left and to the right in turn. The rest stop `stop` metres before the road.
 */
export const DERAIL = { cars: 3, far: 94, apart: 31, lane: 5.2, turn: 0.55, stop: 26 };
/** From when it is known that the train will jump the rails until it does, there are at least so many seconds. */
export const NOTICE = 8;

/** One car of the train: the middle of its floor, the way that it points, how fast it moves, and how far it leans over, from 0 to 1. Number 0 is the engine. */
export interface Car { k: number; x: number; y: number; z: number; tx: number; tz: number; vx: number; vz: number; off: boolean; tip: number }

/** From this time of the race on it does not get any faster. */
const FLAT = (TRAIN.top - TRAIN.pace) / TRAIN.more;

/** How far somebody has gone who brakes evenly from `v` to a stop over `d` metres. */
const braked = (v: number, d: number, t: number): number => (t >= (2 * d) / v ? d : v * t - (v * v * t * t) / (4 * d));

/** Where the train is in one race. It follows from the seed and the time alone, so nobody has to send it. */
export class Timetable {
  private readonly first: number;
  /** It sets out from about the same place in every race, so that it runs beside most people when they come to the rails for the first time. */
  constructor(seed: number) {
    this.first = 60 + rng(seed * 977 + 5)() * 160;
  }

  /** How far it has run in all. */
  private run(t: number): number {
    const u = Math.min(t, FLAT);
    return this.first + TRAIN.pace * u + (TRAIN.more * u * u) / 2 + TRAIN.top * (t - u);
  }
  pace(t: number): number {
    return Math.min(TRAIN.top, TRAIN.pace + TRAIN.more * t);
  }
  /** How far along the rails its front is. Beyond the end of them it is in the mountain. */
  front(t: number): number {
    return ((this.run(t) % TRAIN.loop) + TRAIN.loop) % TRAIN.loop;
  }
  /** Whether it is over a place on the rails, or nearer to it than `spare` metres. */
  over(t: number, u: number, spare = 0): boolean {
    const front = this.front(t);
    return [front - TRAIN.loop, front, front + TRAIN.loop].some((f) => f > u - spare && f - TRAIN.cars * TRAIN.apart < u + spare);
  }
  /** The seconds until its front gets to a place on the rails next. */
  until(t: number, u: number): number {
    const run = this.run(t);
    const v = this.pace(t);
    const left = u + Math.ceil((run - u) / TRAIN.loop) * TRAIN.loop - run;
    const speeds = Math.max(0, FLAT - t);
    const far = this.run(t + speeds) - run;
    return left > far ? speeds + (left - far) / TRAIN.top : (Math.sqrt(v * v + 2 * TRAIN.more * left) - v) / TRAIN.more;
  }
  /** When it jumps the rails, if somebody began the last lap at `since`. */
  jumps(since: number): number {
    const { u } = crossings().east;
    const wait = this.until(since, u);
    return since + (wait < NOTICE ? wait + 1 + this.until(since + wait + 1, u) : wait);
  }

  /** All cars that can be seen. `jumps` is when the train jumps the rails, or null as long as nobody knows. */
  cars(t: number, jumps: number | null): Car[] {
    return jumps === null || t < jumps ? this.running(t) : this.crashed(t - jumps, this.pace(jumps));
  }

  private running(t: number): Car[] {
    const [front, v] = [this.front(t), this.pace(t)];
    const out: Car[] = [];
    for (let k = 0; k < TRAIN.cars; k++) {
      let u = front - k * TRAIN.apart - TRAIN.long / 2;
      if (u < -30) u += TRAIN.loop;
      const p = onRails(u);
      if (Math.abs(p.x) < HALF[0] + 15) out.push({ ...p, k, y: RAIL_Y, vx: p.tx * v, vz: p.tz * v, off: false, tip: 0 });
    }
    return out;
  }

  /** `age` is the seconds since the front was at the crossing, and `v` how fast it was. */
  private crashed(age: number, v: number): Car[] {
    const { d, u } = crossings().east;
    return Array.from({ length: TRAIN.cars }, (_, k): Car => {
      const from = -k * TRAIN.apart - TRAIN.long / 2;
      const off = k < DERAIL.cars;
      const all = (off ? DERAIL.far - k * DERAIL.apart : -DERAIL.stop - (k - DERAIL.cars) * TRAIN.apart - TRAIN.long / 2) - from;
      const at = (seconds: number): { x: number; z: number; tx: number; tz: number; done: number; s: number } => {
        const s = braked(v, all, seconds);
        const done = off ? smoothstep(0.25, 1, s / all) : 0;
        return { ...(off ? slide(from + s, k, done) : onRails(u + from + s)), done, s: from + s };
      };
      const [p, q] = [at(age), at(age + 0.05)];
      const turn = (k % 2 ? -1 : 1) * DERAIL.turn * p.done;
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      // Off the rails it lies as high as the road, which goes uphill where the engine stops.
      return { k, x: p.x, y: off ? hill(d + Math.max(0, p.s)) : RAIL_Y, z: p.z, tx: p.tx * c - p.tz * s, tz: p.tz * c + p.tx * s, vx: (q.x - p.x) / 0.05, vz: (q.z - p.z) / 0.05, off, tip: p.done };
    });
  }
}

/** The way that the first cars take, `s` metres behind the crossing: on along the rails, and over to the road. */
function slide(s: number, k: number, done: number): { x: number; z: number; tx: number; tz: number } {
  const { d, u } = crossings().east;
  const lane = (k % 2 ? -1 : 1) * DERAIL.lane * done;
  const at = (far: number): [x: number, z: number] => {
    const [r, p] = [onRails(u + Math.min(far, 30)), onLap(d + far)];
    const w = smoothstep(-8, 46, far);
    return [lerp(r.x, p.x - p.tz * lane, w), lerp(r.z, p.z + p.tx * lane, w)];
  };
  const [a, b] = [at(s), at(s + 1)];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { x: a[0], z: a[1], tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
}

/** How near to the rails, and to a car that comes to lie on the road, nothing may lie, in metres. */
const CLEAR = { rails: TRAIN.wide / 2 + 4, cars: 11 };
let resting: Car[] | null = null;
/** Whether the train leaves a place alone, on the rails and also when it jumps them, so that something may lie there. */
export function railClear(x: number, z: number): boolean {
  resting ??= new Timetable(1).cars(1000, 900).filter((c) => c.off);
  return Math.abs(byRails(x, z)[1]) > CLEAR.rails && resting.every((c) => Math.hypot(c.x - x, c.z - z) > CLEAR.cars);
}

/** How deep each vehicle sinks into the coal. This is what balances them on this map. */
export const COAL: Record<VehicleKind, number> = { jeep: 1.7, bike: 1.8, buggy: 1.1, tanker: 0.6, truck: 0.04 };
/** Nobody is put back so close to a crossing, in metres along the rails and beside them, when the train is less than `soon` seconds away. */
const SAFE = { along: 45, beside: 30, soon: 6, train: 20 };
/** Nobody is put back so close to a car that slides or lies on the road, nor where one will be in the next seconds after they can drive again. */
const [NEAR, SLIDES] = [15, 2.5];
/** Bots slower than this beside their road are behind a wall of the mine or of a bridge, in m/s. */
const CREEP = 6;
/** The first cars need this many seconds to get out of the way of whoever wants to go over the first crossing. */
const GONE = 9;

/** The train in one race. */
export class Railway {
  readonly times: Timetable;
  /** All cars as they are now. */
  cars: Car[] = [];
  private readonly hits: TrainHits;
  private readonly wise: TrainWise;
  private readonly coal: Mire;
  private readonly strays: Strays;
  /** When the last lap began, and when the train then jumps the rails. */
  private due: [since: number, jumps: number] | null = null;

  constructor(private readonly race: Race, readonly rail: Rail, seed: number) {
    this.times = new Timetable(seed);
    this.hits = new TrainHits(race);
    this.wise = new TrainWise(race, this);
    this.coal = new Mire(race, rail.coal, COAL, 'coal');
    this.strays = new Strays(race, ({ vehicle: { pos } }) => this.cars.some((c) => Math.hypot(c.vx, c.vz) < 1 && Math.hypot(c.x - pos.x, c.z - pos.z) < NEAR), CREEP);
  }

  /** When the train jumps the rails, or null as long as nobody has begun the last lap. */
  get jumps(): number | null {
    const since = this.race.calamity?.since ?? null;
    if (since === null) return null;
    if (this.due?.[0] !== since) this.due = [since, this.times.jumps(since)];
    return this.due[1];
  }
  /** Whether the bells of a crossing ring. Where the train has crashed they go on, and at the other crossing no train comes any more. */
  rings(crossing: number): boolean {
    const { time } = this.race;
    const { u } = this.rail.crossings[crossing];
    if (this.jumps !== null && time > this.jumps) return crossing === 0;
    return this.times.over(time, u, 3) || this.times.until(time, u) < BELL;
  }
  /** Whether the train is on a crossing at a time of the race, or nearer to it than `spare` metres. */
  shut(time: number, crossing: number, spare: number): boolean {
    if (this.jumps !== null && time > this.jumps) return crossing === 0 && time < this.jumps + GONE;
    return this.times.over(time, this.rail.crossings[crossing].u, spare);
  }

  /** Runs after every physics step. */
  step(dt: number): void {
    const { time, racers } = this.race;
    this.cars = this.times.cars(time, this.jumps);
    if (time <= 0) return;
    for (const r of racers) if (r.outAt === null && !r.wait) {
      this.coal.step(r, dt);
      this.strays.step(r, dt);
      this.giveBack(r);
      if (r.bot) this.wise.think(r);
    }
    this.hits.step(this.cars);
  }

  /** Nobody swims in the river. It gives them back to the road at once. */
  private giveBack(r: Racer): void {
    const { pos, inWater } = r.vehicle;
    // A wreck that has just been put back on a bridge still says that it is in the water below.
    if (!r.remote && !r.ragdoll && inWater && pos.y < WATER_Y + 2 && this.race.track.heightAt(pos.x, pos.z) < WATER_Y - 1) this.race.reset(r);
  }

  /** Nobody comes back to the race on the rails, right before a crossing that is about to shut, or among the cars that jumped off. */
  safe(at: V3, wait: number): boolean {
    const { race: { time }, times, jumps } = this;
    const [u, side] = byRails(at.x, at.z);
    // The bridges lie above it all, and the dips below.
    const level = Math.abs(at.y - RAIL_Y) < 4;
    if (level && Math.abs(side) < CLEAR.rails) return false;
    if (level && Math.abs(side) < SAFE.beside && this.rail.crossings.some((c) => Math.abs(u - c.u) < SAFE.along)) {
      for (let t = 0; t <= SAFE.soon; t += 1) if ((jumps === null || time + wait + t < jumps) && times.over(time + wait + t, u, SAFE.train)) return false;
    }
    if (jumps === null || time + wait + SLIDES < jumps) return true;
    for (let t = 0; t <= wait + SLIDES; t += 0.25) {
      if (times.cars(time + t, jumps).some((c) => Math.abs(c.y - at.y) < 6 && Math.hypot(c.x - at.x, c.z - at.z) < NEAR)) return false;
    }
    return true;
  }

  /** The most speed that a bot should have now. */
  most(r: Racer): number {
    return this.wise.most(r);
  }
  /** The place across the road that a bot takes instead of the one that it wants. */
  lane(r: Racer, lane: number): number {
    return this.wise.lane(r, lane);
  }
}
