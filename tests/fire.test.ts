import { beforeAll, expect, test, vi } from 'vitest';
import type { InstancedBufferGeometry, Mesh } from 'three';
import { readMine, writeMine } from '../src/net/wire';
import { MoveModels } from '../src/render/moves';
import { trackOf } from '../src/sim/maps';
import { FIRE, OIL } from '../src/sim/moves';
import { DT, initPhysics, Race, type RaceEvent } from '../src/sim/race';
import { WATER_Y } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { FLAT, SPECS, type VehicleKind } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

/** People on the canyon road who stand still, `gap` metres behind each other. */
function stand(kinds: VehicleKind[], gap = 20) {
  const race = new Race(trackOf('canyon'), kinds, 5, 3, kinds.length);
  while (race.time < 4) race.step();
  const spot = (d: number, lane = 0) => {
    const p = race.track.sampleAt(race.track.main, 60 + d);
    const [x, z] = [p.x - p.tz * lane, p.z + p.tx * lane];
    return v3(x, race.track.heightAt(x, z), z);
  };
  race.racers.forEach((r, i) => {
    const p = race.track.sampleAt(race.track.main, 60 + i * gap);
    const at = spot(i * gap);
    r.vehicle.place(v3(at.x, at.y + 1, at.z), Math.atan2(p.tx, p.tz), 0);
  });
  race.events = [];
  const seen: RaceEvent[] = [];
  const run = (seconds: number, each: () => void = () => {}): void => {
    for (let t = 0; t < seconds; t += DT) {
      each();
      race.step();
      seen.push(...race.events);
      race.events = [];
    }
  };
  let id = 1e6;
  const spill = (list: 'flames' | 'pools', owner: number, d: number, lane = 0) => {
    const s = { id: id++, owner, pos: spot(d, lane), born: race.time, age: 0 };
    race.moves[list].push(s);
    return s as Race['moves']['pools'][number];
  };
  const count = (type: RaceEvent['type'], who: number): number => seen.filter((e) => e.type === type && 'id' in e && e.id === who).length;
  return { race, run, spill, count };
}

test.each(['jeep', 'bike', 'truck', 'tanker'] as const)('fire sets the tyres of a %s alight, they pop once, and new ones are on later', (kind) => {
  const { race, run, spill, count } = stand(['buggy', kind]);
  const v = race.racers[1].vehicle;
  spill('flames', 0, 20);
  run(0.2);
  expect(v.scorched).toBeGreaterThan(0);
  run(FIRE.pops - 0.4);
  expect(v.flat).toBe(0);
  run(0.5);
  expect(v.flat).toBeGreaterThan(0);
  // The bang has blown the fire out.
  expect(v.scorched).toBe(0);
  run(0.3);
  expect(v.round).toBeCloseTo(FLAT.rim);
  run(FIRE.burns + FIRE.scorch + FLAT.seconds + 1);
  expect([v.scorched, v.flat, v.round]).toEqual([0, 0, 1]);
  expect(count('pop', 1)).toBeGreaterThan(0);
  expect(race.racers[1].ragdoll).toBeNull();
  race.dispose();
});

test('no fire does anything to the car that leaves it, whoever lit it', () => {
  const { race, run, spill, count } = stand(['buggy', 'buggy']);
  spill('flames', 0, 20);
  spill('pools', 0, 22);
  run(FIRE.pops + 1);
  expect(race.moves.pools[0].lit).toBeDefined();
  expect([race.racers[1].vehicle.scorched, count('pop', 1)]).toEqual([0, 0]);
  race.dispose();
});

test.each([['a person', true], ['a bot', false]] as const)('flat tyres of %s lose much of their grip', (_, own) => {
  const turned = (flat: number): number => {
    const { race } = stand(['jeep']);
    const v = race.racers[0].vehicle;
    v.pro = own;
    v.place(v.pos, Math.atan2(v.fwd.x, v.fwd.z), 22);
    v.flat = flat;
    const from = { ...v.body.linvel() };
    for (let t = 0; t < 60; t++) {
      v.step(DT, { throttle: 0, brake: 0, steer: 1, handbrake: false });
      race.world.step();
      v.after(DT);
    }
    const to = v.body.linvel();
    race.dispose();
    return Math.abs(Math.atan2(from.x * to.z - from.z * to.x, from.x * to.x + from.z * to.z));
  };
  expect(turned(3)).toBeLessThan(turned(0) * 0.75);
});

