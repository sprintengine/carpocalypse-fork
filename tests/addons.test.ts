import { beforeAll, describe, expect, test, vi } from 'vitest';
import { ADDONS_OF, CHARGER, fitFrom, fitOf, REDLINE, SLOTS, TANK, type Fit } from '../src/sim/addons';
import { BITES, CAST } from '../src/sim/cast';
import { trackOf } from '../src/sim/maps';
import { BARRELS, MOVES, OTHERS, RING, SLAM, waits } from '../src/sim/moves';
import { DT, initPhysics, Race } from '../src/sim/race';
import { raced } from '../src/sim/real';
import { len } from '../src/sim/vec';
import { KINDS, RACING, SPECS, type VehicleKind } from '../src/sim/vehicle';
import { STATS, stats } from '../src/stats';
import { pair } from './pair';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

/** The same pair, with add-ons on the first and on the second of them. */
function fitted(kind: VehicleKind, other: VehicleKind, gap: number, [mine, theirs]: [Fit, Fit?], speed = 18, side = 0) {
  const p = pair(kind, other, gap, speed, side);
  p.race.equip(0, mine);
  p.race.equip(1, theirs ?? {});
  return p;
}
const OTHER: Fit = { move: 'other' };

test('only add-ons that exist get through, each in its own slot', () => {
  expect(fitFrom({ tyres: 'ram', engine: 'tank', body: 7, move: 'other', wheels: 'solid' })).toEqual({ engine: 'tank', move: 'other' });
  for (const x of [null, undefined, 'tank', 4, []]) expect(fitFrom(x)).toEqual({});
});

test('bots pick what suits them: the furious ones attack and the calm ones play it safe', () => {
  const builds = CAST.map((c, id) => ({ ...c, fit: fitOf(c, c.kind, id) }));
  const angry = builds.filter((b) => b.temper > 0.75);
  const calm = builds.filter((b) => b.temper < 0.35);
  expect(Math.min(angry.length, calm.length)).toBeGreaterThan(2);
  for (const b of angry) expect(['ram', 'rack']).toContain(b.fit.body);
  for (const b of calm) expect(['magnet', 'jack']).toContain(b.fit.body);
  // A truck has nothing but its chains.
  for (const b of builds.filter((c) => c.kind === 'truck')) expect(b.fit.tyres).toBeUndefined();
  // Between all of them there is something of everything.
  for (const s of SLOTS) for (const a of ADDONS_OF[s]) expect(builds.some((b) => b.fit[s] === a), a).toBe(true);
});

test('no add-on only has a good side as far as the bars show it, and none raises the top speed', () => {
  for (const mode of ['race', 'flags'] as const) for (const kind of KINDS) {
    const bare = stats(kind, {}, mode);
    for (const s of SLOTS) for (const a of ADDONS_OF[s]) {
      const now = stats(kind, { [s]: a }, mode);
      expect(now.speed, a).toBeLessThanOrEqual(bare.speed);
      for (const q of STATS) expect(now[q]).toBeGreaterThanOrEqual(9.9);
      for (const q of STATS) expect(now[q]).toBeLessThanOrEqual(100.1);
    }
  }
});

test('the bars of the garage follow the numbers that the vehicles drive with', () => {
  for (const [mode, specs] of [['race', (k: VehicleKind) => raced(k).top], ['test', (k: VehicleKind) => RACING[k].vmax], ['flags', (k: VehicleKind) => SPECS[k].vmax]] as const) {
    const order = (of: (k: VehicleKind) => number): VehicleKind[] => [...KINDS].sort((a, b) => of(a) - of(b));
    expect(order((k) => stats(k, {}, mode).speed)).toEqual(order(specs));
  }
});

