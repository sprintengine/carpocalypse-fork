import { chained } from './vehicle';
import type { Mode } from './maps';
import { clamp, rng } from './noise';
import type { Race, Racer } from './race';
import { roofed } from './roofs';
import { PACE } from './vehicle';

export type Sky = 'rain' | 'snow';

/**
 * Late in some races the weather turns. It does with the leader's last lap, or after `from` of the way on a road without
 * laps, in `odds` of all races. It takes `comes` seconds until it is there in full, and then tyres hold `grip` times as well.
 */
export const WEATHER = { odds: 0.2, from: 0.62, comes: 9 * PACE, grip: { rain: 0.76, snow: 0.72 } as Record<Sky, number> };
const GAMES: readonly Mode[] = ['race', 'hardcore'];
/** A page that comes into the race when the leader is this many metres further has missed how it began. */
const MISSED = 250;

/** Whether the seed of a race brings bad weather, on a map that has some. */
const turns = (seed: number): boolean => rng(seed * 13 + 409)() < WEATHER.odds;

/** A seed for a new race. After a race with bad weather it is one that stays dry. */
export function newSeed(dry: boolean): number {
  let seed: number;
  do seed = (Math.random() * 1e9) | 0;
  while (dry && turns(seed));
  return seed;
}

/**
 * The weather of a race. Every computer works it out by itself, from the seed and from how far the leader is, so nobody has
 * to be told. Two computers may begin a moment apart, which makes no difference while the ground slowly gets wet.
 * No words or signs announce it, because it is meant to surprise the players.
 */
export class Weather {
  /** When it began, or null while it is still dry. */
  since: number | null = null;

  private constructor(private readonly race: Race, readonly what: Sky, /** How far the leader is then, in metres. */ private readonly at: number) {}

  static of(race: Race, seed: number): Weather | null {
    const { map, round, length } = race.track;
    // The race behind the landing page never ends, and nobody waits for the last lap there.
    if (!map.weather || !GAMES.includes(race.mode) || !Number.isFinite(race.goal) || race.laps > 9) return null;
    if (!turns(seed)) return null;
    return new Weather(race, map.weather, round && race.laps > 1 ? race.goal - length : race.goal * WEATHER.from);
  }

  /** How much of it there is, from 0 to 1. */
  get much(): number {
    return this.since === null ? 0 : clamp((this.race.time - this.since) / WEATHER.comes, 0, 1);
  }

  /** How well the ground still holds, compared with before. */
  get grip(): number {
    return 1 - (1 - WEATHER.grip[this.what]) * this.much;
  }

  /** Runs before every physics step. */
  step(): void {
    const { race } = this;
    if (this.since === null) {
      const lead = Math.max(...race.racers.map((r) => r.progress));
      if (lead < this.at) return;
      this.since = lead > this.at + MISSED ? race.time - WEATHER.comes : race.time;
    }
    const { grip } = this;
    for (const { vehicle: v } of race.racers) v.sky = this.covered(v.pos.x, v.pos.z) ? 1 : grip;
  }

  /** Whether a place is under a roof, where nothing falls and the road stays dry. */
  covered(x: number, z: number): boolean {
    return roofed(this.race.track.map, x, z);
  }

  /** How fast a bot takes a bend now, compared with before. Chains make up for some of it, but a truck has them in its usual grip already. */
  pace({ vehicle: v }: Racer): number {
    const { grip } = this;
    return Math.sqrt(v.tyres === 'chained' ? chained(grip) / chained(1) : grip);
  }
}
