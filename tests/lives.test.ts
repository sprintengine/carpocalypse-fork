import { beforeAll, expect, test, vi } from 'vitest';
import type { Room } from '../src/net/room';
import { hardcoreOf } from '../src/sim/hardcore';
import { initPhysics, type Race } from '../src/sim/race';
import { Friend, HOME, MOBILE, racing, WIFI, type Network } from './network';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

const roomOf = (net: Network): Room => [...net.rooms.values()][0];
const serverOf = (net: Network): Race => roomOf(net)['race']!;
const start = (n = 2) => racing([HOME, WIFI, MOBILE].slice(0, n), 'canyon', undefined, 'hardcore');
const lives = (race: Race): number[] => race.racers.map((r) => hardcoreOf(race)!.spares(r));
const agree = (net: Network, ...friends: Friend[]): void => {
  for (const f of friends) {
    expect(lives(f.race!)).toEqual(lives(serverOf(net)));
    expect(f.race!.racers.map((r) => r.outAt === null)).toEqual(serverOf(net).racers.map((r) => r.outAt === null));
  }
};
/** Their own page wrecks them, as a crash does. */
const wreck = (f: Friend): void => f.race!.throwRider(f.race!.racers[f.you]);
/** Lets time pass until nothing would excuse another accident. */
const settle = (net: Network): void => net.run(9);

test('a wreck on the own page costs the wheel on every screen, and only one', () => {
  const { net, friends } = start(3);
  net.run(2);
  const [, b] = friends;
  expect(lives(serverOf(net))[1]).toBe(1);
  wreck(b);
  net.run(0.5);
  expect(lives(serverOf(net))[1]).toBe(0);
  net.run(0.4);
  agree(net, ...friends);
  // The page and the server both see the wreck, and later the reset, and it stays one accident.
  net.run(4);
  expect(serverOf(net).racers[1].outAt).toBeNull();
});

test('the second wreck puts them out on every screen, and the others go on', () => {
  const { net, friends: [a, b] } = start();
  net.run(2);
  const server = serverOf(net);
  wreck(b);
  settle(net);
  // They may have had bad luck in the meantime as well.
  if (server.racers[1].outAt === null) wreck(b);
  net.run(1);
  for (const race of [server, a.race!, b.race!]) expect(race.racers[1].outAt).not.toBeNull();
  expect(roomOf(net).racing).toBe(true);
  expect(a.link.lobby!.late).toBe(false);
});

test('a wreck during a hold-up counts once the messages get through', () => {
  const { net, friends: [a, b] } = start();
  net.run(2);
  b.quality = { delay: 900, jitter: 0, loss: 0 };
  wreck(b);
  net.run(0.3);
  // The rider is back on the road before the server hears of it.
  b.race!.reset(b.race!.racers[1]);
  expect([b.race!.racers[1].ragdoll, lives(serverOf(net))[1]]).toEqual([null, 1]);
  net.run(3);
  b.quality = HOME;
  net.run(1);
  expect(lives(serverOf(net))[1]).toBe(0);
  agree(net, a, b);
});

test('whoever takes over a bot gets its lives, and whoever loads the page again keeps theirs', () => {
  const { net, friends: [a, b] } = start();
  net.run(2);
  const server = serverOf(net);
  // All bots have been wrecked once, so whichever they get has no spare wheel.
  for (const r of server.racers.slice(2)) server.throwRider(r);
  wreck(b);
  net.run(0.5);
  const c = new Friend(net, HOME, 'bike');
  c.link.open(a.link.lobby!.code);
  net.run(1);
  c.link.jump();
  net.run(0.6);
  expect(c.race).not.toBeNull();
  expect(c.you).toBeGreaterThan(1);
  expect(lives(server)[c.you]).toBe(0);
  expect(c.race!.racers[c.you].falls).toBe(server.racers[c.you].falls);
  agree(net, a, b, c);
  b.race = null;
  b.cut();
  net.run(1.5);
  expect(b.race).not.toBeNull();
  expect([lives(b.race!)[1], b.race!.racers[1].falls]).toEqual([0, 1]);
  agree(net, a, b, c);
  expect(server.racers[1].outAt).toBeNull();
});

test('a bot that stands in for somebody can lose their wheel, and they come back to that', () => {
  const { net, friends: [a, b] } = start();
  net.run(2);
  b.dead = true;
  net.run(5);
  const server = serverOf(net);
  expect(server.racers[1].remote).toBe(false);
  if (lives(server)[1]) server.throwRider(server.racers[1]);
  net.run(1);
  expect(lives(server)[1]).toBe(0);
  b.dead = false;
  b.link.wake();
  net.run(6);
  agree(net, a, b);
});

test('the match ends soon after the last person is out, and the places go by how far they got', () => {
  const { net, friends: [a, b] } = start();
  net.run(3);
  const server = serverOf(net);
  server.putOut(server.racers[0]);
  net.run(4);
  server.putOut(server.racers[1]);
  net.run(6);
  expect(roomOf(net).racing).toBe(false);
  const [p, q] = server.racers;
  const [first, second] = p.progress > q.progress ? [p.id, q.id] : [q.id, p.id];
  for (const f of [a, b]) {
    expect(f.race!.closed).toBe(true);
    expect(f.race!.racers[first].place).toBeLessThan(f.race!.racers[second].place);
  }
  expect(a.link.lobby!.ballot!.choices[0]).toEqual({ mode: 'hardcore', map: 'snowpark' });
});
