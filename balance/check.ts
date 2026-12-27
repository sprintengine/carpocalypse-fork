import type { Race, Racer, RaceEvent } from '../src/sim/race';
import type { VehicleKind } from '../src/sim/vehicle';

/** One line of a table. `aim` is what the plan wants it to be. */
export interface Line { name: string; value: string; aim?: string }

/** Follows one match. */
export interface Watch<T> {
  /** Runs after every step, with everything that happened in it. */
  step?(events: readonly RaceEvent[]): void;
  /** Runs once at the end, also when the match ran out of time. */
  result(): T;
}

/** What a mode counts besides what every mode has. `T` is what it keeps of one match, which has to survive being written as JSON. */
export interface Check<T> {
  watch(race: Race): Watch<T>;
  /** Turns all matches of one map and one field into lines. Those that ran out of time are not among them. */
  lines(all: readonly T[]): Line[];
  /** Who won, or null for nobody. It is whoever is in first place when it is left out. `rand` comes from the seed of the match, to draw among those who are level. */
  winner?(race: Race, rand: () => number): Racer | null;
  /** What somebody drives, in a game that gives people another vehicle on the way. */
  kind?(race: Race, r: Racer): VehicleKind;
  /** What a win is, where that needs a word. */
  wins?: string;
}
