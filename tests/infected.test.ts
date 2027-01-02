import { beforeAll, expect, test, vi } from 'vitest';
import { CAST } from '../src/sim/cast';
import { gapOf, HEALTHY, Infected, OUTBREAK, pointsOf, WORTH } from '../src/sim/infected';
import { wrecked } from '../src/sim/damage';
import { mapAfter, mapsFor, modeOn, modesOf, trackOf } from '../src/sim/maps';
import { navOf } from '../src/sim/nav';
import { DT, initPhysics, Race, type RaceEvent } from '../src/sim/race';
import type { VehicleKind } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(initPhysics);

/** A match in which nobody drives, on open ground, and the test says who is infected. */
function match(kinds: VehicleKind[] = ['jeep', 'jeep', 'jeep']): { race: Race; game: Infected; run: (seconds?: number) => RaceEvent[]; put: (id: number, x: number, z: number, yaw?: number, speed?: number) => void; at: [number, number] } {
  const race = new Race(trackOf('frost'), kinds, 3, undefined, kinds.length, undefined, 'infected');
  const game = race.infected!;
  race.racers.forEach((r) => (r.bot = false));
  game.patients.forEach((p, i) => (p.sick = i === 0));
  race.time = OUTBREAK.wait + 0.1;
  const run = (seconds = DT * 2): RaceEvent[] => {
    const all: RaceEvent[] = [];
    for (let t = 0; t < seconds; t += DT) {
      race.step();
      all.push(...race.events);
      race.events = [];
    }
    return all;
  };
  run();
  const put = (id: number, x: number, z: number, yaw = 0, speed = 0): void => race.racers[id].vehicle.place({ x, y: race.track.floorAt(x, 60, z) + 1, z }, yaw, speed);
  // Everybody else waits far away.
  const [first, ...rest] = [...game.spots].sort((a, b) => race.contest!.nav.roomAt(...b) - race.contest!.nav.roomAt(...a));
  const far = rest.filter((s) => Math.hypot(s[0] - first[0], s[1] - first[1]) > 60);
  race.racers.forEach((r, i) => put(r.id, ...far[i]));
  return { race, game, run, put, at: first };
}

test('one of them starts infected, everybody has a place of their own, and nobody is painted green', () => {
  for (const map of mapsFor('infected')) for (let seed = 1; seed < 4; seed++) {
    const race = new Race(trackOf(map), ['bike'], seed, undefined, undefined, undefined, 'infected');
    const { patients } = race.infected!;
    expect(race.racers).toHaveLength(OUTBREAK.size);
    expect(patients.filter((p) => p.sick)).toHaveLength(1);
    const first = race.racers[patients.findIndex((p) => p.sick)].vehicle.pos;
    for (const r of race.racers) {
      expect([...HEALTHY, ...CAST.map((c) => c.colour)]).toContain(r.colour);
      expect(race.contest!.nav.good(r.vehicle.pos.x, r.vehicle.pos.z)).toBe(true);
      for (const o of race.racers) if (o !== r) expect(Math.hypot(o.vehicle.pos.x - r.vehicle.pos.x, o.vehicle.pos.z - r.vehicle.pos.z)).toBeGreaterThan(8);
      if (!patients[r.id].sick) expect(Math.hypot(first.x - r.vehicle.pos.x, first.z - r.vehicle.pos.z)).toBeGreaterThan(35);
    }
    race.dispose();
  }
});

test('whoever is touched catches it, and the one who did it gets the points', () => {
  const { race, game, run, put, at: [x, z] } = match();
  put(1, x, z + 8);
  put(0, x, z, 0, 14);
  const seen = run(1).filter((e) => e.type === 'caught');
  expect(seen).toMatchObject([{ id: 1, by: 0 }]);
  expect(game.patients.map((p) => p.sick)).toEqual([true, true, false]);
  expect(game.patients[0].caught).toBe(1);
  expect(pointsOf(game.patients[0])).toBe(WORTH.caught);
  race.dispose();
});

