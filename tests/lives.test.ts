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
  // The room looks once a second whether somebody can still jump in, and the news of it has to travel.
  net.run(0.3);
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

/** Puts a vehicle into the lava nearest to it. */
const sink = (race: Race, id: number): void => {
  const { vehicle } = race.racers[id];
  const from = vehicle.pos;
  for (let d = 6; d < 150; d += 2) {
    for (let a = 0; a < 6.28; a += 0.2) {
      const [x, z] = [from.x + Math.cos(a) * d, from.z + Math.sin(a) * d];
      if (race.lavaAt(x, z) > race.track.heightAt(x, z) + 0.6) return vehicle.place({ x, y: race.lavaAt(x, z) + 0.3, z }, 0, 0);
    }
  }
  throw new Error('There is no lava near them');
};
const hurt = { wreck: (race: Race, id: number): void => race.throwRider(race.racers[id]), lava: sink };
const down = (race: Race, id: number): boolean => !!race.racers[id].ragdoll || race.racers[id].burn > 0;
/** Waits until nothing of theirs is broken or blinks, so that the next accident surely counts. */
const ready = (net: Network, race: Race, id: number): void => {
  for (let i = 0; i < 40 && (down(race, id) || race.racers[id].vehicle.ghost || race.racers[id].wait); i++) net.run(0.25);
  net.run(3.2);
};

for (const [what, map] of [['wreck', 'canyon'], ['lava', 'cauldron']] as const) {
  // The page may come back at any moment of the accident.
  test.each([0.2, 0.7, 1.2])(`loading the page again in the middle of it does not count it twice: ${what}, after %s s`, (after) => {
    const { net, friends: [a, b] } = racing([HOME, WIFI], map, undefined, 'hardcore');
    net.run(2);
    const server = serverOf(net);
    hurt[what](b.race!, 1);
    net.run(after);
    // A lost packet can hold up the message about it.
    for (let i = 0; i < 10 && lives(server)[1]; i++) net.run(0.05);
    expect(lives(server)[1]).toBe(0);
    const { falls } = server.racers[1];
    b.race = null;
    b.cut();
    net.run(1.4);
    expect(b.race).not.toBeNull();
    expect([server.racers[1].falls, server.racers[1].outAt]).toEqual([falls, null]);
    agree(net, a, b);
  });

  test.each([0.1, 0.6])(`a hidden page that comes back in the middle of it does not count it twice: ${what}, after %s s`, (after) => {
    const { net, friends: [a, b] } = racing([HOME, WIFI], map, undefined, 'hardcore');
    net.run(2);
    b.hidden = true;
    net.run(5);
    const server = serverOf(net);
    expect(server.racers[1].remote).toBe(false);
    if (lives(server)[1]) hurt[what](server, 1);
    net.run(after);
    expect(lives(server)[1]).toBe(0);
    b.hidden = false;
    net.run(1.2);
    // The news that wakes the page may be from just before the accident, and then its count starts there again. The life is gone all the same, and only once: a second one would put them out.
    expect([lives(server)[1], server.racers[1].outAt]).toEqual([0, null]);
    agree(net, a, b);
  });

  test(`whoever takes over a bot in the middle of it does not count it twice: ${what}`, () => {
    const { net, friends: [a] } = racing([HOME, WIFI], map, undefined, 'hardcore');
    const c = new Friend(net, HOME, 'bike');
    c.link.open(a.link.lobby!.code);
    // Only after the start can anybody move.
    net.run(4);
    const server = serverOf(net);
    for (const r of server.racers.slice(2)) hurt[what](server, r.id);
    net.run(0.2);
    expect(server.racers.slice(2).every((r) => down(server, r.id))).toBe(true);
    c.link.jump();
    net.run(0.1);
    expect(c.race).not.toBeNull();
    expect(server.racers[c.you].falls).toBe(1);
    net.run(1.2);
    expect([server.racers[c.you].falls, lives(server)[c.you], server.racers[c.you].outAt]).toEqual([1, 0, null]);
  });
}

test('an accident after the takeover still counts', () => {
  const { net, friends: [, b] } = start();
  net.run(2);
  b.race = null;
  b.cut();
  net.run(1);
  const server = serverOf(net);
  ready(net, b.race!, 1);
  // They may have come off in the crowd at the start.
  for (let i = 0; i < 80 && !(b.race!.racers[1].vehicle.crewed && server.racers[1].vehicle.crewed); i++) net.run(0.1);
  settle(net);
  // Another accident a moment ago would excuse this one, and the others may run into somebody who stands in the road.
  for (let i = 0; i < 5 && (!i || down(server, 1)); i++) ready(net, b.race!, 1);
  const { falls } = server.racers[1];
  wreck(b);
  net.run(0.5);
  expect(server.racers[1].falls).toBe(falls + 1);
});

test('whoever quits and jumps in again gets the same racer and the same lives', () => {
  const { net, friends: [, b] } = start();
  net.run(2);
  const server = serverOf(net);
  wreck(b);
  net.run(1);
  expect(lives(server)[1]).toBe(0);
  b.link.back();
  b.race = null;
  net.run(0.5);
  expect(b.link.lobby!.late).toBe(true);
  b.link.jump();
  net.run(0.5);
  expect(b.you).toBe(1);
  expect([lives(b.race!)[1], server.racers[1].outAt]).toEqual([0, null]);
});

test('whoever leaves the room and comes back as a stranger finds the racer that they left', () => {
  const { net, friends: [a, b] } = start();
  net.run(2);
  const server = serverOf(net);
  wreck(b);
  net.run(1);
  const { code } = a.link.lobby!;
  b.link.leave();
  b.race = null;
  const c = new Friend(net, HOME, 'bike');
  c.link.open(code);
  net.run(0.5);
  c.link.jump();
  net.run(0.5);
  expect([c.you, lives(c.race!)[1], server.racers[1].outAt]).toEqual([1, 0, null]);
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
