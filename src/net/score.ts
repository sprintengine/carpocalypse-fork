/** What is kept of every race on the server, and how a page asks for it. The server, Cloudflare and the page all use this, so nothing of the game itself belongs in here. */

/** How one of them did. A bot has no vehicle here, because nobody compares them by that. */
export interface Score {
  name: string;
  bot: boolean;
  kind: string;
  place: number;
  won: boolean;
  /** In seconds as people see them, or null where a time says nothing. */
  time: number | null;
}
/** The end of a race. */
export interface Outcome { mode: string; map: string; /** How many were in it. */ of: number; scores: Score[] }

/** One race of a person, or everything that a bot did on a map in one day. `n` is the number of races, and `place` the sum of their places. */
export interface Line { at: number; mode: string; map: string; kind: string; n: number; place: number; of: number; wins: number; time: number | null }
/** Somebody on a leaderboard. People and bots share it. */
export interface Rank { name: string; /** 1 for a bot. */ bot: number; at: number; kind: string; n: number; place: number; wins: number; time: number | null }

/** Only in these games everybody drives the same way from the start to a finish line, so only there a time can be compared. */
export const TIMED: readonly string[] = ['race', 'hardcore', 'rally'];
/** Whoever has fewer races than this is not on the list of the best win rates, or one lucky race would lead it. */
export const ENOUGH = 5;
/** What a leaderboard can go by. */
export const ORDERS = ['wins', 'rate', 'time'] as const;
export type Order = (typeof ORDERS)[number];
/** How many days back people can look. 0 is everything. */
export const SPANS = [7, 30, 90, 0] as const;

/** What a page asks for: a leaderboard, or with a `name` everything about one of them, who is a bot with `bots`. */
export interface Query { name: string; bots: boolean; order: Order; mode: string; map: string; kind: string; days: number }

const word = (s: string | null): string => (s && /^[a-z]{1,16}$/i.test(s) ? s : '');
export function queryFrom(p: URLSearchParams): Query {
  const order = ORDERS.find((o) => o === p.get('order')) ?? 'wins';
  const days = SPANS.find((d) => String(d) === p.get('days')) ?? 0;
  return { name: (p.get('name') ?? '').slice(0, 40), bots: p.get('bots') === '1', order, mode: word(p.get('mode')), map: word(p.get('map')), kind: word(p.get('kind')), days };
}
/** The same question always has the same address, whatever somebody types there, so that one answer serves everybody who asks it. */
export function addressOf(q: Query): string {
  const p = new URLSearchParams();
  if (q.name) p.set('name', q.name);
  if (q.name && q.bots) p.set('bots', '1');
  // All about one of them is a single answer, and the page picks from that by itself.
  if (!q.name) {
    p.set('order', q.order);
    if (q.mode) p.set('mode', q.mode);
    if (q.map) p.set('map', q.map);
    if (q.kind) p.set('kind', q.kind);
    if (q.days) p.set('days', String(q.days));
  }
  return `${SCORES}?${p}`;
}
export const SCORES = '/api/scores';
/** For so many seconds a browser and Cloudflare keep an answer. */
export const FRESH = 30;

/** Two names are the same when only capitals differ. */
export const sameAs = (name: string): string => name.normalize('NFC').toLowerCase();
