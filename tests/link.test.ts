import { beforeAll, expect, test, vi } from 'vitest';
import { Ease, seen } from '../src/sim/glide';
import { DT, initPhysics, type Race } from '../src/sim/race';
import { gap, HOME, MOBILE, place, racing, WIFI, type Friend } from './network';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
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
  // Somebody may be put back on the road right now, and the others only hear of it a moment later.
  const far = [Infinity, Infinity];
  net.run(0.5, () => [0, 1].forEach((k) => (far[k] = Math.min(far[k], gap(place(b, k), place(a, k))))));
  expect(Math.max(...far)).toBeLessThan(5);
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
  // Whoever is put back on the road at this very moment is there a little later on the other screen.
  if (b.race!.racers[1].wait) net.run(0.5);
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

test('a phone that was asleep knows again where on the lap everybody is, so the bots drive on when the server stops', () => {
  const { net, friends: [a, b] } = racing([HOME, MOBILE]);
  net.run(3);
  b.hidden = b.dead = true;
  net.run(38);
  b.hidden = b.dead = false;
  b.link.wake();
  net.run(3);
  const { track, racers } = b.race!;
  for (const r of racers) expect(Math.abs(track.apart(r.s, track.placeOf(r.progress))), `racer ${r.id}`).toBeLessThan(60);
  // From here on this page is alone with the bots. Nearly all of them were put back on the wrong piece of road before.
  a.dead = b.dead = true;
  net.run(6);
  expect(racers.filter((r) => r.vehicle.speed > 5).length).toBeGreaterThan(7);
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

test('everybody sees the same missing wheel, also after a reload, and when the server has to take over', () => {
  const { net, friends: [a, b] } = racing([HOME, WIFI]);
  net.run(5);
  const server = [...net.rooms.values()][0]['race']!;
  // Nobody else may hit them now.
  for (const r of server.racers.slice(1)) r.vehicle.body.setEnabled(false);
  const off = (f: Friend): number => f.race!.racers[0].vehicle.lost;
  a.race!.racers[0].vehicle.lost = 0b0010;
  net.run(0.6);
  expect([off(a), off(b), server.racers[0].vehicle.lost]).toEqual([2, 2, 2]);

  // A fresh page knows nothing, and hears it from the server.
  a.race = null;
  a.cut();
  net.run(1.2);
  expect(a.starts).toBe(2);
  expect(off(a)).toBe(2);
  expect(off(b)).toBe(2);

  // The owner is gone, so the server drives on with three wheels, and puts the fourth back in time.
  a.dead = true;
  for (let i = 0; i < 30 && server.racers[0].remote; i++) net.run(0.05);
  net.run(0.2);
  expect(server.racers[0].remote).toBe(false);
  expect(server.racers[0].vehicle.lost).toBe(2);
  expect(off(b)).toBe(2);
  // Somebody may wreck them on the way, and then it takes a little longer.
  net.run(5);
  for (let i = 0; i < 20 && server.racers[0].vehicle.lost; i++) net.run(1);
  net.run(0.2);
  expect(server.racers[0].vehicle.lost).toBe(0);
  expect(off(b)).toBe(0);
});

test('a wreck looks the same to everybody, and the server finishes it when its driver is gone', () => {
  const { net, friends: [a, b] } = racing([HOME, WIFI]);
  net.run(8);
  const server = [...net.rooms.values()][0]['race']!;
  a.race!.throwRider(a.race!.racers[0]);
  net.run(0.5);
  for (const race of [a.race!, b.race!, server]) {
    expect(race.racers[0].ragdoll).not.toBeNull();
    expect(race.racers[0].vehicle.lost).toBe(0b1111);
  }
  a.dead = true;
  net.run(4);
  for (const race of [b.race!, server]) {
    expect(race.racers[0].ragdoll).toBeNull();
    expect(race.racers[0].vehicle.lost).not.toBe(0b1111);
  }
});

test('somebody who leaves the page while they wait drives on when they come back', () => {
  const { net, friends: [a] } = racing([HOME, WIFI]);
  net.run(8);
  const me = a.race!.racers[0];
  a.race!.reset(me);
  net.run(0.3);
  expect(me.wait).toBeGreaterThan(0);
  a.hidden = true;
  net.run(8);
  a.hidden = false;
  net.run(0.2);
  expect(me.wait).toBe(0);
});

test('a bomb is not lost when the connection holds up the messages about it, and nobody sees it twice', () => {
  const { net, friends: [a, b] } = racing([HOME, HOME]);
  net.run(5);
  const races = [b.race!, [...net.rooms.values()][0]['race']!, a.race!];
  const seen = [0, 0, 0];
  races.forEach((race, i) => {
    // Nobody sets them off, or one that is gone here and not there would count again.
    const touches = race.bombs['touches'].bind(race.bombs);
    race.bombs['touches'] = (r, o) => o.owner !== 1 && touches(r, o);
    const drop = race.bombs.drop.bind(race.bombs);
    race.bombs.drop = (r) => {
      if (r.id === 1) seen[i]++;
      drop(r);
    };
    // It can also come with everything else that is on the road.
    const take = race.bombs.take.bind(race.bombs);
    race.bombs.take = (...x) => {
      const count = (): number => race.bombs.list.filter((o) => o.owner === 1).length;
      const n = count();
      take(...x);
      seen[i] += count() - n;
    };
  });
  // First what the driver sends arrives late and all at once, then what the friend hears, and then nothing does.
  for (const [n, slow] of [b, a, null].entries()) {
    if (slow) slow.quality = { ...HOME, delay: 400 };
    net.run(0.05);
    b.race!.bombs.drop(b.race!.racers[1]);
    net.run(0.05);
    if (slow) slow.quality = HOME;
    net.run(2);
    expect(seen).toEqual([n + 1, n + 1, n + 1]);
  }
});

test.each([
  ['their page stops for a moment', 0.15, (f: Friend): void => void (f.hidden = true), (f: Friend): void => void (f.hidden = false)],
  ['what they send is held up', 0, (f: Friend): void => void (f.quality = { ...HOME, delay: 1200 }), (f: Friend): void => void (f.quality = HOME)],
])('somebody keeps their own two bombs, and each only once, when %s', (_, wait, stop, go) => {
  const { net, friends: [, b] } = racing([HOME, HOME]);
  net.run(5);
  const server = [...net.rooms.values()][0]['race']!;
  for (const { bombs } of [b.race!, server]) {
    const drop = bombs.drop.bind(bombs);
    bombs.drop = (r) => {
      drop(r);
      // Nobody drives into it up there.
      bombs.list.at(-1)!.pos.y += 300;
    };
  }
  const drop = (): void => b.race!.bombs.drop(b.race!.racers[1]);
  const own = (r: Race): number => r.bombs.list.filter((x) => x.owner === 1).length;
  for (const r of [b.race!, server]) r.bombs.list.length = 0;
  drop();
  net.run(0.7);
  drop();
  net.run(wait);
  stop(b);
  net.run(1);
  go(b);
  net.run(1.2);
  expect(own(server)).toBe(2);
  expect(own(b.race!)).toBe(2);
});

test('whoever comes back to a hidden page does not find the bombs from meanwhile', () => {
  const { net, friends: [a, b] } = racing([HOME, HOME]);
  net.run(5);
  a.hidden = true;
  net.run(2);
  b.race!.bombs.drop(b.race!.racers[1]);
  net.run(5);
  let seen = 0;
  const drop = a.race!.bombs.drop.bind(a.race!.bombs);
  a.race!.bombs.drop = (r) => {
    if (r.id === 1) seen++;
    drop(r);
  };
  a.hidden = false;
  net.run(1);
  expect(seen).toBe(0);
});

test('whoever goes back to the room while the connection is down is not pulled into the race again', () => {
  const { net, friends: [a, b] } = racing([HOME, WIFI]);
  net.run(4);
  b.cut();
  b.link.back();
  net.run(4);
  expect(b.link.lobby).toMatchObject({ racing: true });
  expect(b.starts).toBe(1);
  expect(b.link.following).toBe(false);
  // The server knows it too, so the race is over as soon as the other one has gone back.
  a.link.back();
  net.run(1);
  expect(a.link.lobby).toMatchObject({ racing: false });
  for (const f of [a, b]) f.link.ready();
  net.run(5.5);
  expect(b.starts).toBe(2);
});

test('whoever has gone back to the room can jump into the same race again', () => {
  const { net, friends: [, b] } = racing([HOME, WIFI]);
  net.run(4);
  b.link.back();
  net.run(1);
  expect(b.starts).toBe(1);
  b.link.jump();
  net.run(2);
  expect(b.starts).toBe(2);
  expect(b.link.following).toBe(true);
});

test('after a hold-up the picture of a vehicle glides to its new place, and does not leap there', () => {
  const { net, friends: [, b] } = racing([HOME, HOME]);
  net.run(6);
  const race = b.race!;
  const r = race.racers[0];
  const { body } = r.vehicle;
  const shown = (): { x: number; y: number; z: number } => seen(r).pos;
  const still = { controls: { ...r.controls }, thrown: false, lost: r.vehicle.lost, flat: false, burntBy: null, bomb: false, ghost: false, armed: true, spare: false, move: { uses: r.uses, whom: [], seen: 0 }, fills: 0, gold: false, holds: false, calls: false, falls: 0, harm: { engine: 0, bent: 0 } };
  const { x, y, z } = body.translation();
  const news = (far: number, vel = { x: 12, y: 0, z: 0 }) => ({ ...still, pos: { x: x + far, y, z }, rot: { ...body.rotation() }, vel, ang: { x: 0, y: 0, z: 0 } });
  const before = { ...shown() };
  race.follow(r, news(10), 0);
  expect(gap(body.translation(), { x: x + 10, z })).toBeLessThan(0.01);
  expect(gap(shown(), before)).toBeLessThan(0.01);
  // How far the picture is from the vehicle. The vehicle itself may drive as fast as it likes, over a boost strip for one.
  const off = (): { x: number; z: number } => ({ x: shown().x - r.vehicle.pos.x, z: shown().z - r.vehicle.pos.z });
  let old = off();
  for (let i = 0; i < 60; i++) {
    race.step();
    expect(gap(off(), old)).toBeLessThan(0.5);
    old = off();
  }
  expect(r.ease).toBeNull();
  // Whoever is put back on the road stands still there, and nobody should see them fly to it.
  race.follow(r, { ...news(0, { x: 0, y: 0, z: 0 }), pos: { x: x - 12, y, z } }, 0);
  expect(r.ease).toBeNull();
});

test('the display of the connection shows the ping and a hold-up', () => {
  const { net, friends: [a, b] } = racing([HOME, { delay: 80, jitter: 0, loss: 0 }]);
  net.run(8);
  expect(b.link.quality!.ping).toBeGreaterThan(150);
  expect(b.link.quality!.ping).toBeLessThan(220);
  expect(a.link.quality!.ping).toBeLessThan(b.link.quality!.ping);
  expect(b.link.quality!.gap).toBeLessThan(120);
  b.quality = { ...b.quality, delay: 480 };
  net.run(0.1);
  b.quality = { ...b.quality, delay: 80 };
  net.run(2);
  expect(b.link.quality!.gap).toBeGreaterThan(300);
  net.run(12);
  expect(b.link.quality!.gap).toBeLessThan(120);
});

test('everybody sees the ping of everybody, and that somebody has gone quiet', () => {
  const { net, friends: [a, b] } = racing([HOME, { delay: 80, jitter: 0, loss: 0 }]);
  net.run(8);
  for (const { link } of [a, b]) {
    expect(link.pingOf(0)).toBeLessThan(80);
    expect(link.pingOf(1)).toBeGreaterThan(150);
    expect(link.pingOf(1)).toBeLessThan(220);
    // The bots are on the server.
    expect(link.pingOf(5)).toBeUndefined();
  }
  expect([0, 1, 5].map((id) => a.link.isBot(id))).toEqual([false, false, true]);
  // Half a second without anything is nothing to speak of.
  b.dead = true;
  net.run(0.5);
  expect(b.link.pingOf(1)).toBeGreaterThan(150);
  net.run(2.5);
  expect(a.link.pingOf(1)).toBeNull();
  expect(b.link.pingOf(1)).toBeNull();
  expect(b.link.pingOf(0)).toBeUndefined();
  b.dead = false;
  net.run(8);
  expect(a.link.pingOf(1)).toBeGreaterThan(150);
  expect(b.link.pingOf(0)).toBeLessThan(80);
});

test('at the start nobody sees a guess, and nobody takes a friend for a bot', () => {
  const { net, friends: [a, b] } = racing([HOME, HOME]);
  net.run(8, () => {
    for (const { link } of [a, b]) for (const id of [0, 1]) {
      expect(link.isBot(id)).toBe(false);
      const ping = link.pingOf(id);
      expect(ping).not.toBeNull();
      if (ping !== undefined) expect(ping).toBeLessThan(80);
    }
  });
  expect(a.link.pingOf(1)).toBeGreaterThan(20);
});

test('the picture of a vehicle glides over a hill, and not through it', () => {
  const hill = (x: number): number => 4 * Math.exp(-((x - 5) ** 2) / 8);
  const flat = { x: 0, y: 0, z: 0, w: 1 };
  const to = { x: 10, y: hill(10) + 0.8, z: 0 };
  const ease = new Ease({ pos: { x: 0, y: hill(0) + 0.8, z: 0 }, rot: flat }, to, flat, hill);
  do {
    const { pos } = ease.pose(to, flat);
    expect(pos.y - hill(pos.x)).toBeGreaterThan(0.7);
  } while (ease.step(DT));
});

test('a vehicle that lands while its picture glides does not drop at the end', () => {
  const flat = { x: 0, y: 0, z: 0, w: 1 };
  const ease = new Ease({ pos: { x: 0, y: 3, z: 0 }, rot: flat }, { x: 8, y: 2, z: 0 }, flat, () => 0);
  const landed = { x: 8, y: 0.6, z: 0 };
  let last = 9;
  do last = ease.pose(landed, flat).pos.y; while (ease.step(DT));
  expect(last).toBeLessThan(0.7);
});

test('a swap in the pit lane is not lost while the connection is down, and nobody swaps back', () => {
  const { net, friends: [a, b] } = racing([HOME, WIFI], 'canyon', undefined, undefined, [['jeep', {}], ['jeep', { tyres: 'soft', pit: 'chained' }]]);
  const server = [...net.rooms.values()][0]['race']!;
  const tyres = (): unknown[] => [server, a.race!, b.race!].map((r) => r.racers[1].vehicle.fit.tyres);
  net.run(3);
  expect(tyres()).toEqual(['soft', 'soft', 'soft']);
  b.cut();
  b.race!.equip(1, { tyres: 'chained', pit: 'soft' }, true);
  b.link.pit('chained');
  net.run(4);
  expect(b.sockets).toHaveLength(2);
  expect(tyres()).toEqual(['chained', 'chained', 'chained']);
  // The same news once more changes nothing.
  b.link.pit('chained');
  net.run(1);
  expect(tyres()).toEqual(['chained', 'chained', 'chained']);
  // The server swaps it back while it is at the wheel, and a new connection does not undo that.
  server.equip(1, { tyres: 'soft', pit: 'chained' }, true);
  b.cut();
  net.run(4);
  expect(b.sockets).toHaveLength(3);
  expect(server.racers[1].vehicle.fit.tyres).toBe('soft');
  expect(b.race!.racers[1].vehicle.fit.tyres).toBe('soft');
});
