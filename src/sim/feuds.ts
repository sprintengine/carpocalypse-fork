import type { Race, Racer } from './race';
import { dot, len, sub } from './vec';
import { rng } from './noise';

/** Somebody has had enough of somebody else, and goes after them whatever it costs. */
export interface Fury { at: number; /** For how many more seconds. */ left: number }

/** How long it lasts, and how long a bot is content after that. */
const LASTS = 20;
const CONTENT = 25;
/** Whoever is further away than this, in metres, is forgotten. */
const FORGET = 220;
/** No more than this many are after the same one, so that nobody is hunted by the whole field. */
const MOST = 2;
/** A crash has to be this hard, as a change of speed in m/s. At `full` the bot is as angry as it gets. */
const HARD = { least: 2.5, full: 9 };
/** Bots shrug off most of what other bots do to them. */
const KIN = 0.22;
/** Anger gives them this much boost at once, and fills it all up again in so many seconds. */
const WIND = 0.6;
const REFILL = 8;

/**
 * Keeps the feuds. A bot that is rammed or bombed may see red, and the hotter its temper is, the more often it does. Then it
 * is after whoever did that, even if both go over the edge. Only the computer that drives the bots decides it, and the
 * others are told. In an easy game nobody holds a grudge, and neither does
 * anybody in infected, where there are other things to worry about.
 */
export class Feuds {
  /** When each bot may be angry again. */
  private readonly calm: number[] = [];
  private readonly rand: () => number;

  constructor(private readonly race: Race, seed: number) {
    // They have dice of their own, so that all the others fall the same on every computer.
    this.rand = rng(seed + 4711);
  }

  /** `by` did something to `r`, which was this bad, from 0 to 1. */
  wrong(r: Racer, by: Racer, bad: number): void {
    const { race } = this;
    if (!r.bot || r.remote || !r.mind || by === r || r.fury || race.infected || race.contest?.friends(r, by) || race.bite === 'easy' || !race.judge || race.time < 3 || race.time < (this.calm[r.id] ?? 0) || r.finishedAt !== null || by.finishedAt !== null) return;
    // Whoever jumped in for a bot has nothing to do with its temper, also while the server drives for them.
    if (race.late.has(r.id)) return;
    // The owner of a bomb may be far away by now, or a wreck already.
    if (!this.fit(by) || !this.near(r, by)) return;
    if (race.racers.filter((o) => o.fury?.at === by.id).length >= MOST) return;
    if (this.rand() > (0.15 + 0.85 * r.mind.temper) * bad * (by.bot ? KIN : 1)) return;
    this.start(r, by.id);
  }

  /** From now on they are after somebody. */
  start(r: Racer, at: number): void {
    r.fury = { at, left: LASTS };
    r.fuel = Math.max(r.fuel, WIND);
    this.race.events.push({ type: 'rage', id: r.id, at });
  }

  /** Runs after every physics step. */
  step(dt: number): void {
    const { race } = this;
    for (const r of race.racers) {
      // A person at the wheel has no temper of this kind.
      if (!r.bot || r.remote) r.fury = null;
      if (r.fury) {
        const prey = race.racers[r.fury.at];
        // Being a wreck does not calm anybody down, and it takes nothing off the time that they have.
        if (this.fit(r)) {
          r.fury.left -= dt;
          r.fuel = Math.min(1, r.fuel + dt / REFILL);
        }
        // A wreck of the other one is revenge enough.
        if (r.fury.left <= 0 || r.finishedAt !== null || !this.fit(prey) || prey.finishedAt !== null || !this.near(r, prey)) {
          r.fury = null;
          this.calm[r.id] = race.time + CONTENT;
        }
      } else if (r.bot && !r.remote && r.vehicle.impact > HARD.least && !r.vehicle.cleanLanding) this.rammed(r);
    }
  }

  private fit(r: Racer): boolean {
    return r.vehicle.crewed && !r.burn && !r.wait;
  }

  private near(r: Racer, o: Racer): boolean {
    const [a, b] = [r.vehicle.pos, o.vehicle.pos];
    return Math.hypot(a.x - b.x, a.z - b.z) < FORGET;
  }

  private rammed(r: Racer): void {
    const v = r.vehicle;
    for (const by of this.race.racers) {
      if (by === r || this.race.damage.armour(r, by) === null) continue;
      const way = sub(v.pos, by.vehicle.pos);
      const far = len(way) || 1;
      // It counts only when the other one drove into them, and not the other way round.
      const [theirs, mine] = [dot(by.vehicle.expected, way) / far, -dot(v.expected, way) / far];
      if (theirs + mine > 1 && theirs > mine) this.wrong(r, by, Math.min(1, v.impact / HARD.full));
      return;
    }
  }
}
