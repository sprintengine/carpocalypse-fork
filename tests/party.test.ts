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

test('before the first race a clock of 30 seconds tells a party to hurry, but nothing starts when it runs out', () => {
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
  expect(a.room()).toMatchObject({ racing: false, holds: [false, false] });
  expect(a.room().clock).toBeGreaterThan(29_000);
});

/** Friends whose first race has just ended. */
function after(n: number) {
  const all = party(n);
  for (const p of all.people) p.ask({ t: 'ready' });
  all.run(5.1);
  all.finish();
  return all;
}

test('after a race a party has 30 seconds to pick, and then the next one starts by itself', () => {
  for (const n of [1, 2]) {
    const { people, run, race } = after(n);
    const [a] = people;
    const { choices } = a.room().ballot!;
    expect(a.room().left).toBeGreaterThan(34_000);
    a.ask({ t: 'vote', n: 2 });
    // One vote is all of them when somebody is alone, but it does not cut their time short.
    run(29);
    expect(a.room().ballot!.chosen).toBe(n === 1 ? 2 : null);
    run(1.5);
    expect(a.room()).toMatchObject({ racing: false, ballot: { chosen: 2 }, ...choices[2] });
    run(5);
    expect(race()).not.toBeNull();
    expect(a.starts().at(-1)).toBe(`${choices[2].mode} ${choices[2].map}`);
  }
});

test('when nobody in a party picks anything, the same game goes on with its next map', () => {
  const { people: [a], run } = after(2);
  run(36);
  expect(a.starts()).toEqual(['race canyon', 'race snowpark']);
});

test('the next race of a party does not start while somebody is changing something, and everybody sees who', () => {
  const { people: [a, b], run, race } = after(2);
  b.ask({ t: 'hold', on: true });
  expect(a.room()).toMatchObject({ left: null, holds: [false, true] });
  run(60);
  expect(race()).toBeNull();
  // Once they are done, they still have a moment to vote, and nobody has to press anything.
  b.ask({ t: 'hold', on: false });
  expect(a.room()).toMatchObject({ left: 15_000, holds: [false, false] });
  run(5);
  b.ask({ t: 'vote', n: 3 });
  const { choices } = a.room().ballot!;
  run(10.2);
  expect(race()).not.toBeNull();
  expect(a.starts().at(-1)).toBe(`${choices[3].mode} ${choices[3].map}`);
});

test('a short look at the settings does not give a party more time', () => {
  const { people: [a, b], run } = after(2);
  run(10);
  b.ask({ t: 'hold', on: true });
  run(5);
  b.ask({ t: 'hold', on: false });
  expect(a.room().left).toBeGreaterThan(19_000);
  expect(a.room().left).toBeLessThan(21_000);
});

test('going back to the garage, Wait!, and coming in new all hold the next race up until that person is ready', () => {
  for (const what of ['back', 'wait', 'join'] as const) {
    const { people: [a, b], enter, run, race } = after(2);
    let c = b;
    if (what === 'back') b.ask({ t: 'back' });
    else if (what === 'wait') b.ask({ t: 'ready' }, { t: 'ready', on: false });
    else c = enter();
    run(60);
    expect(race(), what).toBeNull();
    c.ask({ t: 'ready' });
    expect(a.room().left).toBe(15_000);
    run(15.2);
    expect(race(), what).not.toBeNull();
  }
});

test('whoever presses Wait! or comes in before the race is over is waited for as well', () => {
  for (const what of ['wait', 'join'] as const) {
    const { people: [a, b], enter, run, race, finish } = party(2);
    for (const p of [a, b]) p.ask({ t: 'ready' });
    run(5.1);
    let c = b;
    if (what === 'join') c = enter();
    else {
      race()!.racers[1].finishedAt = race()!.time;
      b.ask({ t: 'ready' }, { t: 'ready', on: false });
    }
    finish();
    run(60);
    expect(race(), what).toBeNull();
    c.ask({ t: 'ready' });
    run(15.2);
    expect(race(), what).not.toBeNull();
  }
});

