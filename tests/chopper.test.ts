import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, expect, test } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import { RIDE } from '../src/sim/ride';
import type { Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { CHOPPER, G_WORLD, GRAVITY, KINDS, RACING, RACING_CHOPPER, SPECS, Vehicle, type Controls } from '../src/sim/vehicle';
import { SADDLE } from '../src/sim/weight';
import { HOME, racing } from './network';

beforeAll(initPhysics);

/** Rides on a wide flat field, and tells how fast it went in the end, how far its way turned, in degrees, and how far it leaned over. */
function ride(chopper: boolean, fast: number, seconds: number, c: Partial<Controls>, person = true): { speed: number; turned: number; up: number } {
  const world = new RAPIER.World(v3(0, -GRAVITY, 0));
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 1, 3000).setTranslation(0, 9, 0).setCollisionGroups(G_WORLD));
  const flat = { map: { arena: {} }, lavaAt: () => -99, heightAt: () => 10, deckAt: () => null, maskAt: (_x: number, _z: number, i: number) => (i ? 0 : 1), tyresAt: () => ({ grip: 1, top: 1 }) };
  const v = new Vehicle(RAPIER, world, flat as unknown as Track, 'bike', v3(0, 11, 0), 0, chopper ? 'chopper' : undefined);
  if (person) [v.ride, v.weight] = [RIDE, SADDLE];
  let [turned, up, last, wheel] = [0, 1, 0, 0];
  const go = (n: number, d: Partial<Controls>): void => {
    for (let i = 0; i < n * 60; i++) {
      wheel += ((d.steer ?? 0) - wheel) * Math.min(1, DT * 11);
      v.step(DT, { throttle: 0, brake: 0, handbrake: false, ...d, steer: wheel });
      world.step();
      v.after(DT);
      const { x, z } = v.body.linvel();
      const way = Math.hypot(x, z) > 1 ? Math.atan2(x, z) : last;
      turned += Math.atan2(Math.sin(way - last), Math.cos(way - last)) * 57.3;
      [last, up] = [way, Math.min(up, v.up.y)];
    }
  };
  go(1, {});
  v.place(v.pos, 0, fast);
  [turned, last] = [0, 0];
  go(seconds, c);
  const { x, z } = v.body.linvel();
  world.free();
  return { speed: Math.hypot(x, z), turned, up };
}

test('the chopper is longer than the bike, and everything else about it is the same', () => {
  const { half, front, rear, ...rest } = CHOPPER;
  const { half: _, front: _f, rear: _r, ...bike } = SPECS.bike;
  expect(rest).toEqual(bike);
  expect(half.z).toBeCloseTo(SPECS.bike.half.z * 1.5);
  expect(front - rear).toBeGreaterThan((SPECS.bike.front - SPECS.bike.rear) * 1.5);
});

test('the chopper is as fast as the bike and goes round bends as well, for people and for bots', () => {
  for (const person of [true, false]) for (const [fast, seconds, c] of [
    [0, 5, { throttle: 1 }], [30, 2, { brake: 1 }], [8, 1.6, { throttle: 1, steer: -1 }], [20, 2, { throttle: 1, steer: -1 }], [30, 2, { steer: 1 }],
  ] as const) {
    const [bike, chopper] = [false, true].map((long) => ride(long, fast, seconds, c, person));
    const what = `${person ? 'person' : 'bot'}, ${fast} m/s, ${JSON.stringify(c)}`;
    expect(Math.abs(chopper.speed - bike.speed), what).toBeLessThan(2.5);
    expect(Math.abs(chopper.turned - bike.turned), what).toBeLessThan(Math.max(4, Math.abs(bike.turned) * 0.15));
    expect(chopper.up, what).toBeGreaterThan(0.95);
  }
});

test('only the choppers have another shape, and the other bikes that people and bots have drive like the usual one', () => {
  const race = new Race(trackOf('canyon'), ['bike', 'bike', 'bike', 'bike'], 3, undefined, undefined, undefined, undefined, undefined, [{ frame: 'superbike' }, { frame: 'warhog' }, { frame: 'hellhound' }, { frame: 'chopper' }]);
  expect(race.racers.slice(0, 4).map((r) => r.vehicle.spec)).toEqual([SPECS.bike, SPECS.bike, SPECS.bike, CHOPPER]);
  for (const r of race.racers) if (r.mind?.kind === 'bike') expect(r.vehicle.frame).toBe(race.outfitOf(r.id).frame);
  race.dispose();
});

test('whoever has the chopper gets it on the bike only, and gets it back when they are on one again', () => {
  const race = new Race(trackOf('canyon'), ['bike', 'bike', 'jeep'], 3, undefined, undefined, undefined, undefined, undefined, [{}, { frame: 'black' }, { frame: 'chopper' }]);
  const [plain, black, jeep] = race.racers;
  expect([plain, black, jeep].map((r) => r.vehicle.spec)).toEqual([SPECS.bike, CHOPPER, SPECS.jeep]);
  race.recast(black, 'tanker');
  expect(black.vehicle.spec).toBe(SPECS.tanker);
  race.recast(black, 'bike');
  expect(black.vehicle.spec).toBe(CHOPPER);
  race.dispose();
});

test('the server and every screen know who rides which bike', () => {
  const { net, friends } = racing([HOME, HOME], 'canyon', undefined, undefined, [['bike', { frame: 'black' }], ['bike', { frame: 'hellhound' }]]);
  const who = (race: Race): unknown[] => race.racers.map((r) => r.vehicle.frame);
  const server = who([...net.rooms.values()][0]['race']!);
  expect(server.slice(0, 2)).toEqual(['black', 'hellhound']);
  for (const f of friends) expect(who(f.race!)).toEqual(server);
});

test('a bike drives with its numbers for a race there, whatever its shape, and not in an arena', () => {
  for (const [mode, map, usual, long] of [['race', 'canyon', RACING.bike, RACING_CHOPPER], ['flags', 'ember', SPECS.bike, CHOPPER]] as const) {
    const race = new Race(trackOf(map), ['bike', 'bike'], 1, 1, 2, undefined, mode, undefined, [{}, { frame: 'chopper' }]);
    race.step();
    // A race takes some of the numbers from the realistic bike, and the shape stays.
    const shape = ({ half, wheelR, mass }: typeof usual): object => ({ half, wheelR, mass });
    expect(shape(race.racers[0].vehicle.spec)).toEqual(shape(usual));
    expect(shape(race.racers[1].vehicle.spec)).toEqual(shape(long));
    if (mode === 'flags') expect([race.racers[0].vehicle.spec, race.racers[1].vehicle.spec]).toEqual([usual, long]);
    else expect(race.racers[0].vehicle.spec.vmax).toBeCloseTo(215 / 3.6);
    race.dispose();
  }
});

test('the bike has the highest top speed in a race, and the buggy the second highest', () => {
  expect([...KINDS].sort((a, b) => RACING[b].vmax - RACING[a].vmax).slice(0, 2)).toEqual(['bike', 'buggy']);
});
