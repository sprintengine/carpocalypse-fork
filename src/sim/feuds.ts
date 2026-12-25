import type { Race, Racer } from './race';
import { dot, len, sub } from './vec';
import { rng } from './noise';

/** Somebody has had enough of somebody else, and goes after them whatever it costs. */
export interface Fury { at: number; /** For how many more seconds. */ left: number }

/** How long it lasts, and how long a bot is content after that. */
const LASTS = 16;
const CONTENT = 25;
/** No more than this many are after the same one, so that nobody is hunted by the whole field. */
const MOST = 2;
/** A crash has to be this hard, as a change of speed in m/s. At `full` the bot is as angry as it gets. */
const HARD = { least: 2.5, full: 9 };
/** Bots shrug off most of what other bots do to them. */
const KIN = 0.4;
/** They come out of it with this much boost, or more. */
const WIND = 0.6;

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
      if (r.fury) {
        const prey = race.racers[r.fury.at];
        r.fury.left -= dt;
        // A wreck is revenge enough. If they are a wreck themselves, they start again without it.
        const over = r.fury.left <= 0 || !r.vehicle.crewed || !!r.burn || !!r.wait || r.finishedAt !== null || !prey.vehicle.crewed || !!prey.burn || !!prey.wait || prey.finishedAt !== null;
        if (over) {
          r.fury = null;
          this.calm[r.id] = race.time + CONTENT;
        }
      } else if (r.bot && !r.remote && r.vehicle.impact > HARD.least && !r.vehicle.cleanLanding) this.rammed(r);
    }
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
