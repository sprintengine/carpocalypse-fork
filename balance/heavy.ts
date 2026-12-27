import { rng } from '../src/sim/noise';
import type { Race, Racer } from '../src/sim/race';
import { KINDS } from '../src/sim/vehicle';
import { HEFT } from '../src/sim/weight';

/**
 * Which bots drive the cars that people drive: half of each kind. Two bots with numbers that follow each other have the same
 * kind and are on the two teams of an arena, so both of them do or neither does. None of them rides a heavy bike, because bots cannot ride as people do.
 */
export function heavies(racers: readonly Pick<Racer, 'id' | 'vehicle'>[], seed: number): number[] {
  const rand = rng(seed ^ 0x51ab3);
  return KINDS.filter((k) => k !== 'bike').flatMap((kind) => {
    const pairs = [...new Set(racers.filter((r) => r.vehicle.kind === kind).map((r) => r.id >> 1))];
    // Other ones in every match, or a win could be the weight or the temper of that bot.
    const first = Math.floor(rand() * 2);
    const ids = pairs.filter((_, i) => (i + first) % 2 === 0).flatMap((p) => [p * 2, p * 2 + 1]);
    return racers.filter((r) => r.vehicle.kind === kind && ids.includes(r.id)).map((r) => r.id);
  });
}

/**
 * Gives a bot the car of a person. In every step `Race` takes `pro` away from all bots and then gives out the weight by it.
 * So `pro` answers for itself here, by the rule that counts for people, and does not listen. They stay bots in every other
 * way, since `bot` also decides who gets a driver, a way back when stuck, and a wish to drop bombs.
 */
export function fatten({ racers }: Race, ids: readonly number[]): void {
  for (const id of ids) {
    const r = racers[id];
    Object.defineProperty(r.vehicle, 'pro', { configurable: true, enumerable: true, get: () => r.finishedAt === null, set: () => {} });
  }
}

/** Whether they are all still heavy, and driven by bots. `Race` may change, and then numbers for light cars must not pass as numbers for heavy ones. */
export const stillHeavy = ({ racers }: Race, ids: readonly number[]): boolean =>
  ids.every((id) => racers[id].bot && (racers[id].finishedAt !== null || racers[id].gone || (racers[id].vehicle.pro && racers[id].vehicle.weight === HEFT)));
