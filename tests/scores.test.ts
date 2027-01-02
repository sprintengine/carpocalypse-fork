import { DatabaseSync } from 'node:sqlite';
import { beforeAll, expect, test, vi } from 'vitest';
import { Scores } from '../server/scores';
import { Room } from '../src/net/room';
import { addressOf, queryFrom, type Line, type Outcome, type Query, type Rank, type Score } from '../src/net/score';
import { isNamed } from '../src/net/tally';
import { CAST } from '../src/sim/cast';
import { initPhysics, type Race } from '../src/sim/race';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

const DAY = 86_400_000;
const NOW = 20_000 * DAY + 5 * 3_600_000;
function open(): { save: (o: Outcome, at?: number) => void; ranks: (q: string, now?: number) => Rank[]; lines: (q: string) => { name: string; lines: Line[] } } {
  const db = new DatabaseSync(':memory:');
  const scores = new Scores((sql, ...values) => db.prepare(sql).all(...values));
  const ask = (q: string, now = NOW): unknown => scores.answer(queryFrom(new URLSearchParams(q)), now);
  return { save: (o, at = NOW) => scores.save(o, at), ranks: (q, now) => (ask(q, now) as { ranks: Rank[] }).ranks, lines: (q) => ask(q) as { name: string; lines: Line[] } };
}
const score = (name: string, place: number, time: number | null, more: Partial<Score> = {}): Score => ({ name, bot: false, kind: 'jeep', place, won: place === 1, time, ...more });
const race = (...scores: Score[]): Outcome => ({ id: crypto.randomUUID(), mode: 'race', map: 'canyon', of: 20, scores });

test('the most wins lead, and capitals do not make somebody else of anybody', () => {
  const { save, ranks } = open();
  save(race(score('Max', 1, 100), score('Ann', 2, 101)), NOW - 2000);
  save(race(score('MAX', 1, 99, { kind: 'bike' }), score('Ann', 2, 98)), NOW - 1000);
  save(race(score('Ann', 1, 97)));
  expect(ranks('order=wins').map((r) => [r.name, r.n, r.wins, r.place])).toEqual([['MAX', 2, 2, 2], ['Ann', 3, 1, 5]]);
  expect(ranks('order=wins&kind=jeep').map((r) => [r.name, r.n])).toEqual([['Max', 1], ['Ann', 3]]);
  expect(ranks('order=wins&map=jungle')).toEqual([]);
});

test('a best time comes with the race in which it was driven, and only on one map', () => {
  const { save, ranks } = open();
  save(race(score('Max', 3, 90, { kind: 'bike' })), NOW - 3 * DAY);
  save(race(score('Max', 1, 95), score('Ann', 2, 92), score('Late', 3, null)));
  expect(ranks('order=time&mode=race&map=canyon').map((r) => [r.name, r.time, r.kind, r.at])).toEqual([['Max', 90, 'bike', NOW - 3 * DAY], ['Ann', 92, 'jeep', NOW]]);
  expect(ranks('order=time')).toEqual([]);
});

test('one lucky race does not lead the win rates, and old races go out of sight', () => {
  const { save, ranks } = open();
  save(race(score('Lucky', 1, 90)));
  for (let i = 0; i < 6; i++) save(race(score('Max', i < 3 ? 1 : 4, 90)), NOW - 10 * DAY);
  expect(ranks('order=rate').map((r) => r.name)).toEqual(['Max']);
  expect(ranks('order=rate&days=7')).toEqual([]);
  expect(ranks('order=wins&days=7').map((r) => r.name)).toEqual(['Lucky']);
});

test('a bot has one line a day on each map, with its best time', () => {
  const { save, ranks, lines } = open();
  const bot = (place: number, time: number | null): Outcome => race(score('Turbo Tina', place, time, { bot: true, kind: '' }));
  save(bot(1, null), NOW - DAY);
  save(bot(2, 100));
  save(bot(1, 95));
  save(bot(3, null));
  expect(lines('name=Turbo Tina&bots=1').lines.map((l) => [l.at, l.n, l.place, l.wins, l.time])).toEqual([[NOW - (NOW % DAY), 3, 6, 1, 95], [NOW - (NOW % DAY) - DAY, 1, 1, 1, null]]);
  expect(ranks('order=wins')).toMatchObject([{ name: 'Turbo Tina', bot: 1, n: 4, wins: 2 }]);
});

test('people and bots share one leaderboard, but a bot has no vehicle to ask for', () => {
  const { save, ranks } = open();
  for (let i = 0; i < 5; i++) save(race(score('Turbo Tina', i < 3 ? 1 : 2, 95, { bot: true, kind: '' }), score('Max', i < 3 ? 2 : 1, i < 3 ? 96 : 94), score('Ann', 3, 99)));
  for (const q of ['order=wins', 'order=wins&days=7&mode=race&map=canyon', 'order=rate']) expect(ranks(q).map((r) => [r.name, r.bot]), q).toEqual([['Turbo Tina', 1], ['Max', 0], ['Ann', 0]]);
  expect(ranks('order=time&mode=race&map=canyon').map((r) => [r.name, r.time])).toEqual([['Max', 94], ['Turbo Tina', 95], ['Ann', 99]]);
  expect(ranks('order=wins&kind=jeep').map((r) => r.name)).toEqual(['Max', 'Ann']);
});

