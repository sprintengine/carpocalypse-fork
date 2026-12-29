import { ADDONS_OF, SLOTS, type Addon, type Slot } from '../src/sim/addons';
import { KINDS } from '../src/sim/vehicle';
import type { Match } from './play';
import { mean } from './stats';

type Entry = Match['grid'][number];
/** Fewer races than this with an add-on say nothing about it. */
const FEW = 8;

/** How many places better somebody does with `on` than with nothing in that slot, and how far off that may be. Good is above zero. */
function against(all: readonly Entry[], slot: Slot, on: Addon): { more: number; off: number } | null {
  const [mine, bare] = [all.filter((e) => e.fit[slot] === on), all.filter((e) => !e.fit[slot])].map((l) => l.map((e) => e.place));
  if (mine.length < FEW || bare.length < FEW) return null;
  const wide = (l: number[]): number => mean(l.map((p) => (p - mean(l)) ** 2)) / l.length;
  return { more: mean(bare) - mean(mine), off: 1.96 * Math.sqrt(wide(mine) + wide(bare)) };
}

/** What every add-on is worth, in places. What a bot does on that map anyway is taken off first, so only the lots count. */
export function worth(matches: readonly Match[]): string {
  const usual = new Map<string, number[]>();
  const key = (m: Match, e: Entry): string => `${m.job.map} ${e.name} ${e.heavy}`;
  for (const m of matches) for (const e of m.grid) usual.set(key(m, e), [...(usual.get(key(m, e)) ?? []), e.place]);
  const maps = [...new Set(matches.map((m) => m.job.map))];
  const entries = matches.flatMap((m) => m.grid.map((e) => ({ ...e, map: m.job.map, place: e.place - mean(usual.get(key(m, e))!) })));
  const cell = (list: readonly Entry[], slot: Slot, on: Addon): string => {
    const w = against(list, slot, on);
    return w ? `${w.more > 0 ? '+' : ''}${w.more.toFixed(1)}`.padStart(9) : '-'.padStart(9);
  };
  const rows = SLOTS.flatMap((slot) => (ADDONS_OF[slot] as readonly Addon[]).map((on) => {
    const w = against(entries, slot, on);
    return `  ${on.padEnd(11)}${w ? `${w.more > 0 ? '+' : ''}${w.more.toFixed(2)} ±${w.off.toFixed(2)}`.padEnd(14) : '-'.padEnd(14)}${maps.map((map) => cell(entries.filter((e) => e.map === map), slot, on)).join('')} |${KINDS.map((k) => cell(entries.filter((e) => e.kind === k), slot, on)).join('')}`;
  }));
  return [`places won against an empty slot, in ${matches.length} matches`, `  ${''.padEnd(25)}${[...maps, '', ...KINDS].map((n) => (n ? n.slice(0, 8).padStart(9) : ' |')).join('')}`, ...rows].join('\n');
}
