import { CAST } from '../src/sim/cast';
import { KINDS } from '../src/sim/vehicle';
import type { Line } from './check';
import type { Field, Job } from './jobs';
import { CHECKS } from './modes';
import type { Match } from './play';
import { mean, percent, seconds, share, spread } from './stats';

/** A match without a result, because the game threw an error or the worker that had it stopped. */
export interface Broken { job: Job; error: string }
export const isBroken = (m: Match | Broken): m is Broken => 'error' in m;

const CARS: Record<Field, string> = { light: 'bots in light cars only', heavy: 'some bots in the heavy cars of people', addons: 'add-ons by lot' };
/** Below this many matches the numbers say too little to change anything for them. */
const ENOUGH = 200;

export const clock = (s: number): string => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;

/** How often each kind of vehicle wins, with how many of them there are beside it. In a field with heavy cars those also count by themselves. */
function winners(matches: readonly Match[]): Line[] {
  const won = matches.filter((m) => m.winner !== null);
  if (!won.length) return [{ name: 'wins', value: 'nobody won' }];
  const line = (name: string, fits: (v: Match['grid'][number]) => boolean): Line[] => {
    const grid = mean(won.map((m) => m.grid.filter(fits).length / m.grid.length));
    if (!grid) return name.startsWith(' ') || name.startsWith('all') ? [] : [{ name, value: matches.some((m) => m.grid.some(fits)) ? 'only there when nobody won' : 'not on the grid' }];
    return [{ name, value: `${share(won.filter((m) => fits(m.grid[m.winner!])).length, won.length).padEnd(16)} of the wins, ${percent(grid)} of the grid` }];
  };
  return [
    ...KINDS.flatMap((k) => [...line(k, (v) => v.kind === k), ...line(`  heavy ${k}`, (v) => v.kind === k && v.heavy)]),
    ...line('all heavy cars', (v) => v.heavy),
  ];
}

/** The times at the line, in a game that has one. In some, not everybody gets there. */
function finishes(matches: readonly Match[]): Line[] {
  const all = matches.map((m) => m.finishes).filter((f) => f.length);
  if (!all.length) return [];
  const some = matches.some((m) => m.finishes.length < m.grid.length);
  return [
    { name: 'first at the finish', value: spread(all.map((f) => f[0]), clock) },
    { name: 'last at the finish', value: spread(all.map((f) => f.at(-1)!), clock) },
    { name: 'from first to last', value: spread(all.map((f) => f.at(-1)! - f[0]), seconds) },
    ...(some ? [{ name: 'at the finish', value: spread(matches.map((m) => m.finishes.length), (n) => n.toFixed()) }] : []),
  ];
}

/** The table of one mode, map and field. */
export function table(all: readonly (Match | Broken)[]): string {
  const { mode, map, field } = all[0].job;
  const broken = all.filter(isBroken);
  const played = all.filter((m): m is Match => !isBroken(m));
  const ended = played.filter((m) => m.ended);
  const check = CHECKS[mode]!;
  const lines: Line[] = [
    { name: 'matches', value: `${ended.length}${ended.length < ENOUGH ? `, which is too few to tune anything. Use ${ENOUGH}` : ''}` },
    // Nobody may take a number for the whole truth while some matches are missing in it.
    ...played.filter((m) => !m.ended).map((m) => ({ name: 'NEVER ENDED', value: `seed ${m.job.seed} was stopped after ${clock(m.seconds)} and does not count below. Still on the way: ${m.left.join(', ') || 'nobody'}` })),
    ...broken.map((m) => ({ name: 'BROKE', value: `seed ${m.job.seed}: ${m.error}` })),
  ];
  if (ended.length) {
    lines.push({ name: 'length', value: spread(ended.map((m) => m.seconds), clock) }, ...finishes(ended));
    if (ended[0].grid.length < CAST.length) lines.push({ name: 'grid', value: `${ended[0].grid.length} of the ${CAST.length} bots, other ones in every match. The game itself always brings the same` });
    if (check.wins) lines.push({ name: 'a win is', value: check.wins });
    lines.push(...winners(ended), ...check.lines(ended.map((m) => m.own)));
  }
  const wide = Math.max(...lines.map((l) => l.name.length)) + 2;
  return [`${mode} on ${map}, ${CARS[field]}`, ...lines.map((l) => `  ${l.name.padEnd(wide)}${l.value}${l.aim ? `   [wanted: ${l.aim}]` : ''}`)].join('\n');
}