test('whoever is still driving when the room ends the race can finish it before the next one', () => {
  const { h, people: [a, b], run, race } = party(2);
  const end = (): void => {
    race()!.racers[0].finishedAt = race()!.time;
    h.rooms.get('MUM')!.end();
  };
  for (const p of [a, b]) p.ask({ t: 'ready' });
  run(5.1);
  end();
  expect(a.room()).toMatchObject({ racing: false, left: null, holds: [false, true] });
  run(50);
  expect(race()).toBeNull();
  // Their page says so when it shows the results.
  b.ask({ t: 'hold', on: false });
  run(15.2);
  expect(race()).not.toBeNull();
  // Somebody who never gets there does not hold the others up for ever.
  end();
  run(50);
  expect(race()).toBeNull();
  run(26);
  expect(race()).not.toBeNull();
  // A page that has said nothing for a while may never do that.
  run(5);
  end();
  expect(a.room().holds).toEqual([false, false]);
});

test('the next race of a party waits for a lost connection, and starts sooner when all are ready', () => {
  const { h, people: [a, b], run, race } = after(2);
  run(25);
  h.lost(b.send);
  expect(a.room()).toMatchObject({ left: null, holds: [false, true] });
  run(15);
  expect(race()).toBeNull();
  run(21);
  expect(race()).not.toBeNull();
  const other = after(2);
  for (const p of other.people) p.ask({ t: 'ready' });
  expect(other.people[0].room().left).toBe(5000);
});

test('whoever comes to the results last has time to look at them, also when there is nothing to vote for', () => {
  const { people: [a, b], run, finish } = party(2);
  a.ask({ t: 'add', map: 'ember', mode: 'flags' });
  for (const p of [a, b]) p.ask({ t: 'ready' });
  run(5.1);
  finish();
  b.ask({ t: 'hold', on: true });
  run(60);
  b.ask({ t: 'hold', on: false });
  expect(a.room()).toMatchObject({ left: 15_000, ballot: null });
});

test('whoever loads the page again after a race is waited for', () => {
  const { h, people: [a, b], run, race } = after(2);
  h.lost(b.send);
  const room = h.rooms.get('MUM')!;
  room.join(b.send, 'jeep', room['players'][1].token, () => 'new');
  run(50);
  expect(race()).toBeNull();
  expect(a.room().holds).toEqual([false, true]);
  // Nobody may ever look at that page.
  run(26);
  expect(race()).not.toBeNull();
  // The same goes for whoever was gone for so long that the room has forgotten them.
  const other = after(2);
  const [, gone] = other.people;
  const there = other.h.rooms.get('MUM')!;
  const { token } = there['players'][1];
  other.h.lost(gone.send);
  other.run(21);
  there.join(gone.send, 'jeep', token, () => 'new');
  other.run(50);
  expect(other.race()).toBeNull();
  other.run(26);
  expect(other.race()).not.toBeNull();
});

test('whoever comes back while a race is on is waited for after it, however long it took', () => {
  const { h, people: [a, b], run, race } = after(2);
  const room = h.rooms.get('MUM')!;
  const { token } = room['players'][1];
  h.lost(b.send);
  run(21);
  a.ask({ t: 'ready' });
  run(1);
  room.join(b.send, 'jeep', token, () => 'new');
  run(70);
  race()!.racers[0].finishedAt = race()!.time;
  run(50);
  expect(race()).toBeNull();
  expect(a.room().holds).toEqual([false, true]);
});

test('once everybody has gone, whoever comes back is not hurried into a race', () => {
  const { h, people: [a], run, race } = after(1);
  const room = h.rooms.get('MUM')!;
  const { token } = room['players'][0];
  h.lost(a.send);
  run(25);
  room.join(a.send, 'jeep', token, () => 'new');
  run(120);
  expect(race()).toBeNull();
  expect(a.room()).toMatchObject({ left: null, holds: [false] });
});