test('a flame at one end of a trail of oil sets all of it on fire, which burns whoever is in it, also the tanker', () => {
  const { race, run, spill } = stand(['buggy', 'jeep', 'tanker'], 40);
  const trail = Array.from({ length: 34 }, (_, i) => spill('pools', 2, 2 + i * OIL.gap));
  const other = spill('pools', 2, 110);
  run(0.3);
  expect(trail.some((p) => p.lit)).toBe(false);
  expect(race.racers[1].vehicle.oiled).toBeGreaterThan(0);
  spill('flames', 0, 2);
  run(DT);
  expect(trail[0].lit).toBeDefined();
  expect(trail[20].lit).toBeUndefined();
  run(3);
  expect(trail.every((p) => p.lit?.by === 0)).toBe(true);
  expect(other.lit).toBeUndefined();
  for (const id of [1, 2]) expect(race.racers[id].vehicle.scorched, `racer ${id}`).toBeGreaterThan(0);
  // It burns now, so nobody slides on it.
  expect(race.racers[1].vehicle.oiled).toBe(0);
  run(OIL.burns + 0.5);
  expect(race.moves.pools).toEqual([other]);
  race.dispose();
});

test('burning tyres set the oil on fire that they touch', () => {
  const { race, run, spill } = stand(['buggy', 'jeep', 'tanker']);
  spill('flames', 0, 20);
  run(0.2);
  race.moves.flames.length = 0;
  const p = spill('pools', 2, 20);
  run(0.1);
  expect(p.lit?.by).toBe(0);
  race.dispose();
});

test('the river puts the fire out before the tyres pop', () => {
  const { race, run, spill, count } = stand(['buggy', 'jeep']);
  const v = race.racers[1].vehicle;
  const { track } = race;
  spill('flames', 0, 20);
  run(0.5);
  expect(v.scorched).toBeGreaterThan(0);
  const wet = [track.main, ...track.branches].flatMap((r) => r.samples).find((p) => p.solid && track.heightAt(p.x, p.z) < WATER_Y - 0.4)!;
  // They drive in, and are not put there, which would give them new tyres.
  v.body.setTranslation(v3(wet.x, track.heightAt(wet.x, wet.z) + 1, wet.z), true);
  run(FIRE.pops + 1);
  expect([v.scorched, v.flat, count('pop', 1), count('doused', 1)]).toEqual([0, 0, 0, 1]);
  race.dispose();
});

test('the duck pond of the fair puts it out as well', () => {
  const race = new Race(trackOf('carnival'), ['jeep'], 5, 3, 1);
  while (race.time < 1) race.step();
  const { x, z } = race.track.map.fair!.pond;
  const v = race.racers[0].vehicle;
  v.place(v3(x, race.track.heightAt(x, z) + SPECS.jeep.wheelR + 0.6, z), 0, 0);
  Object.assign(v, { scorched: 1, oiled: 1 });
  for (let i = 0; i < 30; i++) race.step();
  expect([v.scorched, v.oiled]).toEqual([0, 0]);
  race.dispose();
});

test('others see the flat tyres that the own computer of somebody reports, and only those', () => {
  const [here, there] = [stand(['buggy', 'jeep']), stand(['buggy', 'jeep'])];
  const [mine, copy] = [here.race.racers[1], there.race.racers[1]];
  copy.remote = true;
  const tell = (): void => there.race.follow(copy, readMine(writeMine(mine, 1, 1, 0))!.me, 0);
  // It burns there only, so nothing pops.
  there.spill('flames', 0, 20);
  there.run(FIRE.pops + 0.5, tell);
  expect([copy.vehicle.flat, copy.vehicle.scorched]).toEqual([0, 0]);
  mine.vehicle.flat = FLAT.seconds;
  there.run(1, tell);
  expect(copy.vehicle.flat).toBeGreaterThan(0);
  expect(there.count('pop', 1)).toBe(1);
  mine.vehicle.flat = 0;
  there.run(DT, tell);
  expect(copy.vehicle.flat).toBe(0);
  for (const { race } of [here, there]) race.dispose();
});

test('oil that somebody sets alight with burning tyres burns for everybody, also where they seem to have missed the fire', () => {
  const [here, there] = [stand(['buggy', 'jeep', 'tanker']), stand(['buggy', 'jeep', 'tanker'])];
  const [mine, copy] = [here.race.racers[1], there.race.racers[1]];
  copy.remote = true;
  here.spill('flames', 0, 20);
  here.run(0.2);
  const oil = there.spill('pools', 2, 20);
  there.run(0.2, () => there.race.follow(copy, readMine(writeMine(mine, 1, 1, 0))!.me, 0));
  expect(copy.vehicle.scorched).toBeGreaterThan(0);
  expect(oil.lit?.by).toBe(0);
  for (const { race } of [here, there]) race.dispose();
});

