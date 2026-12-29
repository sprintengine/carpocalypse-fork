import { beforeAll, expect, test, vi } from 'vitest';
import type { Room } from '../src/net/room';
import { FUSE, lastOf } from '../src/sim/last';
import { racing as rolling } from '../src/sim/out';
import { initPhysics, type Race } from '../src/sim/race';
import { PACE } from '../src/sim/vehicle';
import { Friend, HOME, MOBILE, racing, WIFI, type Network } from './network';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

const roomOf = (net: Network): Room => [...net.rooms.values()][0];
const serverOf = (net: Network): Race => roomOf(net)['race']!;
const start = (n = 2) => racing([HOME, WIFI, MOBILE].slice(0, n), 'canyon', undefined, 'last');
/** Runs until the clock of the server says this. */
const to = (net: Network, time: number): void => net.run(Math.max(0, (time - serverOf(net).time) / PACE));
/** The clocks of everybody are this far apart at most, in seconds. A page is ahead of the server by the way that its messages take. */
const APART = 0.35;
const agree = (net: Network, ...friends: Friend[]): void => {
  const server = lastOf(serverOf(net))!;
  for (const f of friends) {
    expect(Math.abs(lastOf(f.race!)!.fuse - server.fuse) / PACE).toBeLessThan(APART);
    expect(f.race!.racers.map((r) => r.outAt === null)).toEqual(serverOf(net).racers.map((r) => r.outAt === null));
    expect(lastOf(f.race!)!.left).toBe(server.left);
  }
};

test('everybody sees the same clock and the same one with the bomb, and the same ones go', () => {
  const { net, friends } = start(3);
  to(net, FUSE.first - 4);
  agree(net, ...friends);
  // In any single moment somebody may just have been passed, so this looks for a while.
  let [same, all] = [0, 0];
  net.run(2, () => {
    for (const f of friends) {
      all++;
      if (lastOf(f.race!)!.marked?.id === lastOf(serverOf(net))!.marked?.id) same++;
    }
  });
  expect(same / all).toBeGreaterThan(0.8);
  for (let i = 0; i < 3; i++) {
    to(net, FUSE.first + i * FUSE.each + 1.5);
    expect(lastOf(serverOf(net))!.left).toBe(19 - i);
    agree(net, ...friends);
  }
});

test('whoever comes late or loads the page again has the right clock at once', () => {
  const { net, friends: [a, b] } = start();
  net.run(6);
  const c = new Friend(net, HOME, 'bike');
  c.link.open(a.link.lobby!.code);
  net.run(1);
  c.link.jump();
  net.run(1);
  expect(c.race).not.toBeNull();
  agree(net, a, b, c);
  // They cannot do that any more shortly before the first one goes, and the room says so.
  to(net, FUSE.first - 3 * PACE);
  const d = new Friend(net, HOME, 'bike');
  d.link.open(a.link.lobby!.code);
  net.run(1);
  expect(d.link.lobby).toMatchObject({ racing: true, late: false });
  to(net, FUSE.first + FUSE.each + 3);
  b.race = null;
  b.cut();
  net.run(1.5);
  expect(b.race).not.toBeNull();
  agree(net, a, b, c);
});

test('a connection that is gone while the clock runs out changes nothing for the others, and the page catches up', () => {
  const { net, friends: [a, b] } = start();
  to(net, FUSE.first - 2);
  // Two bots go out. If it were both of the people, the match would be over.
  for (const id of [18, 19]) serverOf(net).racers[id].progress = -9000;
  b.dead = true;
  to(net, FUSE.first + FUSE.each + 1);
  // On its own the page puts nobody out.
  expect(lastOf(b.race!)!.left).toBe(20);
  expect(lastOf(b.race!)!.fuse).toBe(0);
  agree(net, a);
  b.dead = false;
  b.link.wake();
  net.run(6);
  agree(net, a, b);
});

test('somebody who is put out while others go on can only watch, and the match ends soon after the last person is out', () => {
  const { net, friends: [a, b] } = start();
  to(net, FUSE.first - 0.3);
  const server = serverOf(net);
  const last = (id: number): void => void (server.racers[id].progress = -9000);
  last(1);
  // Their own page still says something else, but only the server counts.
  net.run(0.8);
  expect(server.racers[1].outAt).not.toBeNull();
  expect(b.race!.racers[1].outAt).not.toBeNull();
  expect(roomOf(net).racing).toBe(true);
  expect(b.link.lobby!.late).toBe(false);
  to(net, FUSE.first + FUSE.each - 0.3);
  last(0);
  net.run(0.8);
  expect(server.racers[0].outAt).not.toBeNull();
  net.run(5);
  expect(roomOf(net).racing).toBe(false);
  // The bots do not go on without them, and the places stay as they were.
  for (const f of [a, b]) expect([f.race!.closed, f.race!.racers[0].place, f.race!.racers[1].place]).toEqual([true, 19, 20]);
});

test('the last person has won when the bots are gone, and everybody hears of it', () => {
  const { net, friends: [a, b] } = start();
  net.run(3);
  const server = serverOf(net);
  server.racers.forEach((r, id) => {
    if (id > 1) r.outAt = server.time;
  });
  server.racers[1].progress = -9000;
  net.run(FUSE.each / PACE + 1);
  for (const race of [server, a.race!, b.race!]) {
    expect(race.standings[0].id).toBe(0);
    expect(race.racers[0].finishedAt).toBeCloseTo(server.racers[0].finishedAt!, 2);
    expect(race.settled).toBe(true);
    expect(race.racers.filter(rolling)).toEqual([]);
  }
  net.run(6);
  expect(roomOf(net).racing).toBe(false);
  expect(a.link.lobby!.ballot!.choices[0]).toEqual({ mode: 'last', map: 'cauldron' });
});

test('when everybody leaves, the match is over at once', () => {
  const { net, friends: [a, b] } = start();
  net.run(4);
  a.link.back();
  net.run(1);
  // One of them has gone, and a bot goes on for them.
  expect(serverOf(net).racers[0]).toMatchObject({ bot: true, remote: false, outAt: null });
  b.link.back();
  net.run(0.5);
  expect(roomOf(net).racing).toBe(false);
});
