import { beforeAll, expect, test, vi } from 'vitest';
import { bindingsFrom, USUAL } from '../src/bindings';
import { BUTTON } from '../src/pad';
import { readMine, writeMine } from '../src/net/wire';
import { BOMB } from '../src/sim/bombs';
import { trackOf } from '../src/sim/maps';
import { ALL, BACK, WHEEL_BACK } from '../src/sim/damage';
import { DT, initPhysics, Race, type RaceEvent } from '../src/sim/race';
import { add, v3 } from '../src/sim/vec';
import type { VehicleKind } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

/** Two people alone on the canyon road, the second one right behind the first, `since` seconds after the start. */
function pair(kind: VehicleKind, since = BOMB.from + 1, first: VehicleKind = 'jeep') {
  const race = new Race(trackOf('canyon'), [first, kind], 5, 3, 2);
  while (race.time < since) race.step();
  const [a, b] = race.racers;
  const p = race.track.sampleAt(race.track.main, 60);
  const at = (d: number) => add(v3(p.x + p.tx * d, 0, p.z + p.tz * d), v3(0, race.track.heightAt(p.x + p.tx * d, p.z + p.tz * d) + 1, 0));
  const yaw = Math.atan2(p.tx, p.tz);
  a.vehicle.place(at(14), yaw, 18);
  b.vehicle.place(at(-6), yaw, 18);
  a.controls.throttle = b.controls.throttle = 1;
  // They have both picked one up.
  a.armed = b.armed = true;
  race.events = [];
  const seen: RaceEvent[] = [];
  return { race, a, b, seen, run: (seconds: number) => {
    for (let t = 0; t < seconds; t += DT) {
      race.step();
      seen.push(...race.events);
      race.events = [];
    }
  } };
}

test.each(['jeep', 'bike', 'truck'] as const)('a %s that drives over a bomb is thrown up and loses something', (kind) => {
  const { race, a, b, seen, run } = pair(kind);
  a.fuel = 0.5;
  a.controls.bomb = true;
  run(3);
  expect(seen.filter((e) => e.type === 'drop')).toHaveLength(1);
  expect(seen.filter((e) => e.type === 'blast')).toMatchObject([{ id: 0 }]);
  expect(seen).toContainEqual({ type: 'style', id: 0, way: 'bomb' });
  expect(seen.some((e) => (e.type === 'wheel' || e.type === 'thrown') && e.id === b.id)).toBe(true);
  expect(seen.some((e) => (e.type === 'wheel' || e.type === 'thrown') && e.id === a.id)).toBe(false);
  expect(race.bombs.list).toHaveLength(0);
  race.dispose();
});

test('a bomb takes the back wheel off a bike, which is slow until it is back, and a second hit throws the rider', () => {
  const { race, a, b, seen, run } = pair('bike');
  a.fuel = 0.5;
  a.controls.bomb = true;
  run(3);
  expect(seen.filter((e) => e.type === 'wheel')).toEqual([{ type: 'wheel', id: b.id, wheel: 2 }]);
  expect(seen.some((e) => e.type === 'thrown')).toBe(false);
  expect(b.vehicle.lost).toBe(BACK);
  // Nobody steers, so they roll out before they meet a wall.
  b.controls.throttle = 0;
  run(WHEEL_BACK);
  expect(b.vehicle.lost).toBe(0);
  for (const lost of [BACK, ALL]) {
    race.bombs.blast(b.vehicle.pos, a, b, 1, BOMB.reach, 1);
    run(DT);
    expect(b.vehicle.lost).toBe(lost);
  }
  expect(seen).toContainEqual({ type: 'thrown', id: b.id });
  race.dispose();
});

test('a wheel that a bomb takes later in the race stays off as well', () => {
  const { race, a, b, seen, run } = pair('jeep', 25);
  a.fuel = 0.5;
  a.controls.bomb = true;
  run(3);
  expect(seen.filter((e) => e.type === 'wheel')).toMatchObject([{ id: b.id }]);
  expect(b.vehicle.lost).not.toBe(0);
  race.dispose();
});

