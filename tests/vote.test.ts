import { beforeAll, expect, test, vi } from 'vitest';
import { anything, choicesAfter, winner } from '../src/net/ballot';
import { Room } from '../src/net/room';
import type { Ask, Tell } from '../src/net/wire';
import { MAP_IDS, mapAfter, mapsFor, MODES, modesOf } from '../src/sim/maps';
import { rng } from '../src/sim/noise';
import { initPhysics, type Race } from '../src/sim/race';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

/** People in a room on a clock that the test moves, whose first race has just begun. */
function race(n: number, open = true) {
  let now = 1000;
  const room = new Room(open ? '*ABCDEF' : 'TEST', 'canyon', () => now, 'carnage', open);
  const enter = (name: string) => {
    const told: Tell[] = [];
    const send = (d: string | Uint8Array): void => void (typeof d === 'string' && told.push(JSON.parse(d) as Tell));
    const token = room.join(send, 'jeep', undefined, () => name)!;
    return { token, send, ask: (a: Ask) => room.hear(token, a), room: () => told.filter((m) => m.t === 'room').at(-1)!, starts: () => told.filter((m) => m.t === 'start') };
  };
  const people = Array.from({ length: n }, (_, i) => enter(`t${i}`));
  people[0].ask({ t: 'go' });
  for (const p of people) p.ask({ t: 'ready' });
  // A party can still change its mind for a moment.
  now += 5000;
  room.tick();
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 0.05) {
      now += 50;
      room.tick();
    }
  };
  const on = (): Race => room['race']!;
  const finish = (): void => on().racers.slice(0, n).forEach((r) => (r.finishedAt = on().time));
  return { room, people, enter, run, on, finish };
}

test('every choice is a game on a map that suits it, and no two are the same', () => {
  expect(MODES).toEqual(expect.arrayContaining(['race', 'flags', 'infected']));
  expect(MODES).not.toContain('test');
  for (const map of MAP_IDS) for (const mode of modesOf(map)) for (let seed = 1; seed < 20; seed++) {
    const all = choicesAfter({ mode, map }, rng(seed));
    expect(all).toHaveLength(4);
    expect(all[0]).toEqual({ mode, map: mapAfter(map, mode) });
    for (const c of all) expect(mapsFor(c.mode)).toContain(c.map);
    expect(new Set(all.map((c) => `${c.mode} ${c.map}`)).size).toBe(4);
    // There is always something else to play.
    expect(new Set(all.map((c) => c.mode)).size).toBeGreaterThan(2);
    const any = anything(rng(seed));
    expect(mapsFor(any.mode)).toContain(any.map);
  }
});

test('most votes win, a draw goes to one of those who lead, and without votes the first one stays', () => {
  const all = choicesAfter({ mode: 'race', map: 'canyon' }, rng(1));
  expect(winner(all, [2, 1, 2, -1])).toBe(2);
  expect(winner(all, [-1, -1])).toBe(0);
  const drawn = new Set(Array.from({ length: 60 }, (_, i) => winner(all, [1, 3, -1], rng(i + 1))));
  expect([...drawn].sort()).toEqual([1, 3]);
});

test('everybody in the room votes, and the next game is the one that won', () => {
  const { room, people: [a, b, c], run, finish, on } = race(3);
  const { choices } = a.room().ballot!;
  // Whoever is still driving cannot vote.
  a.ask({ t: 'vote', n: 1 });
  expect(a.room().ballot!.votes).toEqual([-1, -1, -1]);
  on().racers[0].finishedAt = on().time;
  a.ask({ t: 'vote', n: 1 });
  expect(b.room().ballot).toMatchObject({ votes: [1, -1, -1], chosen: null });
  finish();
  run(5.1);
  // The vote goes on after the race has ended.
  expect(a.room()).toMatchObject({ racing: false, left: 40_000, ballot: { choices, votes: [1, -1, -1], chosen: null } });
  b.ask({ t: 'vote', n: 2 });
  b.ask({ t: 'vote', n: 1 });
  c.ask({ t: 'vote', n: 2 });
  for (const n of [4, -1, 0.5, 'length', null]) c.ask({ t: 'vote', n } as unknown as Ask);
  expect(a.room().ballot).toMatchObject({ votes: [1, 1, 2], chosen: null });
  run(3.2);
  // All of them have voted, so nobody has to wait any longer than the map takes.
  expect(c.room()).toMatchObject({ ballot: { chosen: 1 }, ...choices[1] });
  expect(c.room().left).toBeGreaterThan(9_000);
  expect(c.room().left).toBeLessThanOrEqual(10_000);
  c.ask({ t: 'vote', n: 2 });
  expect(c.room().ballot!.votes).toEqual([1, 1, 2]);
  run(10.2);
  expect(a.starts().at(-1)).toMatchObject(choices[1]);
  expect(on().mode).toBe(choices[1].mode);
  // The next vote is a new one.
  expect(a.room().ballot).toMatchObject({ votes: [-1, -1, -1], chosen: null });
  room.close();
});

