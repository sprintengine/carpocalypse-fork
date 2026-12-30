import { between } from './cast';
import { Edges } from './edges';
import { clamp } from './noise';
import { racing } from './out';
import type { Race, Racer } from './race';
import type { Sample } from './track';
import { holdOf } from './vehicle';

/** Whom a bot is after, and which way it wants to push them: 1 is to the right of the road, and -1 to the left. */
export interface Hunt { prey: Racer; side: 1 | -1; until: number }

/** The place to steer for, the road there, how far it is to the right of its middle, and whether it is close enough to go straight there. */
export interface Ram { x: number; z: number; at: Sample; lane: number; near: boolean }

/** They look for somebody in every step with this number. */
const LOOK = 10;
/** How far ahead they see somebody to ram: everybody, how much more a hot temper sees, and how much more anybody does when the other one is on ice. */
const REACH = { all: 12, temper: 34, ice: 25, fury: 260 };
/** Somebody who wants revenge waits for whoever is no more than this many metres behind. */
const WAIT = 90;
/** After so many seconds a bot gives up, and leaves everybody alone for a while. */
const TRY = { seconds: 7, rest: 9 };
/** How much each thing counts when they choose. */
const WORTH = { near: 0.6, peril: 0.75, ice: 0.4, bend: 0.2, person: 0.6 };
/** All of it has to add up to this much for a calm bot and for a furious one. The easier the race, the better the chance has to be. */
const NEEDS = { easy: { calm: 2.2, furious: 1.55 }, carnage: { calm: 1.4, furious: 0.72 } };
/** How many bots may be after the same one at a time. */
const CROWD = { easy: 1, carnage: 3 };
/** For so many seconds nobody hunts, until the crowd from the start has spread out. In a crowd each of them follows the one before it over the edge. */
export const CALM = 12;
/** With less grip than this, somebody slides wherever they are pushed. */
export const ICE = 0.7;

/** Decides whom each bot rams, and which way it pushes them. */
export class Hunts {
  private readonly hunts: (Hunt | null)[] = [];
  private readonly rests: number[] = [];
  private readonly edges: Edges;

  constructor(private readonly race: Race) {
    this.edges = Edges.of(race.track);
  }

  /** How much a bot likes to ram, from 0 to 1. Whoever stands in for a person is not out for trouble. */
  temper(r: Racer): number {
    // Whoever the rules are about to get has nothing to lose.
    if (this.race.rules?.marked === r) return 1;
    return r.mind?.temper ?? 0.3;
  }

  /** How well the ground holds somebody, with whatever is on their tyres, or as soon as the oil is off them. */
  hold(r: Racer, clean = false): number {
    const { x, y, z } = r.vehicle.pos;
    const { track } = this.race;
    const ground = track.tyresAt(x, y, z).grip * (track.map.grip?.(x, z) ?? 1) * r.vehicle.sky;
    const { oiled, flat, chained } = r.vehicle;
    return holdOf(ground, { oiled: clean ? 0 : oiled, flat, chained });
  }

  /** For how many seconds from the start they leave each other alone. On a slippery road the crowd needs longer to spread out. */
  calm(r: Racer): number {
    return CALM * (this.hold(r) < 0.95 ? 2 : 1);
  }

  /** Whether somebody can be rammed at all. */
  private there(o: Racer): boolean {
    return o.vehicle.crewed && !o.vehicle.ghost && !o.burn && !o.wait && racing(o);
  }

  of(r: Racer): Hunt | null {
    const { race } = this;
    const { time, world } = race;
    const old = this.hunts[r.id] ?? null;
    if ((Math.round(time / world.timestep) + r.id) % LOOK) return old && this.there(old.prey) ? old : null;
    return (this.hunts[r.id] = this.choose(r, old));
  }

  private choose(r: Racer, old: Hunt | null): Hunt | null {
    const { race } = this;
    const v = r.vehicle;
    if (r.fury) {
      const prey = race.racers[r.fury.at];
      return this.sees(r, prey, REACH.fury) ? { prey, side: this.side(r, prey), until: Infinity } : null;
    }
    // Whoever everybody is after has no time for anybody.
    if (race.rules?.tough(r)) return null;
    // The grudge is over, and so is the hunt that came with it.
    if (old?.until === Infinity) old.until = 0;
    if (old && (race.time > old.until || !this.sees(r, old.prey, 60))) {
      if (race.time > old.until) this.rests[r.id] = race.time + TRY.rest * (1.4 - this.temper(r));
      old = null;
    }
    if (old) return { ...old, side: this.side(r, old.prey) };
    // At the start everybody has enough to do.
    if (race.time < this.calm(r) || v.speed < 12 || !v.grounded || !racing(r) || race.there(r) || race.time < (this.rests[r.id] ?? 0)) return null;
    const temper = this.temper(r);
    const { easy, carnage } = NEEDS;
    const [calm, furious] = [between(race.bite, easy.calm, carnage.calm), between(race.bite, easy.furious, carnage.furious)];
    const crowd = Math.round(between(race.bite, CROWD.easy, CROWD.carnage));
    let [best, most]: [Racer | null, number] = [null, calm + (furious - calm) * temper];
    for (const o of race.racers) {
      if (!this.sees(r, o, REACH.all + REACH.temper * temper + REACH.ice)) continue;
      // A bike comes off worse against anything with four wheels.
      if (v.kind === 'bike' && o.vehicle.kind !== 'bike') continue;
      const slick = this.hold(o) < ICE;
      const reach = REACH.all + REACH.temper * temper + (slick ? REACH.ice : 0);
      const far = Math.max(0, this.gap(r, o));
      if (far > reach || (far > 12 && o.vehicle.speed > v.speed + 3 && r.fuel < 0.3)) continue;
      const peril = this.edges.at(o.route, o.s + o.vehicle.speed);
      const bend = race.track.sampleAt(o.route, o.s + 20).vmax < 35 ? 1 : 0;
      const worth = WORTH.near * (1 - far / reach) + WORTH.peril * Math.max(...peril) + WORTH.ice * +slick + WORTH.bend * bend + WORTH.person * +!o.bot + (race.rules?.prize(o) ?? 0);
      if (worth <= most || race.racers.filter((q) => q !== r && q.bot && !q.remote && this.hunts[q.id]?.prey === o).length >= crowd) continue;
      [best, most] = [o, worth];
    }
    return best && { prey: best, side: this.side(r, best), until: race.time + TRY.seconds };
  }