test('a flame in the duck pond does not light the tyres again and again', () => {
  const race = new Race(trackOf('carnival'), ['buggy', 'jeep'], 5, 3, 2);
  while (race.time < 1) race.step();
  const { x, z } = race.track.map.fair!.pond;
  const v = race.racers[1].vehicle;
  v.place(v3(x, race.track.heightAt(x, z) + SPECS.jeep.wheelR + 0.6, z), 0, 0);
  for (let i = 0; i < 30; i++) race.step();
  v.scorched = 1;
  race.moves.flames.push({ id: 1e6, owner: 0, pos: v3(v.pos.x, race.track.heightAt(v.pos.x, v.pos.z), v.pos.z), born: race.time, age: 0 });
  race.events = [];
  for (let i = 0; i < 60; i++) race.step();
  expect(race.events.filter((e) => e.type === 'doused')).toHaveLength(1);
  expect(v.scorched).toBe(0);
  race.dispose();
});

test('new tyres that catch fire at once do not pop at once', () => {
  const { race, run, count } = stand(['buggy', 'jeep']);
  const v = race.racers[1].vehicle;
  run(FIRE.pops + FLAT.seconds + 1, () => (v.scorched = FIRE.scorch));
  expect(count('pop', 1)).toBe(1);
  run(FIRE.pops, () => (v.scorched = FIRE.scorch));
  expect(count('pop', 1)).toBe(2);
  race.dispose();
});

test('flat tyres are slower with a boost as well', () => {
  const fastest = (flat: number): number => {
    const race = new Race(trackOf('yard'), ['jeep'], 5, undefined, undefined, undefined, 'test');
    const v = race.racers[0].vehicle;
    v.pro = true;
    v.place(v3(-150, race.track.heightAt(-150, 0) + 1.1, 0), Math.PI / 2, 24);
    let most = 0;
    for (let i = 0; i < 120; i++) {
      Object.assign(v, { nitro: 1, nitroTop: 1.2, flat });
      race.racers[0].controls.throttle = 1;
      race.step();
      most = Math.max(most, v.speed);
    }
    race.dispose();
    return most;
  };
  expect(fastest(3)).toBeLessThan(fastest(0) - 2);
});

test('burning tyres hold, pull and boost as well as cold ones, until they pop', () => {
  const drive = (scorched: number): { speed: number; turned: number; lit: boolean } => {
    const race = new Race(trackOf('yard'), ['jeep'], 5, undefined, undefined, undefined, 'test');
    const [r] = race.racers;
    const v = r.vehicle;
    v.pro = true;
    v.place(v3(-150, race.track.heightAt(-150, 0) + 1.1, 0), Math.PI / 2, 24);
    Object.assign(v, { scorched });
    r.fuel = 1;
    let lit = false;
    for (let i = 0; i < 120; i++) {
      Object.assign(r.controls, { throttle: 1, boost: true, steer: i > 60 ? 1 : 0 });
      race.step();
      lit ||= v.lit;
    }
    const { x, z } = v.fwd;
    race.dispose();
    return { speed: v.speed, turned: Math.atan2(x, z), lit };
  };
  const [cold, hot] = [drive(0), drive(3)];
  expect(hot).toEqual(cold);
  expect(hot.lit).toBe(true);
});

test.each([['a phone', true, 70, 2], ['a computer', false, 190, 4]] as const)('%s shows the whole trail of fire', (_, few, most, tongues) => {
  const { race, spill } = stand(['buggy']);
  const models = new MoveModels(race, few);
  const shown = (): number[] => {
    models.draw(1, []);
    return models.group.children.flatMap((o) => {
      const geo = (o as Mesh).geometry as InstancedBufferGeometry | undefined;
      return geo?.attributes.iAt ? [geo.instanceCount] : [];
    });
  };
  for (let i = 0; i < 22; i++) spill('flames', 0, 20 + i * FIRE.gap);
  expect(shown()).toEqual([22, 22 * tongues]);
  for (let i = 22; i < 200; i++) spill('flames', 0, 20);
  expect(shown()).toEqual([most, most * tongues]);
  models.dispose();
});
