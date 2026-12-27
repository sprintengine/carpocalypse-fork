import { RULES, teamOf, type Result } from '../../src/sim/flags';
import type { Check } from '../check';
import { best, mean, share, sum } from '../stats';

interface Fight { won: Result | null; score: [number, number]; late: boolean; taken: number; scored: number; broke: number }

/** Capture the flag. Both sides are the same, so neither may win more often than the other. */
export const flags: Check<Fight> = {
  // Everybody in a team wins together, and the teams have the same vehicles. So the best one of the winners counts.
  winner(match, rand) {
    const { won, lives } = match.flags!;
    // What counts is what `Flags` puts the winners in order by.
    const worth = (l: (typeof lives)[number]): number => l.scored * 5 + l.sent * 2 + l.broke;
    return won === 'draw' ? null : best(match.racers.filter((r) => teamOf(r.id) === won), (r) => worth(lives[r.id]), rand);
  },
  wins: 'best of the winning team',
  watch(match) {
    const game = match.flags!;
    const n = { taken: 0, scored: 0, broke: 0 };
    return {
      step(events) {
        for (const e of events) {
          if (e.type === 'broke') n.broke++;
          if (e.type === 'flag' && (e.what === 'taken' || e.what === 'scored')) n[e.what]++;
        }
      },
      result: () => ({ won: game.won, score: [...game.score], late: match.time > RULES.limit + 1, ...n }),
    };
  },
  lines(all) {
    if (!all.length) return [];
    const played = all.filter((m) => m.won !== 'draw');
    return [
      { name: 'blue wins', value: `${share(played.filter((m) => m.won === 0).length, played.length)}, and ${all.length - played.length} drawn`, aim: '45% to 55%' },
      { name: 'flags scored', value: `${mean(all.map((m) => sum(m.score))).toFixed(1)} a match, ${share(sum(all.map((m) => m.scored)), sum(all.map((m) => m.taken)))} of those taken` },
      { name: 'extra time', value: share(all.filter((m) => m.late).length, all.length) },
      { name: 'vehicles broken', value: `${mean(all.map((m) => m.broke)).toFixed(1)} a match` },
    ];
  },
};