test('a near miss is no touch, whichever way the two of them stand', () => {
  const { race, run, put, at: [x, z], game } = match(['truck', 'jeep', 'jeep']);
  const [a, b] = race.racers.map((r) => r.vehicle);
  for (const yaw of [0, 0.6, Math.PI / 2]) {
    put(0, x, z);
    put(1, x + 6, z, yaw);
    expect(gapOf(a, b)).toBeGreaterThan(1.5);
  }
  put(1, x + a.spec.half.x + b.spec.half.x + 2.2, z);
  expect(gapOf(a, b)).toBeGreaterThan(OUTBREAK.touch);
  run(0.2);
  expect(game.sick(race.racers[1])).toBe(false);
  race.dispose();
});

test('whoever has just caught it cannot pass it on at once', () => {
  const { race, game, run, put, at: [x, z] } = match();
  put(0, x, z);
  put(1, x + 2.4, z);
  put(2, x + 4.8, z);
  run(0.2);
  expect(game.patients.map((p) => p.sick)).toEqual([true, true, false]);
  run(OUTBREAK.ripe);
  expect(game.patients.map((p) => p.sick)).toEqual([true, true, true]);
  race.dispose();
});

test('the longer nobody is caught, the faster the infected get, and a catch ends that', () => {
  const { race, game, run, put, at: [x, z] } = match();
  const [first] = race.racers;
  const { boost } = first.vehicle;
  run(OUTBREAK.hunger.after + 0.1);
  expect(game.hunger).toBe(1);
  expect(first.vehicle.boost).toBeGreaterThan(boost + OUTBREAK.hunger.most * 0.9);
  expect(race.racers[1].vehicle.boost).toBe(1);
  // Realistic cars have power to spare, so they need tyres that hold better as well.
  expect(first.vehicle.holds).toBe(first.vehicle.boost);
  expect(race.racers[1].vehicle.holds).toBe(1);
  put(0, x, z);
  put(1, x + 2.4, z);
  run(0.2);
  expect(game.hunger).toBeLessThan(0.05);
  race.dispose();
});

test('the first one has to wait at the start while the others leave', () => {
  const race = new Race(trackOf('frost'), [], 5, undefined, undefined, undefined, 'infected');
  const game = race.infected!;
  const from = race.racers.map((r) => ({ ...r.vehicle.pos }));
  while (race.time < OUTBREAK.wait - 0.1) race.step();
  race.racers.forEach((r, i) => {
    const far = Math.hypot(r.vehicle.pos.x - from[i].x, r.vehicle.pos.z - from[i].z);
    if (game.sick(r)) expect(far).toBeLessThan(3);
  });
  expect(race.racers.filter((r, i) => Math.hypot(r.vehicle.pos.x - from[i].x, r.vehicle.pos.z - from[i].z) > 5).length).toBeGreaterThan(8);
  race.dispose();
});

test('the lava is no place to hide', () => {
  const race = new Race(trackOf('ember'), ['jeep', 'jeep', 'jeep'], 3, undefined, 3, undefined, 'infected');
  const game = race.infected!;
  race.racers.forEach((r) => (r.bot = false));
  race.time = 5;
  race.step();
  const id = game.patients.findIndex((p) => !p.sick);
  const { nav } = game;
  let lake: [number, number] = [0, 0];
  for (let x = -100; x < 100; x += 5) for (let z = -100; z < 100; z += 5) if (nav.kindAt(x, z) === 'lava' && race.track.lavaAt(x, z) > race.track.heightAt(x, z) + 1) lake = [x, z];
  race.racers[id].vehicle.place({ x: lake[0], y: race.track.lavaAt(...lake) + 0.5, z: lake[1] }, 0, 0);
  const seen: RaceEvent[] = [];
  for (let t = 0; t < OUTBREAK.out + 1; t += DT) {
    race.step();
    seen.push(...race.events);
    race.events = [];
  }
  expect(seen.filter((e) => e.type === 'caught')).toMatchObject([{ id, by: -1 }]);
  expect(game.out(race.racers[id])).toBe(false);
  expect(nav.good(race.racers[id].vehicle.pos.x, race.racers[id].vehicle.pos.z)).toBe(true);
  race.dispose();
});