test.each(['race', 'flags', 'hill'] as const)('nobody can drop a bomb at the start of a %s, and keeps it for later', (mode) => {
  const race = new Race(trackOf(mode === 'race' ? 'canyon' : 'gulch'), [], 5, undefined, undefined, undefined, mode);
  // In a race only a rack comes with bombs. Elsewhere everybody has one, but for whoever drives with a roadside kit.
  expect(race.racers.every((r) => r.armed === (mode === 'race' ? r.vehicle.fit.body === 'rack' : r.vehicle.fit.body !== 'jack'))).toBe(true);
  let early = 0;
  while (race.time < BOMB.from - 0.1) {
    for (const r of race.racers) Object.assign(r, { fuel: 1 }).controls.bomb = true;
    race.step();
    early += race.events.filter((e) => e.type === 'drop').length;
    race.events = [];
  }
  expect(early).toBe(0);
  expect(race.racers.some((r) => race.bombs.ready(r))).toBe(false);
  while (race.time < BOMB.from + 0.1) race.step();
  expect(race.racers.some((r) => race.bombs.ready(r))).toBe(true);
  race.dispose();
});

test('a bomb needs a third of the boost, and goes off by itself in the end', () => {
  const { race, a, b, seen, run } = pair('jeep');
  b.vehicle.place(v3(b.vehicle.pos.x, b.vehicle.pos.y, b.vehicle.pos.z), 0, 0);
  b.controls.throttle = 0;
  a.fuel = BOMB.cost - 0.05;
  a.controls.bomb = true;
  run(0.2);
  expect(race.bombs.list).toHaveLength(0);
  a.fuel = BOMB.cost + 0.01;
  a.controls.bomb = true;
  run(1);
  expect(race.bombs.list).toMatchObject([{ owner: 0, lies: true }]);
  expect(a.fuel).toBeLessThan(0.05);
  run(BOMB.fuse);
  expect(race.bombs.list).toHaveLength(0);
  expect(seen.filter((e) => e.type === 'blast')).toHaveLength(1);
  race.dispose();
});

test.each(['jeep', 'bike'] as const)('a %s that has picked up a bomb has only that one', (kind) => {
  const { race, a, seen, run } = pair('jeep', undefined, kind);
  for (let i = 0; i < 3; i++) {
    a.fuel = 1;
    a.controls.bomb = true;
    run(BOMB.again + 0.5);
  }
  expect(seen.filter((e) => e.type === 'drop')).toHaveLength(1);
  expect(race.bombs.ready(a)).toBe(false);
  race.dispose();
});

test('everybody hears about a bomb once, however many messages say it', () => {
  const [here, there] = [pair('jeep'), pair('jeep')];
  there.a.remote = true;
  here.a.fuel = 1;
  here.a.controls.bomb = true;
  for (let i = 0; i < 40; i++) {
    here.run(DT);
    if (i % 4 === 0) there.race.follow(there.a, readMine(writeMine(here.a, 1, 1, 0))!.me, 0);
    there.run(DT);
  }
  expect(there.seen.filter((e) => e.type === 'drop')).toHaveLength(1);
  here.race.dispose();
  there.race.dispose();
});

test('whoever uses the key of the bomb for something else keeps their controls', () => {
  const { bomb: _, move: _m, view: _v, ...old } = { ...USUAL.keys, go: 'KeyE' };
  const { keys } = bindingsFrom(JSON.stringify({ keys: old }));
  expect(keys).toEqual({ ...old, bomb: 'KeyQ', move: 'KeyF', view: 'KeyX' });
  const { bomb: __, move: __m, view: __v, ...buttons } = { ...USUAL.pad, handbrake: BUTTON.X, boost: BUTTON.LB };
  const { pad } = bindingsFrom(JSON.stringify({ pad: buttons }));
  expect(pad).toEqual({ ...buttons, bomb: BUTTON.A, move: BUTTON.B, view: BUTTON.RS });
});
