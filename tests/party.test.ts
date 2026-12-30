import { beforeAll, expect, test, vi } from 'vitest';
import { Hall } from '../src/net/hall';
import type { Send } from '../src/net/room';
import type { Ask, Tell } from '../src/net/wire';
import { initPhysics, type Race } from '../src/sim/race';
import { Friend, HOME, Network, WIFI } from './network';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

/** Friends in one party, on a clock that the test moves. */
function party(n: number) {
  let now = 1000;
  const h = new Hall(() => now, { races: 20 });
  const enter = () => {
    const told: Tell[] = [];
    const send: Send = (d) => void (typeof d === 'string' && told.push(JSON.parse(d) as Tell));
    h.join(send, { t: 'join', kind: 'jeep', code: 'MUM' }, 'home');
    return { send, ask: (...all: Exclude<Ask, { t: 'join' }>[]) => all.forEach((a) => h.hear(send, a)), room: () => told.filter((m) => m.t === 'room').at(-1)!, starts: () => told.flatMap((m) => (m.t === 'start' ? [`${m.mode} ${m.map}`] : [])) };
  };
  const people = Array.from({ length: n }, enter);
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 0.05) {
      now += 50;
      h.tick();
    }
  };
  const race = (): Race | null => h.rooms.get('MUM')?.['race'] ?? null;
  const finish = (): void => {
    for (const r of race()!.racers.slice(0, n)) r.finishedAt = race()!.time;
    run(5.2);
  };
  return { h, people, enter, run, race, finish };
}

test('a party waits until everybody is ready, however long that takes', () => {
  const { people: [a, b, c], run, race } = party(3);
  a.ask({ t: 'go' }, { t: 'ready' });
  b.ask({ t: 'ready' });
  run(300);
  expect(race()).toBeNull();
  expect(c.room()).toMatchObject({ ready: [true, true, false], left: null });
  c.ask({ t: 'ready' });
  expect(a.room().left).toBe(5000);
  // Somebody has seen something and wants to wait after all.
  a.ask({ t: 'ready', on: false });
  expect(b.room()).toMatchObject({ ready: [false, true, true], left: null });
  run(60);
  expect(race()).toBeNull();
  a.ask({ t: 'ready' });
  run(5.1);
  expect(c.starts()).toHaveLength(1);
});

test('a clock of 30 seconds tells a party to hurry, but nothing starts when it runs out', () => {
  const { people: [a, b], run, race, finish } = party(2);
  run(5);
  expect(a.room().clock).toBeNull();
  a.ask({ t: 'ready' });
  expect(b.room()).toMatchObject({ clock: 30_000, left: null });
  run(20);
  // Taking it back does not start the clock again.
  a.ask({ t: 'ready', on: false }, { t: 'ready' });
  expect(b.room().clock).toBeLessThan(10_100);
  run(11);
  expect(b.room()).toMatchObject({ clock: 0, left: null });
  run(60);
  expect(race()).toBeNull();
  b.ask({ t: 'ready' });
  expect(a.room().left).toBe(5000);
  run(4.8);
  expect(race()).toBeNull();
  run(0.3);
  expect(a.room()).toMatchObject({ racing: true, clock: null });
  finish();
  expect(a.room()).toMatchObject({ racing: false, left: null });
  expect(a.room().clock).toBeGreaterThan(29_000);
});

test('whoever is alone does not have to wait', () => {
  const { people: [a], run } = party(1);
  a.ask({ t: 'ready' });
  run(0.1);
  expect(a.starts()).toHaveLength(1);
  expect(a.room().clock).toBeNull();
});

test('whoever comes while the others are ready is waited for as well, and whoever leaves is not', () => {
  const { people: [a, b], enter, run, race } = party(2);
  for (const p of [a, b]) p.ask({ t: 'ready' });
  run(1);
  const c = enter();
  run(30);
  expect(race()).toBeNull();
  expect(a.room()).toMatchObject({ ready: [true, true, false], left: null });
  c.ask({ t: 'leave' });
  run(5.2);
  expect(a.starts()).toHaveLength(1);
});

