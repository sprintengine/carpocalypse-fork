import { beforeAll, expect, test, vi } from 'vitest';
import { readMine, writeMine } from '../src/net/wire';
import { RULES } from '../src/sim/flags';
import { trackOf } from '../src/sim/maps';
import { FIRE, MOVES } from '../src/sim/moves';
import { DT, initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import { add, v3 } from '../src/sim/vec';
import { KINDS, type VehicleKind } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

/** Two people alone on the canyon road, the second one `gap` metres in front of the first and `side` metres to the right. */
function pair(kind: VehicleKind, other: VehicleKind, gap: number, speed = 18, side = 0) {
  const race = new Race(trackOf('canyon'), [kind, other], 5, 3, 2);
  while (race.time < 4) race.step();
  const [a, b] = race.racers;
  const p = race.track.sampleAt(race.track.main, 60);
  const at = (d: number, lane: number) => {
    const [x, z] = [p.x + p.tx * d - p.tz * lane, p.z + p.tz * d + p.tx * lane];
    return add(v3(x, 0, z), v3(0, race.track.heightAt(x, z) + 1, 0));
  };
  const yaw = Math.atan2(p.tx, p.tz);
  a.vehicle.place(at(0, 0), yaw, speed);
  b.vehicle.place(at(gap, side), yaw, speed);
  a.controls.throttle = b.controls.throttle = 0.7;
  race.events = [];
  const seen: RaceEvent[] = [];
  let high = 0;
  const run = (seconds: number, each: () => void = () => {}): void => {
    for (let t = 0; t < seconds; t += DT) {
      race.step();
      each();
      seen.push(...race.events);
      race.events = [];
    }
  };
  /** How high somebody gets above the ground in the next seconds. */
  const flies = (r: Racer, seconds: number): number => {
    high = 0;
    run(seconds, () => (high = Math.max(high, r.vehicle.pos.y - race.track.heightAt(r.vehicle.pos.x, r.vehicle.pos.z))));
    return high;
  };
  const press = (r = a): void => void Object.assign(r, { charge: 1, controls: { ...r.controls, move: true } });
  const struck = (): RaceEvent[] => seen.filter((e) => e.type === 'struck');
  return { race, a, b, seen, run, flies, press, struck };
}
const harmed = (seen: RaceEvent[], id: number): boolean => seen.some((e) => (e.type === 'wheel' || e.type === 'thrown') && e.id === id);

test.each(KINDS)('a %s uses its move once, and has to wait for the next one', (kind) => {
  const { race, a, seen, run, press } = pair(kind, 'jeep', 60);
  a.charge = 0.9;
  a.controls.move = true;
  run(0.1);
  expect(seen.filter((e) => e.type === 'move')).toHaveLength(0);
  press();
  run(0.1);
  a.controls.move = true;
  run(MOVES[kind].again - 1, () => (a.controls.move = true));
  expect(seen.filter((e) => e.type === 'move')).toMatchObject([{ id: 0, move: MOVES[kind].move }]);
  race.dispose();
});

test.each(KINDS)('a missile from the jeep hits a %s ahead, and breaks something or shakes a rider', (kind) => {
  const { race, a, b, seen, run, press, struck } = pair('jeep', kind, 35, 18, 3);
  expect(race.moves.target(a)?.id).toBe(1);
  press();
  run(2.5);
  expect(struck()).toMatchObject([{ id: 1, by: 0, move: 'missile' }]);
  // A rider may stay on, but not without a jolt.
  if (kind !== 'bike') expect(harmed(seen, b.id)).toBe(true);
  expect(seen).toContainEqual(expect.objectContaining({ type: 'blast', id: a.id }));
  expect(harmed(seen, a.id)).toBe(false);
  expect(race.moves.missiles).toHaveLength(0);
  expect(seen).toContainEqual({ type: 'style', id: 0, way: 'move' });
  race.dispose();
});

test('a bike jumps over a missile that is after it, and over a truck', () => {
  const { race, b, run, press, struck, seen } = pair('jeep', 'bike', 45);
  press();
  run(DT, undefined);
  // It is 45 m away at first, and gets closer by 20 to 30 m in a second.
  while (race.moves.missiles.length && Math.hypot(race.moves.missiles[0].pos.x - b.vehicle.pos.x, race.moves.missiles[0].pos.z - b.vehicle.pos.z) > 12) run(DT);
  press(b);
  run(2);
  expect(struck()).toHaveLength(0);
  expect(harmed(seen, 1)).toBe(false);
  race.dispose();

  const over = pair('bike', 'truck', 16, 20);
  over.b.vehicle.place(over.b.vehicle.pos, Math.atan2(over.b.vehicle.fwd.x, over.b.vehicle.fwd.z), 4);
  over.b.controls.throttle = 0;
  over.press();
  expect(over.flies(over.a, 0.9)).toBeGreaterThan(3);
  over.run(1.5);
  expect(over.seen.some((e) => e.type === 'thrown')).toBe(false);
  // The jets do the work, so nobody is paid for it.
  expect(over.seen.some((e) => e.type === 'style' && e.way === 'air')).toBe(false);
  over.race.dispose();
});

test.each(KINDS)('the bumper of a truck throws a %s in front of it into the air, and nobody further away', (kind) => {
  const near = pair('truck', kind, 6);
  near.press();
  expect(near.flies(near.b, 1.2)).toBeGreaterThan(3.5);
  expect(near.struck()).toMatchObject([{ id: 1, by: 0, move: 'flip' }]);
  near.race.dispose();
  for (const [gap, side] of [[14, 0], [0, 4], [-7, 0]]) {
    const far = pair('truck', kind, gap, 18, side);
    far.press();
    far.run(0.4);
    expect(far.struck(), `${gap} m ahead, ${side} m beside`).toHaveLength(0);
    far.race.dispose();
  }
});

test('a car dashes away, and whoever drives through its fire is slowed', () => {
  const { race, a, b, run, press, struck } = pair('buggy', 'jeep', -14, 24);
  a.controls.throttle = b.controls.throttle = 1;
  press();
  run(FIRE.seconds);
  expect(a.vehicle.speed).toBeGreaterThan(30);
  expect(a.vehicle.scorched).toBe(0);
  expect(race.moves.flames.length).toBeGreaterThan(8);
  run(1);
  expect(b.vehicle.scorched).toBeGreaterThan(0);
  expect(b.vehicle.speed).toBeLessThan(28);
  expect(struck()).toHaveLength(1);
  run(FIRE.burns);
  expect(race.moves.flames).toHaveLength(0);
  expect(b.vehicle.scorched).toBe(0);
  race.dispose();
});

test('everybody hears about a move once, and it hits the one that the player saw', () => {
  const [here, there] = [pair('truck', 'jeep', 6), pair('truck', 'jeep', 6)];
  // On the other computer the jeep is driven there, and it is a little further on than the player saw.
  there.a.remote = true;
  here.b.remote = true;
  const { pos, fwd } = there.b.vehicle;
  there.b.vehicle.body.setTranslation(add(pos, v3(fwd.x * 4, 0, fwd.z * 4)), true);
  here.press();
  for (let i = 0; i < 40; i++) {
    here.run(DT);
    if (i % 4 === 0) there.race.follow(there.a, readMine(writeMine(here.a, 1, 1, 0))!.me, 0);
    there.run(DT);
  }
  expect(there.seen.filter((e) => e.type === 'move')).toHaveLength(1);
  expect(there.struck()).toMatchObject([{ id: 1, by: 0 }]);
  expect(there.b.vehicle.grounded).toBe(0);
  here.race.dispose();
  there.race.dispose();
});

test('a move spares friends in capture the flag, and costs foes health', () => {
  const race = new Race(trackOf('ember'), ['truck', 'jeep', 'jeep', 'jeep'], 3);
  race.racers.forEach((r) => (r.bot = false));
  race.time = 0.01;
  const put = (id: number, x: number, z: number): void => race.racers[id].vehicle.place({ x, y: race.track.floorAt(x, 60, z) + 1, z }, 0, 0);
  const { x, z } = trackOf('ember').map.arena!.crossings[0];
  put(0, x, z);
  // One friend and one foe, side by side in front of the truck.
  put(2, x - 1.4, z + 5.5);
  put(1, x + 1.4, z + 5.5);
  for (const l of race.flags!.lives) l.safe = 0;
  Object.assign(race.racers[0], { charge: 1 });
  race.racers[0].controls.move = true;
  race.step();
  expect(race.events.filter((e) => e.type === 'struck')).toMatchObject([{ id: 1, by: 0 }]);
  expect(race.flags!.lives[1].health).toBeLessThan(RULES.health);
  // The two still rub against each other a little.
  expect(race.flags!.lives[2].health).toBeGreaterThan(RULES.health - 1);
  race.dispose();
});
