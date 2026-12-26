import { beforeAll, expect, test, vi } from 'vitest';
import type { Room } from '../src/net/room';
import type { Tell } from '../src/net/wire';
import { LIES } from '../src/sim/out';
import { initPhysics, type Race } from '../src/sim/race';
import { gap, HOME, place, racing, WIFI, Friend, type Network } from './network';
import { doom, rulesOf, trial, TRIAL } from './trial';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(async () => {
  trial();
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

const roomOf = (net: Network): Room => [...net.rooms.values()][0];
const serverOf = (net: Network): Race => roomOf(net)['race']!;
const start = (n = 2) => racing([HOME, WIFI, HOME].slice(0, n), 'canyon', undefined, TRIAL);

test('both pages see that somebody is out, they cannot drive on, and the race goes on for the other one', () => {
  const { net, friends: [a, b] } = start();
  net.run(4);
  const server = serverOf(net);
  expect(server.mode).toBe(TRIAL);
  rulesOf(server).spares = server.racers.map((r) => r.id);
  doom(server, 1);
  net.run(0.5);
  for (const race of [server, a.race!, b.race!]) {
    expect(race.racers[1].outAt).toBeCloseTo(server.racers[1].outAt!, 2);
    expect(race.racers[1].vehicle.crewed).toBe(false);
  }
  expect(rulesOf(b.race!).spares).toEqual(server.racers.map((r) => r.id));
  net.run(LIES + 1);
  for (const race of [server, a.race!, b.race!]) expect(race.racers[1].gone).toBe(true);
  // One who is out is no reason to hurry the others.
  net.run(8);
  expect(serverOf(net)).toBe(server);
  expect(roomOf(net)['overAt']).toBe(roomOf(net)['latest']);
  expect(gap(place(a, 0), server.racers[0].vehicle.pos)).toBeLessThan(5);
  expect(gap(place(b, 0), server.racers[0].vehicle.pos)).toBeLessThan(5);
  expect(server.racers[1].gone).toBe(true);
});

test('a match without a person in it ends within five seconds, and the pages stand still', () => {
  const { net, friends: [a, b] } = start();
  net.run(4);
  const server = serverOf(net);
  doom(server, 1);
  net.run(3);
  server.racers[0].finishedAt = server.time;
  net.run(4.5);
  expect(roomOf(net).racing).toBe(true);
  net.run(0.9);
  expect(roomOf(net).racing).toBe(false);
  for (const f of [a, b]) {
    expect(f.ended).toBeGreaterThan(0);
    expect(f.race!.closed).toBe(true);
  }
  expect(a.link.lobby).toMatchObject({ racing: false, map: 'canyon', mode: TRIAL });
  // Everybody is in the next one again.
  // Every race of these tests has the same seed, so the pages have to forget the old one.
  for (const f of [a, b]) {
    f.race = null;
    f.link.ready();
  }
  net.run(1);
  expect(b.starts).toBe(2);
  expect(b.race!.racers[1].outAt).toBeNull();
  expect(b.race!.closed).toBe(false);
});

test('whoever is out and alone with bots can race again straight away', () => {
  const { net, friends: [a] } = start(1);
  net.run(3);
  // Somebody who still drives cannot.
  a.link.ready();
  net.run(0.3);
  expect(a.link.lobby!.ready).toEqual([false]);
  doom(serverOf(net), 0);
  net.run(0.3);
  a.race = null;
  a.link.ready();
  net.run(0.6);
  expect(a.starts).toBe(2);
  expect(a.race!.racers[0].outAt).toBeNull();
});

test('whoever is out comes back after a lost connection or a reload, and still only watches', () => {
  const { net, friends: [a, b] } = start();
  net.run(4);
  doom(serverOf(net), 1);
  net.run(1);
  b.cut();
  net.run(LIES + 2);
  expect(b.sockets).toHaveLength(2);
  expect([b.starts, b.race!.racers[1].gone, b.link.following]).toEqual([2, true, true]);
  // A fresh page knows nothing of what happened.
  b.race = null;
  b.cut();
  net.run(2);
  expect(b.starts).toBe(3);
  expect(b.race!.racers[1]).toMatchObject({ gone: true, ragdoll: null });
  expect(gap(place(b, 0), place(a, 0))).toBeLessThan(5);
  // The fences and the bombs reach them as well.
  serverOf(net).broken.add(3);
  b.race = null;
  b.cut();
  net.run(2);
  expect(b.race!.broken.has(3)).toBe(true);
});

test('somebody can go out while their connection is gone', () => {
  const { net, friends: [, b] } = start();
  net.run(4);
  b.dead = true;
  net.run(4);
  doom(serverOf(net), 1);
  net.run(LIES + 1);
  b.dead = false;
  b.link.wake();
  net.run(6);
  expect(b.link.following).toBe(true);
  expect(b.race!.racers[1].gone).toBe(true);
});

test('whoever comes late takes over a bot that is still in it, and whoever is out cannot do the same', () => {
  const { net, friends: [a, b] } = start();
  net.run(4);
  const server = serverOf(net);
  doom(server, 1, 2, 3, 4);
  net.run(LIES + 1);
  const c = new Friend(net, HOME, 'jeep');
  c.link.open(a.link.lobby!.code);
  net.run(1);
  expect(c.link.lobby).toMatchObject({ racing: true, late: true });
  c.link.jump();
  net.run(2);
  expect(server.racers[c.you].outAt).toBeNull();
  expect(server.racers[c.you].remote).toBe(true);
  expect([1, 2, 3, 4].map((id) => c.race!.racers[id].gone)).toEqual([true, true, true, true]);
  b.link.back();
  net.run(0.5);
  expect(b.link.lobby).toMatchObject({ racing: true, late: false });
  expect(a.link.lobby).toMatchObject({ late: true });
  b.link.jump();
  net.run(1);
  expect(b.starts).toBe(1);
  expect(roomOf(net)['players'][1].id).toBe(-1);
});

test('somebody who quits leaves a bot behind that can go out, and the last one to quit ends the match', () => {
  const { net, friends: [a, b] } = start();
  net.run(4);
  const server = serverOf(net);
  b.link.leave();
  net.run(1);
  expect(server.racers[1]).toMatchObject({ bot: true, remote: false, outAt: null });
  doom(server, 1);
  net.run(1);
  expect(server.racers[1].outAt).not.toBeNull();
  expect(roomOf(net).racing).toBe(true);
  doom(server, 0);
  net.run(0.5);
  a.link.back();
  net.run(0.3);
  expect(roomOf(net).racing).toBe(false);
});

test('a room tells whoever is out about the awards, and does not wait for somebody who has been gone for a while', () => {
  const { net, friends: [a, b] } = start();
  net.run(4);
  const told: Tell[] = [];
  a.link.onAwards = (awards) => told.push({ t: 'awards', awards });
  doom(serverOf(net), 0);
  net.run(2);
  expect(told.length).toBeGreaterThan(0);
  b.dead = true;
  b.cut();
  net.run(10);
  expect(roomOf(net).racing).toBe(true);
  net.run(20);
  expect(roomOf(net).racing).toBe(false);
});