test('a party waits for somebody whose connection was lost, until it is clear that they are gone', () => {
  const { h, people: [a, b], run, race } = party(2);
  a.ask({ t: 'ready' });
  h.lost(b.send);
  run(15);
  expect(race()).toBeNull();
  run(11);
  expect(race()).not.toBeNull();
});

test('whoever changes the games or the rules is not ready, but the others stay ready', () => {
  const { people: [a, b], run, race } = party(2);
  for (const change of [{ t: 'bots', bots: 'easy' }, { t: 'add', map: 'ember', mode: 'flags' }, { t: 'swap', n: 0, map: 'jungle', mode: 'race' }, { t: 'cut', n: 1 }] as const) {
    for (const p of [a, b]) p.ask({ t: 'ready' });
    b.ask(change);
    run(8);
    expect(race()).toBeNull();
    expect(a.room()).toMatchObject({ ready: [true, false], left: null });
  }
  expect(a.room()).toMatchObject({ bots: 'easy', map: 'jungle', plan: [{ mode: 'race', map: 'jungle' }] });
});

test('the games of a party come in their order, over and over, and nobody votes', () => {
  const { people: [a, b], run, finish } = party(2);
  a.ask({ t: 'swap', n: 0, map: 'jungle', mode: 'race' }, { t: 'add', map: 'ember', mode: 'flags' });
  b.ask({ t: 'add', map: 'canyon', mode: 'race' });
  expect(a.room()).toMatchObject({ turn: 0, plan: [{ mode: 'race', map: 'jungle' }, { mode: 'flags', map: 'ember' }, { mode: 'race', map: 'canyon' }] });
  for (let i = 0; i < 4; i++) {
    for (const p of [a, b]) p.ask({ t: 'ready' });
    run(5.2);
    expect(a.room()).toMatchObject({ racing: true, ballot: null, turn: i % 3 });
    // What is on cannot change any more.
    b.ask({ t: 'cut', n: 0 });
    expect(b.room().plan).toHaveLength(3);
    if (i === 1) {
      a.ask({ t: 'leave' });
      break;
    }
    finish();
    expect(a.room()).toMatchObject({ racing: false, ballot: null, turn: (i + 1) % 3, left: null, ready: [false, false] });
  }
  expect(b.starts()).toEqual(['race jungle', 'flags ember']);
});

test('after the last game of a party the first one comes again', () => {
  const { people: [a], run, finish } = party(1);
  a.ask({ t: 'add', map: 'jungle', mode: 'race' });
  for (let i = 0; i < 3; i++) {
    a.ask({ t: 'ready' });
    run(0.2);
    finish();
  }
  expect(a.starts()).toEqual(['race canyon', 'race jungle', 'race canyon']);
});

test('taking a game out keeps the next one next, and one game always stays', () => {
  const { people: [a], run, finish } = party(1);
  a.ask({ t: 'add', map: 'jungle', mode: 'race' }, { t: 'add', map: 'snowpark', mode: 'race' }, { t: 'ready' });
  run(0.2);
  finish();
  expect(a.room()).toMatchObject({ turn: 1, map: 'jungle' });
  a.ask({ t: 'cut', n: 0 });
  expect(a.room()).toMatchObject({ turn: 0, map: 'jungle', plan: { length: 2 } });
  a.ask({ t: 'cut', n: 0 });
  expect(a.room()).toMatchObject({ turn: 0, map: 'snowpark', plan: { length: 1 } });
  a.ask({ t: 'cut', n: 0 }, { t: 'cut', n: 7 });
  expect(a.room().plan).toEqual([{ mode: 'race', map: 'snowpark' }]);
});

