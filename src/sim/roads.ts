import type { Mode } from './arena';
import { Convoy } from './convoy';
import { Hardcore } from './hardcore';
import { Heist } from './heist';
import { Last } from './last';
import { Rally } from './rally';
import type { Race } from './race';
import type { Rules } from './rules';

/** The rules of every game on a road that is more than a plain race. `seed` is for dice of their own, so that those of the bots fall as they always do. */
export const ROADS: Partial<Record<Mode, (race: Race, seed: number) => Rules>> = {
  last: (race) => new Last(race),
  hardcore: (race) => new Hardcore(race),
  convoy: (race) => new Convoy(race),
  heist: (race, seed) => new Heist(race, seed),
  rally: (race) => new Rally(race),
};
