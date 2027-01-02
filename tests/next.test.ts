import { beforeAll, expect, test, vi } from 'vitest';
import { Room } from '../src/net/room';
import { writeMine, type Tell } from '../src/net/wire';
import { mapAfter, type MapId } from '../src/sim/maps';
import { initPhysics, type Race } from '../src/sim/race';
import { HOME, racing, WIFI } from './network';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(initPhysics);

/** An open match on a clock that the test moves, with people who are racing in it. */
function race(n: number, map: MapId = 'canyon') {
  let now = 1000;
  const room = new Room('*ABCDEF', map, () => now, undefined, true);
  const enter = (i: number) => {
    const told: Tell[] = [];
    const send = (d: string | Uint8Array): void => void (typeof d === 'string' && told.push(JSON.parse(d) as Tell));
    return { told, send, token: room.join(send, 'jeep', undefined, () => `t${i}`)!, starts: () => told.flatMap((m) => (m.t === 'start' ? [m.map] : [])), room: () => told.filter((m) => m.t === 'room').at(-1)! };
  };
  const people = Array.from({ length: n }, (_, i) => enter(i));
  room.hear(people[0].token, { t: 'go' });
  for (const p of people) room.hear(p.token, { t: 'ready' });
  room.tick();
  const run = (seconds: number, each: () => void = () => {}): void => {
    for (let t = 0; t < seconds; t += 0.05) {
      now += 50;
      each();
      room.tick();
    }
  };
  const on = (): Race | null => room['race'];
  /** Everybody gets to the finish at once. */
  const finish = (): void => on()!.racers.slice(0, n).forEach((r) => (r.finishedAt = on()!.time));
  return { room, people, enter, run, on, finish, clock: () => now };
}

test('the maps for racing go round, and the arenas are never among them', () => {
  expect([mapAfter('canyon'), mapAfter('snowpark'), mapAfter('cauldron'), mapAfter('jungle'), mapAfter('stormcoast'), mapAfter('carnival'), mapAfter('runaway'), mapAfter('killard'), mapAfter('killardloop'), mapAfter('ember'), mapAfter('frost'), mapAfter('gulch')]).toEqual(['snowpark', 'cauldron', 'jungle', 'stormcoast', 'carnival', 'runaway', 'killard', 'killardloop', 'canyon', 'frost', 'gulch', 'ember']);
});

test('people have 30 seconds to pick, and ten seconds later the next race starts by itself, on the next map', () => {
  const { room, people: [a, b], run, finish } = race(2);
  finish();
  run(5.1);
  expect(b.room()).toMatchObject({ racing: false, left: 40_000, map: 'snowpark', ready: [false, false] });
  room.hear(b.token, { t: 'kind', kind: 'truck' });
  run(39.5);
  expect(a.starts()).toEqual(['canyon']);
  run(1);
  expect(a.starts()).toEqual(['canyon', 'snowpark']);
  expect(b.told.filter((m) => m.t === 'start').at(-1)).toMatchObject({ kinds: ['jeep', 'truck'], you: 1 });
  room.close();
});

test('the next race starts at once when everybody has pressed, also before the last one is over', () => {
  const { room, people: [a, b], run, finish, on } = race(2);
  // Somebody who is still driving cannot be ready.
  room.hear(a.token, { t: 'ready' });
  expect(a.room().ready).toEqual([false, false]);
  on()!.racers[0].finishedAt = on()!.time;
  room.hear(a.token, { t: 'ready' });
  run(2);
  expect(b.room()).toMatchObject({ racing: true, ready: [true, false] });
  finish();
  run(6);
  expect(b.room()).toMatchObject({ racing: false, map: 'snowpark', ready: [true, false] });
  // Whoever goes back to change their vehicle is not ready any more.
  room.hear(a.token, { t: 'back' });
  room.hear(b.token, { t: 'ready' });
  run(0.1);
  expect(b.room()).toMatchObject({ racing: false, ready: [false, true] });
  room.hear(a.token, { t: 'ready' });
  run(0.1);
  expect(b.starts()).toEqual(['canyon', 'snowpark']);
  expect(b.room()).toMatchObject({ racing: true, left: null, ready: [false, false] });
  finish();
  for (const p of [a, b]) room.hear(p.token, { t: 'ready' });
  run(0.15);
  expect(b.starts()).toEqual(['canyon', 'snowpark', 'cauldron']);
  room.close();
});

test('a message from the last race that comes late does not move anybody in the next one', () => {
  const { room, people: [a], run, finish, on, clock } = race(1);
  run(1);
  const [old] = on()!.racers;
  const late = writeMine(old, room['players'][0].spell, clock(), 20);
  finish();
  room.hear(a.token, { t: 'ready' });
  run(0.1);
  expect(a.starts()).toEqual(['canyon', 'snowpark']);
  const { x, z } = on()!.racers[0].vehicle.pos;
  room.hear(a.token, late);
  run(0.1);
  const { pos } = on()!.racers[0].vehicle;
  expect(Math.hypot(pos.x - x, pos.z - z)).toBeLessThan(1);
  room.close();
});