test('nonsense never gets into the games of a party, and there are never more than ten', () => {
  const { people: [a] } = party(1);
  for (const bad of [{ t: 'add' }, { t: 'add', map: 'toString', mode: 'race' }, { t: 'swap', n: 0, map: null }, { t: 'swap', n: 'x', map: 'jungle', mode: 'race' }, { t: 'cut' }]) a.ask(bad as never);
  expect(a.room().plan).toEqual([{ mode: 'race', map: 'canyon' }]);
  for (let i = 0; i < 20; i++) a.ask({ t: 'add', map: 'ember', mode: 'race' });
  expect(a.room().plan).toHaveLength(10);
  expect(a.room().plan[1]).toEqual({ mode: 'flags', map: 'ember' });
});

test('a party finds its games and rules again after an open match, and after the server has restarted', () => {
  const net = new Network();
  const [a, b] = [new Friend(net, HOME), new Friend(net, WIFI)];
  a.link.open();
  net.run(1);
  b.link.open(a.link.lobby!.code);
  net.run(1);
  a.link.add({ map: 'jungle', mode: 'race' });
  a.link.add({ map: 'ember', mode: 'flags' });
  a.link.pickBots('easy');
  net.run(1);
  const own = { plan: [{ mode: 'race', map: 'canyon' }, { mode: 'race', map: 'jungle' }, { mode: 'flags', map: 'ember' }], bots: 'easy' };
  expect(b.link.lobby).toMatchObject(own);
  a.link.find();
  net.run(1);
  expect(b.link.lobby).toMatchObject({ match: expect.any(String) as string, plan: [] });
  b.link.apart();
  net.run(1);
  expect(a.link.lobby).toMatchObject({ match: null, ...own });
  for (const r of net.rooms.values()) r.close();
  net.rooms.clear();
  for (const f of [a, b]) f.cut();
  net.run(6);
  expect(b.link.lobby).toMatchObject({ match: null, kinds: { length: 2 }, ...own });
});

test('the countdown stops while somebody has lost their connection, and goes on when they are back', () => {
  const { h, people: [a, b], run, race } = party(2);
  for (const p of [a, b]) p.ask({ t: 'ready' });
  run(2);
  h.lost(b.send);
  expect(a.room()).toMatchObject({ ready: [true, false], left: null });
  run(10);
  expect(race()).toBeNull();
  h.rooms.get('MUM')!.join(b.send, 'jeep', h.rooms.get('MUM')!['players'][1].token, () => 'new');
  run(5.2);
  expect(race()).not.toBeNull();
});

test('two friends who change the same list at once never touch the wrong game', () => {
  const { people: [a, b] } = party(2);
  a.ask({ t: 'add', map: 'jungle', mode: 'race' }, { t: 'add', map: 'snowpark', mode: 'race' }, { t: 'add', map: 'ember', mode: 'flags' });
  const cut = { t: 'cut', n: 0, was: { map: 'canyon', mode: 'race' } } as const;
  a.ask(cut);
  b.ask(cut);
  expect(a.room().plan.map((c) => c.map)).toEqual(['jungle', 'snowpark', 'ember']);
  b.ask({ t: 'swap', n: 2, was: { map: 'snowpark', mode: 'race' }, map: 'frost', mode: 'hill' });
  expect(a.room().plan.map((c) => c.map)).toEqual(['jungle', 'frost', 'ember']);
  // The game that they wanted to change is gone, so theirs takes its place.
  b.ask({ t: 'swap', n: 1, was: { map: 'snowpark', mode: 'race' }, map: 'gulch', mode: 'flags' });
  expect(a.room().plan.map((c) => c.map)).toEqual(['jungle', 'gulch', 'ember']);
});

test('somebody who came during an open match can take the party back to its own games', () => {
  const { people: [a], enter } = party(1);
  a.ask({ t: 'add', map: 'jungle', mode: 'race' }, { t: 'bots', bots: 'easy' }, { t: 'find' });
  const b = enter();
  b.ask({ t: 'apart' });
  expect(b.room()).toMatchObject({ match: null, bots: 'easy', plan: [{ map: 'canyon' }, { map: 'jungle' }] });
});
