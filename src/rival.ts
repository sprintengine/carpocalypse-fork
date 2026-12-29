import { rng } from './sim/noise';
import { racing } from './sim/out';
import type { Race } from './sim/race';

/** What it pays to finish ahead of your rival, in dollars. */
export const RIVAL = 100;

/** Who is the rival of this player in this race: another person half of the time when there are any, or else a bot. Only this page knows it. */
export function rivalOf(race: Race, mine: number, seed: number): number | null {
  if (!race.bounty) return null;
  const rand = rng(seed * 31 + mine + 77);
  const others = race.racers.filter((r) => r.id !== mine);
  const people = others.filter((r) => !r.bot);
  const from = people.length && rand() < 0.5 ? people : others.filter((r) => r.bot);
  return from.length ? from[Math.floor(rand() * from.length)].id : null;
}

/** Whether this player came in ahead of them. Somebody who is still on the road when this player is done comes later. */
export function beaten(race: Race, mine: number, rival: number | null): boolean {
  if (rival === null) return false;
  const [me, them] = [race.racers[mine], race.racers[rival]];
  return !racing(me) && me.place < them.place;
}