test('nobody can hide below the ground', () => {
  const { race, game, run, put, at: [x, z] } = match();
  put(1, x, z);
  const { vehicle } = race.racers[1];
  vehicle.place({ x, y: race.track.heightAt(x, z) - 6, z }, 0, 0);
  run(0.5);
  expect(vehicle.pos.y).toBeGreaterThan(race.track.heightAt(vehicle.pos.x, vehicle.pos.z));
  expect(game.nav.good(vehicle.pos.x, vehicle.pos.z)).toBe(true);
  race.dispose();
});

test('three rounds with another first one each time, and the one with the most points wins', () => {
  const { race, game, run } = match();
  const first = [game.patients.findIndex((p) => p.sick)];
  for (let i = 1; i <= OUTBREAK.rounds; i++) {
    race.time = game.from + OUTBREAK.limit - 0.1;
    expect(run(0.3).filter((e) => e.type === 'round')).toMatchObject([{ what: 'ends', id: -1 }]);
    const next = run(OUTBREAK.rest + 0.2).filter((e) => e.type === 'round');
    if (i === OUTBREAK.rounds) break;
    expect(next).toMatchObject([{ what: 'begins' }]);
    expect(race.racers.every((r) => game.held(r))).toBe(true);
    first.push(game.patients.findIndex((p) => p.sick));
  }
  expect(game.over).toBe(true);
  expect(first[2]).not.toBe(first[1]);
  const order = [...race.standings].map((r) => pointsOf(game.patients[r.id]));
  expect(order).toEqual([...order].sort((a, b) => b - a));
  expect(race.racers.every((r) => r.finishedAt !== null)).toBe(true);
  race.dispose();
});

test('bots infect each other, and get through a whole match without getting lost', () => {
  const race = new Race(trackOf('frost'), [], 2, undefined, undefined, undefined, 'infected');
  const game = race.infected!;
  let [caught, rounds, turned] = [0, 0, 0];
  while (!game.over && race.time < 400) {
    race.step();
    for (const e of race.events) {
      if (e.type === 'caught') caught++;
      if (e.type === 'round') rounds++;
      if (e.type === 'reset') turned++;
    }
    race.events = [];
  }
  expect(game.over).toBe(true);
  expect(rounds).toBe(OUTBREAK.rounds * 2);
  expect(caught).toBeGreaterThan(10);
  expect(turned - OUTBREAK.size * OUTBREAK.rounds).toBeLessThan(15);
  race.dispose();
});

test('infected is played on the arenas, and never on a race map', () => {
  expect(modesOf('canyon')).toEqual(['race', 'hardcore', 'last']);
  expect(mapsFor('infected').every((id) => !mapsFor('race').includes(id))).toBe(true);
  expect(mapsFor('infected')).toContain(mapAfter('frost', 'infected'));
  expect([modeOn('canyon', 'infected'), modeOn('frost', 'infected'), modeOn('frost', undefined)]).toEqual(['race', 'infected', 'flags']);
});

test('the button does not get anybody out of a wreck sooner', () => {
  const { race, run, put, at: [x, z] } = match();
  const [, me] = race.racers;
  put(1, x, z);
  run(1);
  race.throwRider(me);
  run(0.3);
  race.reset(me);
  expect(me.vehicle.crewed).toBe(false);
  run(wrecked(me.vehicle.kind));
  expect(me.vehicle.crewed).toBe(true);
  race.dispose();
});

test('two who catch it at the same moment know who they have it from', () => {
  const { race, game, run, put, at: [x, z] } = match(['jeep', 'jeep', 'jeep', 'jeep']);
  game.patients[1].sick = true;
  run();
  put(0, x, z);
  put(3, x + 2.4, z);
  put(1, x, z + 12);
  put(2, x + 2.4, z + 12);
  expect(run(DT).filter((e) => e.type === 'caught')).toMatchObject([{ id: 2, by: 1 }, { id: 3, by: 0 }]);
  race.dispose();
});

test('the ways that somebody has learnt stay, however many others are asked for', () => {
  const nav = navOf(trackOf('ember'));
  const [[x, z], ...others] = match().game.spots;
  nav.learn(x, z, true);
  expect(nav.learn(x, z, true)).toBe(false);
  const way = nav.to(x, z, true);
  for (const [a, b] of others) for (const dx of [-15, 0, 15]) for (const dz of [-15, 0, 15]) nav.to(a + dx, b + dz, false);
  expect(nav.to(x, z, true)).toBe(way);
});
