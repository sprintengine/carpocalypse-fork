import { beforeAll, expect, test, vi } from 'vitest';
import { SKILL } from '../src/sim/moves';
import { DT, initPhysics, type RaceEvent } from '../src/sim/race';
import { add, v3 } from '../src/sim/vec';
import { KINDS } from '../src/sim/vehicle';
import { pair } from './pair';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

const skilled = (seen: RaceEvent[]): RaceEvent[] => seen.filter((e) => e.type === 'skill');

test('a missile locks on to whoever stays in the bracket for a second', () => {
  for (const [wait, locked] of [[SKILL.lock.hold - 0.3, false], [SKILL.lock.hold + 0.2, true]] as const) {
    const { race, a, seen, run, press } = pair('jeep', 'jeep', 35);
    a.charge = 1;
    run(wait);
    expect(race.moves.locked(a)).toBe(locked);
    press();
    run(0.05);
    expect(race.moves.missiles[0].locked).toBe(locked);
    expect(skilled(seen)).toHaveLength(locked ? 1 : 0);
    race.dispose();
  }
});

test.each(KINDS)('a bike that lands on a %s stomps it', (kind) => {
  const { race, a, b, seen, run, press } = pair('bike', kind, 12);
  press();
  run(0.1);
  const { x, y, z } = b.vehicle.pos;
  a.vehicle.place(add(v3(x, y, z), v3(0, 5, 0)), Math.atan2(b.vehicle.fwd.x, b.vehicle.fwd.z), kind === 'bike' ? 21 : 18);
  run(2);
  expect(skilled(seen)).toMatchObject([{ id: 0 }]);
  const big = kind === 'truck' || kind === 'tanker';
  expect(seen.some((e) => e.type === (big ? 'wheel' : 'thrown') && e.id === 1)).toBe(true);
  expect(seen.some((e) => e.type === 'thrown' && e.id === 0)).toBe(false);
  race.dispose();
});

test('a bike that did not use its jets stomps nobody', () => {
  const { race, a, b, seen, run } = pair('bike', 'jeep', 12);
  a.used = 99;
  const { x, y, z } = b.vehicle.pos;
  a.vehicle.place(v3(x, y + 5, z), Math.atan2(b.vehicle.fwd.x, b.vehicle.fwd.z), 18);
  run(1);
  expect(skilled(seen)).toHaveLength(0);
  race.dispose();
});

test('a dash close past somebody burns their tyres and lasts longer, and one with room between them does not', () => {
  const burst = (side: number): { hits: number; lasts: number } => {
    const { race, a, b, seen, run, press } = pair('buggy', 'jeep', 6, 20, side);
    b.vehicle.body.setLinvel(v3(b.vehicle.fwd.x * 10, 0, b.vehicle.fwd.z * 10), true);
    b.controls.throttle = 0.2;
    press();
    let lasts = 0;
    run(3, () => (lasts += a.vehicle.nitro > 0 ? DT : 0));
    const hits = skilled(seen).length;
    race.dispose();
    return { hits, lasts };
  };
  const [near, far] = [burst(2.9), burst(5.5)];
  expect([near.hits, far.hits]).toEqual([1, 0]);
  expect(near.lasts).toBeGreaterThan(far.lasts + 0.3);
});

test('a bumper that swings at the last moment throws them much further', () => {
  const thrown = (rush: number): { hits: number; far: number } => {
    const { race, b, seen, run, press } = pair('truck', 'jeep', 6.2, 20);
    b.vehicle.body.setLinvel(v3(b.vehicle.fwd.x * (20 - rush), 0, b.vehicle.fwd.z * (20 - rush)), true);
    press();
    run(0.05);
    const { x, z } = b.vehicle.body.linvel();
    const hits = skilled(seen).length;
    race.dispose();
    return { hits, far: Math.hypot(x, z) - (20 - rush) };
  };
  const [slow, fast] = [thrown(1), thrown(10)];
  expect([slow.hits, fast.hits]).toEqual([0, 1]);
  expect(fast.far).toBeGreaterThan(slow.far + 4);
});

test('the boost of a tanker lights its oil under whoever is in it', () => {
  const { race, a, b, seen, run, press } = pair('tanker', 'jeep', -16);
  a.controls.boost = false;
  press();
  for (let i = 0; i < 240 && !b.vehicle.oiled; i++) run(DT);
  expect(b.vehicle.oiled).toBeGreaterThan(0);
  a.fuel = 1;
  run(0.5, () => (a.controls.boost = true));
  expect(skilled(seen)).toMatchObject([{ id: 0, move: 'oil' }]);
  expect(b.vehicle.scorched).toBeGreaterThan(0);
  race.dispose();
});