  /** How many metres of road somebody is ahead. */
  gap(r: Racer, o: Racer): number {
    return this.race.track.apart(r.s, o.s);
  }

  /** How somebody who wants revenge waits for whoever is behind them: how far to the right to go, and how fast at most. */
  waits(r: Racer): { lane: number; most: number } | null {
    const prey = this.race.racers[r.fury!.at];
    const gap = this.gap(r, prey);
    if (gap > -6 || gap < -WAIT) return null;
    return { lane: this.place(prey), most: Math.max(6, prey.vehicle.speed * 0.6) };
  }

  /** How far to the right of the middle of the road somebody is. */
  place(o: Racer): number {
    const p = this.race.track.sampleAt(o.route, o.s);
    const { pos } = o.vehicle;
    return (pos.z - p.z) * p.tx - (pos.x - p.x) * p.tz;
  }

  private sees(r: Racer, o: Racer, reach: number): boolean {
    if (!this.race.foes(r, o) || !this.there(o)) return false;
    // Whoever goes off the road needs no more help, and nobody but a furious one follows them there.
    if (!r.fury && o.offTrack > -0.5) return false;
    const gap = this.gap(r, o);
    const { pos } = r.vehicle;
    const q = o.vehicle.pos;
    const flat = Math.hypot(q.x - pos.x, q.z - pos.z);
    // Two roads may lie side by side, so the way along the road and the way through the air have to be about the same.
    return gap > -6 && gap < reach && flat < reach && flat < Math.max(18, gap * 1.6) && Math.abs(q.y - pos.y) < 3 + flat * 0.3;
  }

  /** The way to push somebody: towards the worse side of the road, unless both are much the same. Then it is away from the bot. */
  private side(r: Racer, o: Racer): 1 | -1 {
    const ahead = o.s + clamp(o.vehicle.speed, 5, 40) * 0.8;
    const [left, right] = this.edges.at(o.route, ahead);
    const now = this.lane(r, o) >= 0 ? 1 : -1;
    const gap = this.gap(r, o);
    // Beside them it is too late to change sides.
    if (Math.abs(right - left) < 0.2 || gap < 4) return now;
    return right > left ? 1 : -1;
  }

  /** How far somebody is to the right of a bot, across the road. */
  private lane(r: Racer, o: Racer): number {
    const p = this.race.track.sampleAt(o.route, o.s);
    const [a, b] = [r.vehicle.pos, o.vehicle.pos];
    return (b.z - a.z) * p.tx - (b.x - a.x) * p.tz;
  }

  /**
   * Where to steer, to hit somebody the right way: at the corner of their tail that turns them towards the edge, and once
   * they are side by side straight through them.
   */
  aim(r: Racer, { prey, side }: Hunt): Ram {
    const [v, w] = [r.vehicle, prey.vehicle];
    const p = this.race.track.sampleAt(prey.route, prey.s);
    const vel = w.body.linvel();
    const far = Math.hypot(w.pos.x - v.pos.x, w.pos.z - v.pos.z);
    const gap = this.gap(r, prey);
    const beside = gap < (v.spec.half.z + w.spec.half.z) * 0.8;
    const t = clamp(far / Math.max(14, v.speed), 0, 0.9);
    const lane = beside ? side * 3 : -side * w.spec.half.x * 0.9;
    const along = beside ? 5 : 0;
    const [x, z] = [w.pos.x + vel.x * t - p.tz * lane + p.tx * along, w.pos.z + vel.z * t + p.tx * lane + p.tz * along];
    const at = this.race.track.sampleAt(prey.route, prey.s + (vel.x * p.tx + vel.z * p.tz) * t);
    return { x, z, at, lane: (z - at.z) * at.tx - (x - at.x) * at.tz, near: far < 7 + v.speed * 0.55 };
  }
}
