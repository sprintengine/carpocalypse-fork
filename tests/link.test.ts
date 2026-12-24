import { beforeAll, expect, test, vi } from 'vitest';
import { initPhysics } from '../src/sim/race';
import { MAP_IDS } from '../src/sim/maps';
import { HOME, MOBILE, racing, WIFI, type Friend } from './network';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

const place = (f: Friend, id: number): { x: number; y: number; z: number } => ({ ...f.race!.racers[id].vehicle.pos });
const gap = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const share = (all: number[], part: number): number => all.sort((a, b) => a - b)[Math.floor(all.length * part)];

test.each(MAP_IDS)('friends on bad connections see each other in the right place on %s', (map) => {
  const { net, friends } = racing([HOME, WIFI, MOBILE], map);
  net.run(3);
  const off: number[] = [];
  const jumps: number[] = [];
  let was = new Map<string, { x: number; y: number; z: number }>();
  net.run(12, () => {
    const now = new Map<string, { x: number; y: number; z: number }>();
    friends.forEach((a, i) => friends.forEach((b, j) => {
      if (i === j) return;
      const p = place(b, i);
      now.set(`${i}${j}`, p);
      off.push(gap(p, place(a, i)));
      const old = was.get(`${i}${j}`);
      const { x, z } = b.race!.racers[i].vehicle.body.linvel();
      // How far it went without driving there.
      if (old) jumps.push(Math.max(0, gap(p, old) - Math.hypot(x, z) * 0.034));
    }));
    was = now;
  });
  expect(share(off, 0.5)).toBeLessThan(1.2);
  expect(share(off, 0.95)).toBeLessThan(5);
  expect(share(jumps, 0.99)).toBeLessThan(0.4);
// Somebody may just have overtaken, and that news takes a moment.
  friends.forEach((f) => f.race!.racers.slice(0, 3).forEach((r, i) => expect(Math.abs(r.place - friends[0].race!.racers[i].place)).toBeLessThan(3)));
});

test('a connection that dies without a word is replaced, and the race goes on', () => {
  const { net, friends: [a, b] } = racing([HOME, MOBILE]);
  net.run(8);
  b.dead = true;
  net.run(8);
  // Nobody stands still meanwhile.
  expect(b.race!.racers.filter((r) => r.vehicle.speed > 5).length).toBeGreaterThan(10);
  b.dead = false;
  net.run(6);
  expect(b.sockets.length).toBeGreaterThan(1);
  expect(b.starts).toBe(2);
  expect(gap(place(b, 1), place(a, 1))).toBeLessThan(5);
  expect(gap(place(b, 0), place(a, 0))).toBeLessThan(5);
});

test('a short break leaves everybody where their own screen shows them', () => {
  const { net, friends: [a, b] } = racing([HOME, WIFI]);
  net.run(8);
  let old = place(b, 1);
  let most = 0;
  let off = false;
  b.cut();
  net.run(4, () => {
    const p = place(b, 1);
    // Somebody may ram the bike. Its rider then goes back to where they came off, which is a jump, but a fair one.
    const thrown = !!b.race!.racers[1].ragdoll;
    if (!off || thrown) most = Math.max(most, gap(p, old));
    off = thrown;
    old = p;
  });
  expect(b.sockets).toHaveLength(2);
  // The fastest of them goes less than a metre in a frame.
  expect(most).toBeLessThan(1.5);
  expect(gap(place(b, 1), place(a, 1))).toBeLessThan(4);
});

test('a phone that was asleep comes back to the race and to the room', () => {
  const { net, friends: [a, b] } = racing([HOME, MOBILE]);
  net.run(6);
  // The browser stops, and the connection with it.
  b.hidden = b.dead = true;
  net.run(40);
  b.hidden = b.dead = false;
  b.link.wake();
  net.run(5);
  expect(gap(place(b, 1), place(a, 1))).toBeLessThan(5);
  for (const f of [a, b]) f.link.back();
  net.run(2);
  b.dead = true;
  b.cut();
  net.run(30);
  expect(a.link.lobby!.kinds).toHaveLength(1);
  b.dead = false;
  b.link.wake();
  net.run(3);
  expect(a.link.lobby!.kinds).toHaveLength(2);
  expect(b.link.lobby!.code).toBe(a.link.lobby!.code);
});

test('everybody meets in the same room again after the server has restarted', () => {
  const { net, friends } = racing([HOME, WIFI, MOBILE]);
  net.run(4);
  const { code } = friends[0].link.lobby!;
  for (const r of net.rooms.values()) r.close();
  net.rooms.clear();
  for (const f of friends) f.cut();
  net.run(6);
  expect(net.rooms.size).toBe(1);
  for (const f of friends) expect(f.link.lobby).toMatchObject({ code, racing: false, kinds: { length: 3 } });
  // The race that they were in goes on for each of them alone.
  for (const f of friends) expect(f.race!.judge).toBe(true);
});

test('a second tab with the same place takes over, and the first one lets go', () => {
  const { net, friends: [a, b] } = racing([HOME, HOME]);
  for (const [k, v] of a.kept) b.kept.set(k, v);
  b.link.open(a.link.lobby!.code);
  net.run(2);
  expect(a.no).toBe('moved');
  expect(b.no).toBe('');
  expect(a.sockets).toHaveLength(1);
});
