import { beforeAll, expect, test } from 'vitest';
import { Garage, keptFrom } from '../src/garage';
import { fitFrom, type Fit } from '../src/sim/addons';
import { mapsFor, trackOf, type MapId, type Mode } from '../src/sim/maps';
import { PIT, pitsOf, swapped } from '../src/sim/pit';
import { DT, initPhysics, Race } from '../src/sim/race';

beforeAll(initPhysics);

/** Drives this fit through the lane at full speed, from `u` of the way, `beside` metres from its middle. */
function through(fit: Fit, { map = 'canyon' as MapId, from = -0.3, beside = 0, mode = 'race' as Mode } = {}) {
  const race = new Race(trackOf(map), ['jeep'], 5, undefined, 1, undefined, mode);
  const [r] = race.racers;
  const { samples, lane, route } = pitsOf(race.track)[0];
  race.equip(0, fit);
  race.time = 5;
  const i = samples.length - 1;
  const p = from < 0 ? race.track.sampleAt(route, samples[0].s + from * PIT.long) : samples[Math.round(from * i)];
  const o = lane - Math.sign(lane) * beside;
  const [x, z] = [p.x - p.tz * o, p.z + p.tx * o];
  r.vehicle.place({ x, y: race.track.floorAt(x, p.y + 2, z) + 0.8, z }, Math.atan2(p.tx, p.tz), 32);
  let slowest = 99;
  const on: string[] = [];
  for (let t = 0; t < 4; t += DT) {
    const at = race.pits?.along(r, race.pits.lanes[0]) ?? null;
    // They stay in the lane, with the foot on the gas.
    const q = samples.reduce((a, b) => (Math.hypot(b.x - r.vehicle.pos.x, b.z - r.vehicle.pos.z) < Math.hypot(a.x - r.vehicle.pos.x, a.z - r.vehicle.pos.z) ? b : a));
    const off = (r.vehicle.pos.z - q.z) * q.tx - (r.vehicle.pos.x - q.x) * q.tz - o;
    const turn = Math.atan2(q.tz * r.vehicle.fwd.x - q.tx * r.vehicle.fwd.z, q.tx * r.vehicle.fwd.x + q.tz * r.vehicle.fwd.z);
    Object.assign(r.controls, { throttle: 1, steer: Math.max(-1, Math.min(1, turn * 2 - off * 0.15)) });
    if (at !== null && at > 0.5) slowest = Math.min(slowest, r.vehicle.speed);
    race.step();
    for (const e of race.events) if (e.type === 'pit') on.push(e.on);
    race.events = [];
  }
  const now = r.vehicle.fit;
  const bombs = [r.armed, r.spare];
  race.dispose();
  return { slowest, on, now, bombs };
}

test.each(mapsFor('race'))('%s has a pit lane on a straight and wide road', (map) => {
  const track = trackOf(map);
  const lanes = pitsOf(track);
  expect(lanes.length).toBeGreaterThan(0);
  for (const { samples, lane } of lanes) for (const p of samples) {
    expect(p.solid).toBe(true);
    expect(Math.abs(lane) + PIT.wide / 2).toBeLessThan(p.half + 0.01);
  }
});

test('the spare goes on, and what it replaces is the new spare', () => {
  expect(swapped({ tyres: 'soft', engine: 'tank', pit: 'chained' })).toEqual({ tyres: 'chained', engine: 'tank', pit: 'soft' });
  expect(swapped({ engine: 'tank', pit: 'chained' })).toEqual({ engine: 'tank', tyres: 'chained' });
  expect(swapped({ engine: 'tank' })).toEqual({ engine: 'tank' });
});

test('a spare that is fitted already, or that is a special move, is none', () => {
  expect(fitFrom({ tyres: 'soft', pit: 'soft' })).toEqual({ tyres: 'soft' });
  expect(fitFrom({ pit: 'other' })).toEqual({});
  expect(fitFrom({ pit: 'nonsense' })).toEqual({});
  expect(fitFrom({ tyres: 'soft', pit: 'chained' })).toEqual({ tyres: 'soft', pit: 'chained' });
});

test('whoever drives through it is slowed down and gets the spare', () => {
  const { slowest, on, now } = through({ tyres: 'soft', pit: 'chained' });
  expect(on).toEqual(['chained']);
  expect(slowest).toBeLessThan(PIT.top + 1);
  expect(now).toMatchObject({ tyres: 'chained', pit: 'soft' });
});

test('it does nothing for whoever has no spare, comes in too late, or drives past', () => {
  for (const [fit, how] of [[{ tyres: 'soft' }, {}], [{ tyres: 'soft', pit: 'chained' }, { from: 0.45 }], [{ tyres: 'soft', pit: 'chained' }, { beside: 6 }]] as [Fit, object][]) {
    const { slowest, on, now } = through(fit, how);
    expect(on).toEqual([]);
    expect(slowest).toBeGreaterThan(PIT.top + 3);
    expect(now.tyres).toBe('soft');
  }
});

test.each(['flags', 'last', 'convoy'] as const)('there is none in %s', (mode) => {
  const race = new Race(trackOf(mapsFor(mode)[0]), [], 1, undefined, undefined, undefined, mode);
  expect(race.pits).toBeNull();
  race.dispose();
});

test('the garage keeps a spare for each vehicle, and only what they own and have not fitted', () => {
  let kept = JSON.stringify({ dollars: 0, bought: ['tank'], fits: { jeep: { tyres: 'chained', pit: 'solid' }, truck: { pit: 'chained' } } });
  expect(keptFrom(kept).fits).toEqual({ jeep: { tyres: 'chained' } });
  const garage = new Garage({ getItem: () => kept, setItem: (_, v) => (kept = v) });
  expect(garage.spares).toEqual(['charger', 'tank', 'ram']);
  garage.mount('pit', 'solid');
  expect(garage.gear.pit).toBeUndefined();
  garage.mount('pit', 'tank');
  expect(garage.gear).toMatchObject({ tyres: 'chained', pit: 'tank' });
  // It goes on right away, so nothing is left to bring along.
  garage.mount('engine', 'tank');
  expect(garage.gear).toEqual({ tyres: 'chained', engine: 'tank' });
  garage.mount('pit', 'charger');
  garage.mount('pit', null);
  expect(garage.gear.pit).toBeUndefined();
});

test('the bomb rack brings its second bomb along, and without the repair kit there is a bomb again where everybody has one', () => {
  expect(through({ pit: 'rack' }).bombs).toEqual([true, false]);
  expect(through({ body: 'jack' }).bombs).toEqual([false, false]);
  expect(through({ body: 'jack', pit: 'ram' }).bombs).toEqual([false, false]);
});
