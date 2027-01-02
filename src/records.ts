/** What this player has done, which only their own browser keeps, and the sums behind every page of somebody's races. */
import { TIMED, type Line } from './net/score';

const KEY = 'races';
/** How many races a browser remembers. Older ones go. */
const MOST = 1000;
/** A graph of wins or places always looks at this many races in a row, because a single one only says yes or no. */
export const LAST = 10;

type Store = Pick<Storage, 'getItem' | 'setItem'>;
/** One race as it is kept: short, because there are many of them. */
type Short = [at: number, mode: string, map: string, kind: string, place: number, of: number, won: number, time: number | null];
const isShort = (s: unknown): s is Short => Array.isArray(s) && s.length === 8 && [0, 4, 5, 6].every((i) => Number.isFinite(s[i])) && [1, 2, 3].every((i) => typeof s[i] === 'string') && (s[7] === null || Number.isFinite(s[7]));

function kept(store: Store): Short[] {
  try {
    const all = JSON.parse(store.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(all) ? all.filter(isShort) : [];
  } catch {
    return [];
  }
}
export function keepRace(l: Omit<Line, 'n'>, store: Store = localStorage): void {
  const { at, mode, map, kind, place, of, wins, time } = l;
  store.setItem(KEY, JSON.stringify([...kept(store), [at, mode, map, kind, place, of, wins, time === null ? null : Math.round(time * 1000) / 1000] satisfies Short].slice(-MOST)));
}
/** The newest race first. */
export const ownRaces = (store: Store = localStorage): Line[] =>
  kept(store).map(([at, mode, map, kind, place, of, wins, time]) => ({ at, mode, map, kind, n: 1, place, of, wins, time })).reverse();

/** What people can narrow a page down to. An empty word or a zero is everything. */
export interface Filter { mode: string; map: string; kind: string; days: number }
export const only = (lines: readonly Line[], f: Filter, now: number): Line[] =>
  lines.filter((l) => (!f.mode || l.mode === f.mode) && (!f.map || l.map === f.map) && (!f.kind || l.kind === f.kind) && (!f.days || l.at >= now - f.days * 86_400_000));

export interface Sum { n: number; wins: number; rate: number; /** The place that they get on average. */ place: number; best: number | null }
export function sum(lines: readonly Line[]): Sum {
  const n = lines.reduce((a, l) => a + l.n, 0);
  const wins = lines.reduce((a, l) => a + l.wins, 0);
  const times = lines.flatMap((l) => (l.time === null ? [] : [l.time]));
  return { n, wins, rate: n ? wins / n : 0, place: n ? lines.reduce((a, l) => a + l.place, 0) / n : 0, best: times.length ? Math.min(...times) : null };
}
/** Everything that has the same key together, with the most races first. */
export function groups(lines: readonly Line[], key: (l: Line) => string): { lines: Line[]; sum: Sum }[] {
  const all = new Map<string, Line[]>();
  for (const l of lines) all.set(key(l), [...(all.get(key(l)) ?? []), l]);
  return [...all.values()].map((some) => ({ lines: some, sum: sum(some) })).sort((a, b) => b.sum.n - a.sum.n);
}

export const METRICS = ['rate', 'place', 'time'] as const;
export type Metric = (typeof METRICS)[number];
/** A point of a graph: where the line is, and what this one race was. */
export interface Point { line: Line; y: number; own: number }
/** What a bot did on all maps in one day is a single point of its graph. */
export function daily(lines: readonly Line[]): Line[] {
  const days = new Map<number, Line>();
  for (const l of lines) {
    const d = days.get(l.at);
    days.set(l.at, d ? { ...d, n: d.n + l.n, place: d.place + l.place, wins: d.wins + l.wins } : l);
  }
  return [...days.values()];
}
/** The graph of these races, which come with the newest one first. */
export function curve(lines: readonly Line[], metric: Metric): Point[] {
  const old = [...lines].reverse();
  if (metric === 'time') {
    let best = Infinity;
    return old.flatMap((line) => (line.time === null ? [] : [{ line, own: line.time, y: (best = Math.min(best, line.time)) }]));
  }
  const of = (some: readonly Line[]): number => sum(some)[metric];
  return old.map((line, i) => ({ line, own: of([line]), y: of(old.slice(Math.max(0, i + 1 - LAST), i + 1)) }));
}
/** The map on which they have the most times, for whoever wants to see times and has not picked one. */
export function favourite(lines: readonly Line[]): Pick<Line, 'mode' | 'map'> | null {
  return groups(lines.filter((l) => TIMED.includes(l.mode) && l.time !== null), (l) => `${l.mode} ${l.map}`)[0]?.lines[0] ?? null;
}