describe('engines', () => {
  test('change how long the special move takes and how long the boost lasts', () => {
    const last = (engine?: Fit['engine']): number => {
      const { race, a, run } = fitted('jeep', 'jeep', 200, [{ engine }]);
      Object.assign(a, { fuel: 1 });
      a.controls.boost = true;
      let lit = 0;
      run(8, () => {
        a.controls.boost = true;
        if (a.vehicle.lit && a.fuel) lit += DT;
      });
      race.dispose();
      return lit;
    };
    const [usual, charger, tank] = [last(), last('charger'), last('tank')];
    expect(charger).toBeLessThan(usual * 0.85);
    expect(tank).toBeGreaterThan(usual * 1.15);
    const { race, a } = fitted('jeep', 'jeep', 60, [{ engine: 'charger' }]);
    expect(waits(a)).toBeCloseTo(MOVES.jeep.again * CHARGER.again);
    race.equip(0, { engine: 'tank', move: 'other' });
    expect(waits(a)).toBeCloseTo(OTHERS.jeep.again * TANK.again);
    race.dispose();
  });

  test('a red line engine boosts on for a while without any boost left, and then cuts out', () => {
    const { race, a, seen, run } = fitted('jeep', 'jeep', 200, [{ engine: 'redline' }]);
    Object.assign(a, { fuel: 0.2 });
    let over = 0;
    run(4, () => {
      a.controls.boost = true;
      if (a.vehicle.lit && !a.fuel) over += DT;
    });
    expect(over).toBeGreaterThan(REDLINE.lasts * 0.8);
    expect(over).toBeLessThan(REDLINE.lasts * 1.2);
    expect(seen.filter((e) => e.type === 'stall')).toHaveLength(1);
    race.dispose();
  });

  test('whoever lets go in time does not lose the engine', () => {
    const { race, a, seen, run } = fitted('jeep', 'jeep', 200, [{ engine: 'redline' }]);
    Object.assign(a, { fuel: 0.2 });
    run(4, () => (a.controls.boost = a.vehicle.heat < 0.6));
    expect(seen.some((e) => e.type === 'stall')).toBe(false);
    race.dispose();
  });
});

test('a bomb rack holds two bombs, and a repair kit takes the place of the only one', () => {
  const { race, a, b, seen, run } = fitted('jeep', 'jeep', 200, [{ body: 'rack' }, { body: 'jack' }]);
  race.time = 30;
  for (let i = 0; i < 3; i++) {
    for (const r of [a, b]) Object.assign(r, { fuel: 1 }).controls.bomb = true;
    run(2);
  }
  expect(seen.filter((e) => e.type === 'drop').map((e) => 'id' in e && e.id)).toEqual([0, 0]);
  race.dispose();
});

test('fire does nothing to solid tyres', () => {
  const { race, b, run, press } = fitted('buggy', 'jeep', -10, [{}, { tyres: 'solid' }]);
  press();
  let burnt = false;
  run(3, () => (burnt ||= b.vehicle.scorched > 0));
  expect(burnt).toBe(false);
  race.dispose();
});

test('stunt wings steer in the air, also straight up', () => {
  const { race, a, run } = fitted('jeep', 'jeep', 200, [{ body: 'wings' }]);
  const { x, y, z } = a.vehicle.pos;
  a.vehicle.place({ x, y: y + 12, z }, 0, 0);
  const way = Math.atan2(a.vehicle.fwd.x, a.vehicle.fwd.z);
  run(0.8, () => (a.controls.steer = 1));
  expect(Number.isFinite(a.vehicle.pos.x + a.vehicle.pos.z)).toBe(true);
  expect(Math.abs(Math.atan2(a.vehicle.fwd.x, a.vehicle.fwd.z) - way)).toBeGreaterThan(0.3);
  race.dispose();
});