test('whatever somebody asks for does no harm, and the same question has one address', () => {
  const { save, ranks, lines } = open();
  save(race(score('Max', 1, 100)));
  expect(ranks("order=wins&map=x' OR 1=1 --")).toHaveLength(1);
  expect(lines("name=x' OR 1=1 --").lines).toEqual([]);
  expect(lines('name=max')).toMatchObject({ name: 'Max', lines: [{ n: 1, kind: 'jeep', of: 20, time: 100 }] });
  const at = (q: string): string => addressOf(queryFrom(new URLSearchParams(q)));
  expect(at('junk=1&days=8&order=nope&map=canyon')).toBe(at('map=canyon&order=wins'));
  const q: Query = { name: '', bots: false, order: 'time', mode: 'race', map: 'canyon', kind: 'bike', days: 30 };
  expect(queryFrom(new URL(addressOf(q), 'http://x').searchParams)).toEqual(q);
});

test('nobody is on a leaderboard without a name of their own', () => {
  for (const name of ['', 'You', 'Someone', CAST[0].name, CAST[6].name.toUpperCase()]) expect(isNamed(name), name).toBe(false);
  expect(isNamed('Max')).toBe(true);
});

/** A room with these people in it, in the middle of their first race. */
function start(names: string[]): { room: Room; got: Outcome[]; race: Race; run: (ms: number, speaks?: number[]) => void; leave: (i: number) => void } {
  let now = 1000;
  const got: Outcome[] = [];
  const room = new Room('TEST', 'canyon', () => now);
  room.onScore = (o) => got.push(o);
  const tokens = names.map((name, i) => room.join(() => {}, 'jeep', undefined, () => `t${i}`, name)!);
  for (const t of tokens) room.hear(t, { t: 'ready' });
  const inside = room as unknown as { race: Race; players: { heardAt: number; token: string }[] };
  const run = (ms: number, speaks = names.map((_, i) => i)): void => {
    for (const end = now + ms; now < end;) {
      now += 50;
      for (const i of speaks) for (const p of inside.players) if (p.token === `t${i}`) p.heardAt = now;
      room.tick();
    }
  };
  run(7000);
  return { room, got, race: inside.race, run, leave: (i) => room.hear(tokens[i], { t: 'leave' }) };
}
const through = (race: Race, id: number): void => void Object.assign(race.racers[id], { finishedAt: race.time, progress: race.goal + 1 });

test('a room writes down everybody at the end of a race, but nobody without a name', () => {
  const { got, race, run, room } = start(['Max', '']);
  through(race, 0);
  run(200);
  through(race, 1);
  run(8000);
  expect(got).toHaveLength(1);
  const [{ mode, map, of, scores }] = got;
  expect([mode, map, of]).toEqual(['race', 'canyon', 20]);
  expect(scores.filter((s) => !s.bot)).toMatchObject([{ name: 'Max', kind: 'jeep', place: 1, won: true }]);
  expect(scores.filter((s) => s.bot)).toHaveLength(18);
  expect(scores.filter((s) => s.won)).toHaveLength(1);
  room.close();
});

test('whoever leaves after the finish still counts, and whoever leaves before it does not', () => {
  const { got, race, run, leave, room } = start(['Max', 'Ann', 'Bob']);
  through(race, 0);
  run(200);
  leave(0);
  leave(1);
  run(200);
  through(race, 2);
  run(8000);
  expect(got[0].scores.filter((s) => !s.bot).map((s) => s.name)).toEqual(['Max', 'Bob']);
  room.close();
});

test('a race that everybody has left is not written down, nor what a bot drove for somebody who is gone', () => {
  const left = start(['Max']);
  left.leave(0);
  left.run(1000);
  expect(left.got).toEqual([]);
  left.room.close();
  const quiet = start(['Max', 'Ann']);
  quiet.run(5000, [0]);
  through(quiet.race, 1);
  quiet.run(200, [0]);
  through(quiet.race, 0);
  quiet.run(8000, [0]);
  expect(quiet.got[0].scores.filter((s) => !s.bot).map((s) => s.name)).toEqual(['Max']);
  quiet.room.close();
});

test('a race that arrives twice counts once', () => {
  const { save, ranks } = open();
  const o = race(score('Max', 1, 100), score('Turbo Tina', 2, 101, { bot: true, kind: '' }));
  save(o);
  save(o, NOW + 5000);
  expect(ranks('order=wins').map((r) => r.n)).toEqual([1, 1]);
});

test('whoever still drives when a convoy is decided has lost, and the bots as well', () => {
  let now = 1000;
  const got: Outcome[] = [];
  const room = new Room('TEST', 'snowpark', () => now, undefined, false, undefined, 'convoy');
  room.onScore = (o) => got.push(o);
  const token = room.join(() => {}, 'jeep', undefined, () => 't', 'Max')!;
  room.hear(token, { t: 'ready' });
  const inside = room as unknown as { race: Race; players: { id: number; heardAt: number }[] };
  const run = (ms: number): void => {
    for (const end = now + ms; now < end && !got.length;) {
      now += 50;
      inside.players[0].heardAt = now;
      room.tick();
    }
  };
  run(7000);
  const { race: on, players } = inside;
  // Every other crew is down, and Max stands still.
  const sides = on.crew!.side;
  const mine = sides[players[0].id];
  for (const r of on.racers) if (sides[r.id] !== mine) through(on, r.id);
  run(40_000);
  expect(on.rules?.over).toBe(true);
  expect(got[0].scores).toHaveLength(on.racers.length);
  expect(got[0].scores.find((s) => !s.bot)).toMatchObject({ name: 'Max', won: false });
  // Only one crew wins, and all of it.
  expect(got[0].scores.filter((s) => s.won)).toHaveLength(on.racers.filter((r) => sides[r.id] === 0).length);
  room.close();
});
