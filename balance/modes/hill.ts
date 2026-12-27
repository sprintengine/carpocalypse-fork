import { HILL, meritOf, points } from '../../src/sim/hill';
import { HILLS } from '../../src/sim/hills';
import { teamOf, type Result } from '../../src/sim/teams';
import { DT } from '../../src/sim/race';
import { PACE } from '../../src/sim/vehicle';
import type { Check } from '../check';
import { best, mean, percent, share, spread, sum } from '../stats';

/** How many seconds a match should take, and for which part of it both teams should be in the ring. */
const LENGTH = [180, 300] as const;

interface Stay { /** Which of the places on this map it was: 0 for the one near the middle. */ place: number; /** The team that has the shorter way to it. */ near: number; seconds: number; /** For how many seconds each team had it alone, and for how many both were in it. */ held: [number, number]; fought: number }
interface Rule { won: Result | null; score: [number, number]; seconds: number; broke: number; stays: Stay[] }

/** King of the Hill. It is good when neither side wins more often, and when the ring is worth fighting for wherever it goes. */
export const hill: Check<Rule> = {
  // Everybody in a team wins together, and the teams have the same vehicles. So the best one of the winners counts.
  winner(match, rand) {
    const game = match.hill!;
    return game.won === 'draw' ? null : best(match.racers.filter((r) => teamOf(r.id) === game.won), (r) => meritOf(game.lives[r.id]), rand);
  },
  wins: 'best of the winning team',
  watch(match) {
    const game = match.hill!;
    const { middle, sides } = HILLS.get(match.track.map)!;
    const all = [middle, ...sides];
    const stays: Stay[] = [];
    let broke = 0;
    return {
      step(events) {
        for (const e of events) if (e.type === 'broke') broke++;
        if (match.time <= 0 || game.over) return;
        const { turn, spot, holder, fought } = game;
        const place = all.findIndex((p) => Math.abs(p.x - spot.x) + Math.abs(p.z - spot.z) < 0.1 || Math.abs(p.x + spot.x) + Math.abs(p.z + spot.z) < 0.1);
        const near = +(all[place].x !== spot.x);
        const s = (stays[turn] ??= { place, near, seconds: 0, held: [0, 0], fought: 0 });
        s.seconds += DT / PACE;
        if (fought) s.fought += DT / PACE;
        if (holder !== null) s.held[holder] += DT / PACE;
      },
      result: () => ({ won: game.won, score: [points(game.score[0]), points(game.score[1])], seconds: match.time / PACE, broke, stays }),
    };
  },
  lines(all) {
    if (!all.length) return [];
    const played = all.filter((m) => m.won !== 'draw');
    const stays = all.flatMap((m) => m.stays);
    const time = sum(stays.map((s) => s.seconds));
    const fought = sum(stays.map((s) => s.fought));
    const long = all.filter((m) => m.seconds >= LENGTH[0] && m.seconds <= LENGTH[1] + 1);
    // The match may end just after the ring has moved, and nobody can be there by then.
    const whole = stays.filter((s) => s.seconds > HILL.stays / PACE - 1);
    const seen = (s: Stay): boolean => s.fought + s.held[0] + s.held[1] > 0;
    return [
      { name: 'blue wins', value: `${share(played.filter((m) => m.won === 0).length, played.length)}, and ${all.length - played.length} drawn`, aim: '45% to 55%' },
      { name: 'in good time', value: `${share(long.length, all.length)}, and ${percent(all.filter((m) => m.seconds < LENGTH[0]).length / all.length)} were shorter`, aim: 'all take 3:00 to 5:00' },
      { name: 'fought over', value: `${percent(fought / time)} of the time, ${spread(all.map((m) => (100 * sum(m.stays.map((s) => s.fought))) / m.seconds), (n) => `${n.toFixed()}%`)}`, aim: '20% to 50%' },
      { name: 'nobody in it', value: `${percent(1 - (fought + sum(stays.map((s) => s.held[0] + s.held[1]))) / time)} of the time` },
      { name: 'somebody came', value: `${share(whole.filter(seen).length, whole.length)} of the times that it stayed`, aim: 'always' },
      { name: 'points', value: `${mean(all.map((m) => Math.max(...m.score))).toFixed()} to ${mean(all.map((m) => Math.min(...m.score))).toFixed()}, and ${share(all.filter((m) => Math.max(...m.score) >= HILL.goal).length, all.length)} reach the goal` },
      { name: 'vehicles broken', value: `${mean(all.map((m) => m.broke)).toFixed(1)} a match` },
      ...[...new Set(whole.map((s) => s.place))].sort((a, b) => a - b).map((p) => {
        const own = whole.filter((s) => s.place === p);
        const sec = (n: (s: Stay) => number): string => mean(own.map(n)).toFixed(1);
        return { name: p ? `  place ${p}` : '  the middle', value: `${share(own.filter(seen).length, own.length)} visited, ${sec((s) => s.held[s.near])} s for the nearer team, ${sec((s) => s.held[1 - s.near])} s for the other, ${sec((s) => s.fought)} s fought over` };
      }),
    ];
  },
};