test('whoever joins during the results gets the same countdown and is in the next race', () => {
  const { room, enter, run, finish } = race(1);
  finish();
  run(15.1);
  const late = enter(1);
  const { left } = late.room();
  expect(left).toBeGreaterThan(28_000);
  expect(left).toBeLessThan(31_000);
  expect(late.starts()).toEqual([]);
  run(31);
  expect(late.starts()).toEqual(['snowpark']);
  expect(room['race']!.people).toBe(2);
  room.close();
});

test('no race starts for nobody, but a short break in the connection stops nothing', () => {
  const { room, people: [a], run, finish, on } = race(1);
  finish();
  run(6);
  room.lost(a.token, a.send);
  run(3);
  room.join(a.send, 'jeep', a.token, () => 'new');
  expect(a.room().left).toBeGreaterThan(20_000);
  room.lost(a.token, a.send);
  run(60);
  expect(on()).toBeNull();
  expect(a.starts()).toEqual(['canyon']);
  // They come back to a room that waits.
  room.join(a.send, 'jeep', undefined, () => 'new');
  expect(a.room()).toMatchObject({ racing: false, left: null, map: 'snowpark' });
  room.close();
});

test('a room where nobody touches anything for two races waits for a press', () => {
  const { room, people: [a], run, on, clock } = race(1);
  /** The page is still open and sends where they are, with their foot on the gas or without. */
  const lap = (gas: number): void => {
    run(1, () => {
      const r = on()!.racers[0];
      r.controls = { steer: 0, throttle: gas, brake: 0, handbrake: false };
      room.hear(a.token, writeMine(r, room['players'][0].spell, clock(), 20));
    });
    on()!.racers[0].finishedAt = on()!.time;
    run(5.2);
  };
  lap(1);
  for (const next of ['snowpark', 'cauldron']) {
    expect(a.room()).toMatchObject({ racing: false, left: 40_000, map: next });
    run(41);
    lap(0);
  }
  expect(a.room()).toMatchObject({ racing: false, left: null, map: 'jungle' });
  run(120);
  expect(on()).toBeNull();
  room.hear(a.token, { t: 'go' });
  room.hear(a.token, { t: 'ready' });
  run(0.1);
  expect(a.starts()).toEqual(['canyon', 'snowpark', 'cauldron', 'jungle']);
  lap(0);
  // The press was a sign of life.
  expect(a.room().left).toBe(40_000);
  room.close();
});

test('three races in a row over the network, each on its own map and with everybody in the right place', () => {
  const { net, friends } = racing([HOME, WIFI]);
  const room = [...net.rooms.values()][0];
  const maps: MapId[] = [];
  for (let i = 1; i <= 3; i++) {
    net.run(6);
    maps.push(room['map']);
    const server = room['race']!;
    for (const f of friends) {
      expect(f.starts).toBe(i);
      expect(f.race!.track).toBe(server.track);
      expect(f.race!.judge).toBe(false);
      for (const id of [0, 1]) {
        const [p, q] = [f.race!.racers[id].vehicle.pos, server.racers[id].vehicle.pos];
        expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(6);
        expect(server.racers[id].remote).toBe(true);
        expect(server.racers[id].progress).toBeLessThan(150);
      }
    }
    for (const r of server.racers.slice(0, 2)) r.finishedAt = server.time;
    // Once they press after the end, and otherwise while their pages still send where they are.
    net.run(i === 1 ? 10 : 1);
    for (const f of friends) f.link.ready();
    net.run(5.5);
  }
  expect(maps).toEqual(['canyon', 'snowpark', 'cauldron']);
  expect(room['map']).toBe('jungle');
  room.close();
});

test('whoever goes back to the room just as the next race begins is in that race', () => {
  const { net, friends: [, b] } = racing([HOME, WIFI]);
  const room = [...net.rooms.values()][0];
  net.run(3);
  for (const r of room['race']!.racers.slice(0, 2)) r.finishedAt = room['race']!.time;
  net.run(5.5);
  for (const f of net.friends) f.link.ready();
  net.run(0.5);
  // The race begins, and they press before their page has heard of it.
  room['goAt'] = net.now + 8;
  net.run(0.016);
  expect(room['race']).not.toBeNull();
  expect(b.starts).toBe(1);
  b.link.back();
  net.run(4);
  expect(b.starts).toBe(2);
  expect(room['players'][1].id).toBe(1);
  expect(room['race']!.racers[1].remote).toBe(true);
  // From there they can go back as always.
  b.link.back();
  net.run(1);
  expect(room['players'][1].id).toBe(-1);
  room.close();
});
