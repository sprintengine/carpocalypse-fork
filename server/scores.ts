/** Keeps how every race on the server ended. It runs on the database of Cloudflare and on the one that comes with Node, which both speak SQLite. */
import { ENOUGH, sameAs, type Line, type Outcome, type Query, type Rank } from '../src/net/score';

export type Value = string | number | null;
/** Runs one statement and gives back its rows. */
export type Run = (sql: string, ...values: Value[]) => Record<string, unknown>[];

const DAY = 86_400_000;
/** How long a leaderboard is, and how many races of one person their page gets. */
const LONGEST = 100;
const RACES = 5000;

const TABLES = [
  // Every race of every person.
  'CREATE TABLE IF NOT EXISTS races (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT NOT NULL, name TEXT NOT NULL, mode TEXT NOT NULL, map TEXT NOT NULL, kind TEXT NOT NULL, place INTEGER NOT NULL, grid INTEGER NOT NULL, won INTEGER NOT NULL, time REAL)',
  'CREATE INDEX IF NOT EXISTS races_who ON races (who, at)',
  'CREATE INDEX IF NOT EXISTS races_map ON races (mode, map, at)',
  // Bots fill every grid, so there is only one row a day for each of them on each map.
  'CREATE TABLE IF NOT EXISTS bots (name TEXT NOT NULL, mode TEXT NOT NULL, map TEXT NOT NULL, at INTEGER NOT NULL, n INTEGER NOT NULL, place INTEGER NOT NULL, grid INTEGER NOT NULL, wins INTEGER NOT NULL, time REAL, PRIMARY KEY (name, mode, map, at)) WITHOUT ROWID',
  // A race that comes twice, because the answer to the first time got lost, counts once.
  'CREATE TABLE IF NOT EXISTS ends (id TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID',
];

export class Scores {
  constructor(private readonly run: Run) {
    for (const sql of TABLES) run(sql);
  }

  save({ id, mode, map, of, scores }: Outcome, now: number): void {
    this.run('DELETE FROM ends WHERE at < ?', now - DAY);
    if (!this.run('INSERT INTO ends (id, at) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING id', id, now).length) return;
    for (const { name, bot, kind, place, won, time } of scores) {
      if (!bot) this.run('INSERT INTO races (at, who, name, mode, map, kind, place, grid, won, time) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', now, sameAs(name), name, mode, map, kind, place, of, Number(won), time);
      else {
        // `min` of two values is null when one of them is.
        this.run(`INSERT INTO bots (name, mode, map, at, n, place, grid, wins, time) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)
          ON CONFLICT DO UPDATE SET n = n + 1, place = place + excluded.place, grid = excluded.grid, wins = wins + excluded.wins, time = coalesce(min(time, excluded.time), time, excluded.time)`,
        name, mode, map, now - (now % DAY), place, of, Number(won), time);
      }
    }
  }

  answer(q: Query, now: number): { name: string; lines: Line[] } | { ranks: Rank[] } {
    return q.name ? this.about(q) : { ranks: this.board(q, now) };
  }

  /** All the races of one of them, the newest one first. */
  private about({ name, bots }: Query): { name: string; lines: Line[] } {
    const rows = bots
      ? this.run(`SELECT name, at, mode, map, '' AS kind, n, place, grid AS "of", wins, time FROM bots WHERE name = ? ORDER BY at DESC LIMIT ${RACES}`, name)
      : this.run(`SELECT name, at, mode, map, kind, 1 AS n, place, grid AS "of", won AS wins, time FROM races WHERE who = ? ORDER BY at DESC, id DESC LIMIT ${RACES}`, sameAs(name));
    return { name: String(rows[0]?.name ?? name), lines: rows.map(({ name: _, ...line }) => line as unknown as Line) };
  }

  private board({ order, mode, map, kind, days }: Query, now: number): Rank[] {
    const timed = order === 'time';
    // Times on two maps have nothing to do with each other.
    if (timed && !(mode && map)) return [];
    const values: Value[] = [];
    const half = (bots: boolean): string => {
      const where: string[] = [];
      const only = (sql: string, value: Value): void => {
        where.push(sql);
        values.push(value);
      };
      if (mode) only('mode = ?', mode);
      if (map) only('map = ?', map);
      if (kind) only('kind = ?', kind);
      // The day of a bot counts from its beginning.
      if (days) only('at >= ?', now - days * DAY - (bots ? now % DAY : 0));
      if (timed) where.push('time IS NOT NULL');
      const [table, n, wins, who] = bots ? ['bots', 'sum(n)', 'sum(wins)', 'name'] : ['races', 'count(*)', 'sum(won)', 'who'];
      // With one `min` or `max` in a question, SQLite takes the other columns from the row where it found that: the fastest race, or the newest one with the name as they spell it now.
      return `SELECT name, ${Number(bots)} AS bot, ${bots ? "''" : 'kind'} AS kind, ${timed ? 'at, min(time) AS time' : 'max(at) AS at, NULL AS time'}, ${n} AS n, sum(place) AS place, ${wins} AS wins
        FROM ${table} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} GROUP BY ${who} ${order === 'rate' ? `HAVING ${n} >= ${ENOUGH}` : ''}`;
    };
    // Nobody knows what a bot drove, so with a vehicle there are only people.
    const all = kind ? half(false) : `${half(false)} UNION ALL ${half(true)}`;
    const by = { time: 'time, at', rate: '1.0 * wins / n DESC, n DESC', wins: 'wins DESC, n, place' }[order];
    return this.run(`SELECT * FROM (${all}) ORDER BY ${by} LIMIT ${LONGEST}`, ...values) as unknown as Rank[];
  }
}