test('the vote ends ten seconds before the next game, whoever has not voted by then', () => {
  const { room, people: [a, b], run, finish } = race(2);
  finish();
  run(5.1);
  a.ask({ t: 'vote', n: 3 });
  run(29.5);
  expect(a.room().ballot!.chosen).toBeNull();
  run(1);
  expect(b.room()).toMatchObject({ ballot: { chosen: 3 }, map: a.room().ballot!.choices[3].map });
  expect(b.room().left).toBeGreaterThan(8_000);
  room.close();
});

test('when everybody is ready the game that leads starts at once', () => {
  const { room, people: [a, b], run, finish } = race(2);
  finish();
  run(5.1);
  const { choices } = a.room().ballot!;
  a.ask({ t: 'vote', n: 2 });
  for (const p of [a, b]) p.ask({ t: 'ready' });
  run(0.1);
  expect(b.starts().at(-1)).toMatchObject(choices[2]);
  room.close();
});

test('a room that waits for somebody to touch something goes on after a vote', () => {
  const { room, people: [a], run, finish } = race(1);
  finish();
  run(5.1);
  for (let i = 0; i < 2; i++) {
    run(41);
    finish();
    run(5.2);
  }
  expect(a.room().left).toBeNull();
  const { choices } = a.room().ballot!;
  a.ask({ t: 'vote', n: 1 });
  expect(a.room().left).toBe(20_000);
  run(14);
  expect(a.starts().at(-1)).toMatchObject(choices[1]);
  room.close();
});

test('friends can still pick something else by hand, which ends their vote, and nothing starts before they are ready', () => {
  const { room, people: [a, b], run, finish } = race(2, false);
  finish();
  run(5.1);
  a.ask({ t: 'vote', n: 1 });
  expect(a.room().ballot!.chosen).toBeNull();
  expect(a.room().left).toBeGreaterThan(34_000);
  b.ask({ t: 'swap', n: 0, map: 'dunes', mode: 'infected' });
  expect(a.room()).toMatchObject({ map: 'dunes', mode: 'infected', left: null, ballot: null });
  run(120);
  expect(a.starts()).toHaveLength(1);
  for (const p of [a, b]) p.ask({ t: 'ready' });
  run(5.1);
  expect(a.starts().at(-1)).toMatchObject({ map: 'dunes', mode: 'infected' });
  room.close();
});

test('the vote of a party ends when all are ready, and the game that leads starts', () => {
  const { room, people: [a, b], run, finish } = race(2, false);
  finish();
  run(5.1);
  const { choices } = a.room().ballot!;
  a.ask({ t: 'vote', n: 2 });
  for (const p of [a, b]) p.ask({ t: 'ready' });
  expect(b.room()).toMatchObject({ left: 5000, ballot: { chosen: 2 } });
  run(5.1);
  expect(b.starts().at(-1)).toMatchObject(choices[2]);
  room.close();
});

test('whoever comes during the vote takes part, and the vote of whoever leaves is gone', () => {
  const { room, people: [a, b], enter, run, finish } = race(2);
  finish();
  run(5.1);
  b.ask({ t: 'vote', n: 1 });
  const c = enter('late');
  expect(c.room().ballot).toMatchObject({ votes: [-1, 1, -1] });
  c.ask({ t: 'vote', n: 2 });
  b.ask({ t: 'leave' });
  expect(a.room().ballot).toMatchObject({ votes: [-1, 2] });
  a.ask({ t: 'vote', n: 2 });
  run(3.2);
  expect(a.room().ballot!.chosen).toBe(2);
  room.close();
});