test('everybody sees all who hold the party up, also when their connection goes', () => {
  const { h, people: [a, b, c], run } = after(3);
  b.ask({ t: 'back' });
  run(1);
  expect(a.room().holds).toEqual([false, true, false]);
  h.lost(c.send);
  expect(a.room().holds).toEqual([false, true, true]);
});

test('a party in which nobody touches anything stops racing after two races', () => {
  const { people: [a], run, race, finish } = after(2);
  for (let i = 0; i < 2; i++) {
    // Pages say this by themselves.
    a.ask({ t: 'hold', on: false });
    run(36);
    expect(race()).not.toBeNull();
    finish();
  }
  expect(a.room().left).toBeNull();
  run(120);
  expect(race()).toBeNull();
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
    expect(a.room()).toMatchObject({ racing: false, ballot: null, turn: (i + 1) % 3, ready: [false, false] });
    // There is nothing to vote for, so the time that they have is all there is.
    expect(a.room().left).toBeGreaterThan(29_000);
    expect(a.room().left).toBeLessThanOrEqual(30_000);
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

test('when the clock has run out, whoever is ready can start without the others, who can still jump in', () => {
  const { people: [a, b, c], run, race } = party(3);
  a.ask({ t: 'ready' }, { t: 'anyway' });
  b.ask({ t: 'ready' });
  run(20);
  // It is too early for that.
  a.ask({ t: 'anyway' });
  expect(a.room().left).toBeNull();
  run(11);
  c.ask({ t: 'anyway' });
  expect(a.room()).toMatchObject({ clock: 0, left: null });
  a.ask({ t: 'anyway' });
  expect(c.room().left).toBe(5000);
  // Somebody who was ready has seen something and wants to wait after all.
  b.ask({ t: 'ready', on: false });
  expect(a.room().left).toBeNull();
  b.ask({ t: 'ready' });
  run(10);
  expect(race()).toBeNull();
  a.ask({ t: 'anyway' });
  run(5.1);
  expect([a, b, c].map((p) => p.starts().length)).toEqual([1, 1, 0]);
  expect(race()!.racers[2]).toMatchObject({ bot: true, remote: false });
  expect(c.room()).toMatchObject({ racing: true, late: true });
  run(5);
  c.ask({ t: 'jump' });
  expect(c.starts()).toHaveLength(1);
  expect(c.room().racing).toBe(true);
});

test('whoever gets ready in time is in the race that the others wanted to start without them', () => {
  const { people: [a, b, c], run } = party(3);
  a.ask({ t: 'ready' });
  run(31);
  a.ask({ t: 'anyway' });
  run(2);
  b.ask({ t: 'ready' });
  run(3.1);
  expect([a, b, c].map((p) => p.starts().length)).toEqual([1, 1, 0]);
});

test('after a race a party can start without whoever holds it up, and whoever only looks at the results comes along', () => {
  const { people: [a, b, c], run, finish } = after(3);
  c.ask({ t: 'hold', on: true });
  run(20);
  a.ask({ t: 'ready' });
  run(20);
  expect(a.room()).toMatchObject({ clock: 0, left: null });
  a.ask({ t: 'anyway' });
  run(5.1);
  expect([a, b, c].map((p) => p.starts().length)).toEqual([2, 2, 1]);
  // Nothing of that is left for the next race.
  finish();
  c.ask({ t: 'hold', on: true });
  a.ask({ t: 'ready' });
  run(40);
  expect(a.room()).toMatchObject({ racing: false, left: null });
});

test('a party can start without somebody whose connection was lost just now', () => {
  const { h, people: [a, b, c], run, race } = party(3);
  for (const p of [a, b]) p.ask({ t: 'ready' });
  run(31);
  h.lost(c.send);
  a.ask({ t: 'anyway' });
  run(5.1);
  expect([a, b].map((p) => p.starts().length)).toEqual([1, 1]);
  expect(race()!.racers[2].bot).toBe(true);
});
