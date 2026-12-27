import { CAST } from '../src/sim/cast';
import type { Race } from '../src/sim/race';
import { rng } from '../src/sim/noise';
import { shuffled } from './stats';

/**
 * Makes a match, and lets other bots come to every one when there is no room for them all. The game itself always fills a
 * small grid with the first of the cast, who are few, so a share of wins would say more about them than about their vehicles.
 * Two who follow each other in the cast stay together, because they are alike and go to the two teams of an arena.
 */
export function mixed(seed: number, make: () => Race): Race {
  const usual = make();
  if (usual.racers.length >= CAST.length) return usual;
  usual.dispose();
  const cast = [...CAST];
  const rand = rng(seed ^ 0x3c6ef);
  const pairs = shuffled(Array.from({ length: cast.length / 2 }, (_, i) => i), rand);
  // `Race` looks into this list only while it is made, so everybody is back in their place right after that.
  CAST.splice(0, CAST.length, ...pairs.flatMap((p) => shuffled([cast[p * 2], cast[p * 2 + 1]], rand)));
  try {
    return make();
  } finally {
    CAST.splice(0, CAST.length, ...cast);
  }
}
