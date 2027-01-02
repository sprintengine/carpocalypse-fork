/** Where this server writes down how its races end: in a file beside it, or with Cloudflare, which keeps that for it. */
import { DatabaseSync } from 'node:sqlite';
import { queryFrom, type Outcome } from '../src/net/score';
import { Scores } from './scores';

export interface Book {
  save: (o: Outcome) => void;
  /** Answers a page, or is null where somebody else does that. */
  answer: ((p: URLSearchParams) => unknown) | null;
}

/** How often it tries to tell Cloudflare, and how long it waits in between, in milliseconds. */
const TRIES = 4;
const PAUSE = 2000;

async function post(to: string, body: string): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(to, { method: 'POST', body, headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10_000) });
      if (r.ok) return;
      throw new Error(`It said ${r.status}`);
    } catch (e) {
      // A race is not worth more than that, and the game goes on without it.
      if (i === TRIES) return console.error('The end of a race got lost', e);
      await new Promise((done) => setTimeout(done, PAUSE * i));
    }
  }
}

/** `place` is a file, or an address that begins with http. */
export function openBook(place: string): Book {
  if (/^https?:/.test(place)) return { save: (o) => void post(place, JSON.stringify(o)), answer: null };
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(place);
  } catch {
    console.error(`Nothing can be written to ${place}, so the leaderboards are gone when the server stops`);
    db = new DatabaseSync(':memory:');
  }
  const scores = new Scores((sql, ...values) => db.prepare(sql).all(...values));
  const save = (o: Outcome): void => {
    try {
      // All of it at once, because every write on its own would wait for the disk.
      db.exec('BEGIN');
      scores.save(o, Date.now());
      db.exec('COMMIT');
    } catch (e) {
      if (db.isTransaction) db.exec('ROLLBACK');
      // A full disk must not take the race down with it.
      console.error('The end of a race got lost', e);
    }
  };
  return { save, answer: (p) => scores.answer(queryFrom(p), Date.now()) };
}