describe('the other special moves', () => {
  test.each(KINDS)('a %s uses its other one instead', (kind) => {
    const { race, seen, run, press } = fitted(kind, 'jeep', 60, [OTHER]);
    press();
    run(0.2);
    expect(seen.filter((e) => e.type === 'move')).toMatchObject([{ id: 0, move: OTHERS[kind].move }]);
    race.dispose();
  });

  test('two small rockets slow somebody down, and cost no wheel', () => {
    const { race, b, seen, run, press, struck } = fitted('jeep', 'jeep', 30, [OTHER]);
    press();
    run(0.05);
    expect(race.moves.missiles).toHaveLength(2);
    let dazed = false;
    run(2.5, () => (dazed ||= b.vehicle.dazed > 0));
    expect(struck()).not.toHaveLength(0);
    expect(dazed).toBe(true);
    expect(seen.some((e) => e.type === 'wheel')).toBe(false);
    race.dispose();
  });

  test('a glide stays in the air for longer than a jump', () => {
    const air = (fit: Fit): number => {
      const { race, a, run, press } = fitted('bike', 'jeep', 200, [fit]);
      press();
      let [up, landed] = [0, false];
      run(0.3);
      run(5, () => {
        landed ||= a.vehicle.grounded > 0;
        if (!landed) up += DT;
      });
      race.dispose();
      return up;
    };
    expect(air(OTHER)).toBeGreaterThan(air({}) * 1.4);
  });

  test('a ring of fire burns whoever is beside the car, but nobody further away', () => {
    for (const [side, burns] of [[2.8, true], [9, false]] as const) {
      const { race, a, b, run, press } = fitted('buggy', 'jeep', 0, [OTHER], 10, side);
      // Uses are counted up to sixteen and then from zero again.
      a.uses = 15;
      press();
      let burnt = false;
      run(0.6, () => (burnt ||= b.vehicle.scorched > 0));
      expect(burnt, String(side)).toBe(burns);
      expect(race.moves.ringed(a)).toBe(true);
      run(RING.seconds);
      expect(race.moves.ringed(a)).toBe(false);
      race.dispose();
    }
  });

  test('a slam pushes away who is in front, and nobody beside it, behind it or out of its reach', () => {
    // Half a truck and half a jeep are 4.3 m, and the rest is the road between them.
    for (const gap of [-4.6, -5.5, -7, 7, -8.5, 8.5]) {
      const near = gap > 0 && gap - 4.3 < SLAM.far;
      const { race, b, run, press, struck } = fitted('truck', 'jeep', gap, [OTHER], 0);
      const before = b.vehicle.body.linvel();
      press();
      run(0.05);
      const after = b.vehicle.body.linvel();
      const along = (after.x - before.x) * race.racers[0].vehicle.fwd.x + (after.z - before.z) * race.racers[0].vehicle.fwd.z;
      expect(struck().length, String(gap)).toBe(near ? 1 : 0);
      if (near) expect(along * Math.sign(gap)).toBeGreaterThan(4);
      race.dispose();
    }
  });

  test('a slam pushes less at the edge of its reach', () => {
    const push = (gap: number): number => {
      const { race, b, run, press } = fitted('truck', 'jeep', gap, [OTHER]);
      const { fwd } = race.racers[0].vehicle;
      const along = (): number => b.vehicle.body.linvel().x * fwd.x + b.vehicle.body.linvel().z * fwd.z;
      const before = along();
      press();
      run(0.02);
      const pushed = along() - before;
      race.dispose();
      return pushed;
    };
    expect(push(4.8)).toBeGreaterThan(7);
    expect(push(7)).toBeLessThan(push(4.8) * 0.75);
    expect(push(8)).toBeLessThan(1);
  });

  test('three barrels roll out behind the tanker, and blow up on whoever they meet', () => {
    const { race, a, b, seen, run, press, struck } = fitted('tanker', 'jeep', -45, [OTHER], 20);
    press();
    run(BARRELS.every * BARRELS.count + 0.1);
    expect(race.moves.barrels.length).toBe(BARRELS.count);
    for (const q of race.moves.barrels) {
      expect(len(q.vel)).toBeLessThan(a.vehicle.speed);
      expect(q.pos.y - race.track.heightAt(q.pos.x, q.pos.z)).toBeLessThan(2.5);
    }
    b.controls.throttle = 1;
    run(BARRELS.lasts + 1);
    expect(race.moves.barrels).toHaveLength(0);
    expect(struck().length).toBeGreaterThan(0);
    expect(seen.some((e) => e.type === 'blast')).toBe(true);
    race.dispose();
  });
});

test('nobody has add-ons in a heist, and whoever takes over a race gets no new bomb for it', () => {
  const heist = new Race(trackOf('scrapyard'), [], 5, undefined, undefined, undefined, 'heist');
  heist.equip(0, { engine: 'tank' });
  expect(heist.fits.every((f) => !Object.values(f).some(Boolean))).toBe(true);
  heist.dispose();
  const { race, a } = fitted('jeep', 'jeep', 60, [{}]);
  a.armed = false;
  race.equip(0, { body: 'rack' }, true);
  expect([a.armed, a.spare]).toEqual([false, false]);
  race.dispose();
});

test.each([['race', 'canyon'], ['last', 'canyon'], ['flags', 'ember']] as const)('in %s bots drive stock vehicles on easy and medium, and have add-ons on hard and in carnage', (mode, map) => {
  const have = BITES.map((bite) => {
    const race = new Race(trackOf(map), ['jeep'], 3, undefined, undefined, bite, mode);
    const fits = race.fits.filter((_, id) => race.racers[id].bot);
    race.dispose();
    return fits.filter((fit) => Object.values(fit).some(Boolean)).length / fits.length;
  });
  expect(have).toEqual([0, 0, 1, 1]);
});
