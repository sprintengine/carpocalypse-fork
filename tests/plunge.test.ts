import { beforeAll, expect, test } from 'vitest';
import { mapsFor, trackOf, type Mode } from '../src/sim/maps';
import { cliffAt, GULLY, LAND, toWorld } from '../src/sim/chasm';
import { Fall, STONES } from '../src/sim/plunge';
import { buildProps } from '../src/sim/props';
import { DT, initPhysics, Race } from '../src/sim/race';
import { KINDS, SPECS, type VehicleKind } from '../src/sim/vehicle';
import { HOME, racing, WIFI } from './network';

beforeAll(initPhysics);

const fall = (speed: number, kind: VehicleKind, id: number): Fall => {
  const f = new Fall({ speed, lane: ((id % 5) - 2) / 2.5, turn: ((id % 3) - 1) * 0.1 }, SPECS[kind], 1000, id, trackOf('canyon').chasm!);
  f.until(99);
  return f;
};
const mean = (all: number[]): number => all.reduce((a, b) => a + b, 0) / all.length;

test('everybody sees the same fall, and no two falls are the same', () => {
  const [a, b, c] = [fall(30, 'jeep', 3), fall(30, 'jeep', 3), fall(30, 'jeep', 4)];
  expect(a.path).toEqual(b.path);
  expect([a.metres, a.ends, a.smashes]).toEqual([b.metres, b.ends, b.smashes]);
  expect(c.metres).not.toBe(a.metres);
});

test('however fast they come, cars tumble for some seconds, hit the rocks often and stay on the land', () => {
  const slow: number[] = [];
  const fast: number[] = [];
  const tumbles: number[] = [];
  for (const [speed, far] of [[0, []], [12, slow], [40, []], [90, fast]] as const) {
    for (const kind of KINDS) for (let id = 0; id < 4; id++) {
      const f = fall(speed, kind, id);
      expect(f.done && Number.isFinite(f.metres)).toBe(true);
      (far as number[]).push(f.metres!);
      tumbles.push(f.ends - f.smashes[0].t);
      expect(f.smashes.length).toBeGreaterThan(2);
      const [x, , z] = f.path.slice(-7);
      expect(Math.abs(x)).toBeLessThan(LAND.half - 5);
      expect(z).toBeGreaterThan(20);
      expect(z).toBeLessThan(LAND.to - 20);
    }
  }
  // Five to ten seconds is what it is made for.
  expect(mean(tumbles)).toBeGreaterThan(5);
  expect(mean(tumbles)).toBeLessThan(12);
  expect(Math.max(...tumbles)).toBeLessThan(22);
  expect(mean(fast)).toBeGreaterThan(mean(slow));
}, 60_000);

test('no boulder hangs in the air', () => {
  for (const s of STONES) expect(s.y - s.size).toBeLessThan(cliffAt(s.x, s.z));
});

/** Every map on which people drive to a finish line. */
const ENDS = [...new Set([...mapsFor('race'), ...mapsFor('hardcore'), ...mapsFor('convoy'), ...mapsFor('rally')])];
test('every map with a finish line has a cliff right behind the line, and a free road straight off it', () => {
  for (const id of ENDS) {
    const track = trackOf(id);
    const c = track.chasm!;
    expect(c, id).toBeTruthy();
    expect(c.long, id).toBeLessThan(130);
    const inMap = ([x, z]: [number, number]): boolean => Math.abs(x) < track.world.halfX - 2 && Math.abs(z) < track.world.halfZ - 2;
    const solid = buildProps(track);
    for (const s of c.way) {
      const [x, z] = toWorld(c, s.x, s.z);
      // The edge itself may already be a little lower.
      if (s.z < -3 && inMap([x, z])) expect(Math.abs(track.heightAt(x, z) - c.at.y - s.y), id).toBeLessThan(0.7);
      for (const p of solid) expect(Math.hypot(p.x - x, p.z - z), `${id} ${p.kind}`).toBeGreaterThan(3);
    }
    // And nothing of the map stands in the way of the fall.
    for (let b = 8; b < LAND.to; b += 4) for (let a = -GULLY + 6; a <= GULLY - 6; a += 4) {
      const [x, z] = toWorld(c, a, b);
      if (inMap([x, z])) expect(track.heightAt(x, z) - c.at.y, id).toBeLessThan(cliffAt(a, b) + 3.5);
    }
  }
});

test('the cliff changes no road that people race on', () => {
  for (const id of ENDS) {
    const track = trackOf(id);
    const spots = track.routes.flatMap((r) => r.samples.filter((p) => p.solid).flatMap((p) => [-0.8, 0, 0.8].map((k) => [p.x + p.tz * p.half * k, p.z - p.tx * p.half * k])));
    const now = spots.map(([x, z]) => track.heightAt(x, z));
    const was = track.before(() => spots.map(([x, z]) => track.heightAt(x, z)));
    now.forEach((y, i) => expect(Math.abs(y - was[i]), id).toBeLessThan(0.1));
  }
});

/** Puts somebody just before the line of their last lap, and drives on until they are through. */
const through = (mode?: Mode): Race => {
  const race = new Race(trackOf('canyon'), ['jeep'], 5, undefined, undefined, 'easy', mode);
  while (race.time < 0) race.step();
  race.racers[0].finishedAt = null;
  return race;
};
test('every game with a finish line ends at the cliff', () => {
  const games = (['hardcore', 'rally', 'last'] as const).map((mode) => new Race(trackOf('canyon'), ['jeep'], 5, undefined, undefined, 'easy', mode));
  games.push(new Race(trackOf('snowpark'), ['jeep'], 5, undefined, undefined, 'easy', 'convoy'));
  expect(games.map((g) => g.plunges)).toEqual([true, true, false, true]);
  for (const g of games) g.dispose();
  const plain = through();
  expect(plain.plunges).toBe(true);
  const r = plain.racers[0];
  r.vehicle.body.setLinvel({ x: 20, y: 0, z: 0 }, true);
  for (let t = 0; t < 0.1; t += DT) plain.step();
  const leap = plain.leapOf(r);
  expect(leap.speed).toBeGreaterThan(0);
  expect(Math.abs(leap.lane)).toBeLessThanOrEqual(1);
  plain.dispose();
});

test('whoever is through leaves the road for the cliff, and the others drive on', () => {
  const race = new Race(trackOf('canyon'), ['jeep', 'bike'], 5);
  while (race.time < 1) race.step();
  const [a, b] = race.racers;
  a.finishedAt = race.time;
  race.leaps.set(a.id, race.leapOf(a));
  race.step();
  expect([!!a.gone, !!b.gone]).toEqual([true, false]);
  expect(race.standings[0]).toBe(a);
  // The button that puts people back on the road does nothing for them any more.
  const { y } = a.vehicle.pos;
  race.reset(a);
  race.step();
  expect(a.vehicle.pos.y).toBe(y);
  race.dispose();
});

test('the server tells everybody how the others came over the line', () => {
  const { net, friends } = racing([HOME, WIFI]);
  const { race } = [...net.rooms.values()][0] as unknown as { race: Race };
  race.leaps.set(7, { speed: 31, lane: 0.5, turn: 0.1 });
  net.run(1);
  for (const f of friends) expect(f.race!.leaps.get(7)).toEqual({ speed: 31, lane: 0.5, turn: 0.1 });
});
