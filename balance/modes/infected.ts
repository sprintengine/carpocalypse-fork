import { pointsOf } from '../../src/sim/infected';
import { PACE } from '../../src/sim/vehicle';
import type { Check } from '../check';
import { best, mean, seconds, share, spread, sum } from '../stats';

interface Plague { rounds: { seconds: number; healthy: number }[]; caught: number; lava: number }

/** Infected. A round is good when the healthy ones can make it, and mostly do not. */
export const infected: Check<Plague> = {
  winner: (match, rand) => best(match.racers, (r) => pointsOf(match.infected!.patients[r.id]), rand),
  wins: 'most points',
  watch(match) {
    const game = match.infected!;
    const n: Plague = { rounds: [], caught: 0, lava: 0 };
    return {
      step(events) {
        for (const e of events) {
          if (e.type === 'round' && e.what === 'ends') n.rounds.push({ seconds: (game.ended! - game.from) / PACE, healthy: game.healthy });
          if (e.type !== 'caught') continue;
          n.caught++;
          if (e.by < 0) n.lava++;
        }
      },
      result: () => n,
    };
  },
  lines(all) {
    const rounds = all.flatMap((m) => m.rounds);
    const held = rounds.filter((r) => r.healthy);
    return [
      { name: 'rounds', value: spread(rounds.map((r) => r.seconds), seconds) },
      { name: 'somebody holds out', value: `${share(held.length, rounds.length)} of the rounds${held.length ? `, and then ${mean(held.map((r) => r.healthy)).toFixed(1)} of them` : ''}` },
      { name: 'caught it from lava', value: share(sum(all.map((m) => m.lava)), sum(all.map((m) => m.caught))) },
    ];
  },
};
