import type { Racer } from './race';
import { v3, type V3 } from './vec';

/** What has become of a tanker: it got home, or it blew up. */
export type Fate = 'home' | 'blown';
export const FATES: (Fate | null)[] = [null, 'home', 'blown'];

/** The tanker of one team in one round of a heist. */
export interface Tank {
  readonly team: number;
  /** Who drives it, and who does in the next round once this one is over, or -1. */
  driver: number;
  next: number;
  health: number;
  fate: Fate | null;
  /** How far it got before that, in metres from where it started. */
  metres: number;
  /** Its driver has come back in a Jeep. */
  jeep: boolean;
  /** When it blew up. Only the judge knows. */
  gone: number;
  /** How many of the checkpoints it has passed. */
  passed: number;
  /** Who hit it last, or -1. */
  last: number;
  /** How much its own team pushes it, from 0 to 1, and who does. Every computer sees that for itself. */
  push: number;
  pushers: readonly Racer[];
  /** Those of the other teams who press against it. */
  pressers: readonly Racer[];
  /** How often it had been put back when somebody last looked. */
  counted: number;
  /** Where it last was that is far enough from here, and since when. */
  spot: { at: V3; since: number };
  /** How fast it was a step ago, in m/s. */
  speed: number;
}

export const newTank = (team: number): Tank => ({
  team, driver: 0, next: -1, health: 0, fate: null, metres: 0, jeep: false, gone: 0, passed: 0, last: -1, push: 0, pushers: [], pressers: [], counted: 0, spot: { at: v3(), since: 0 }, speed: 0,
});
