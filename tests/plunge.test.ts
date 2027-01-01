import { beforeAll, expect, test } from 'vitest';
import { fallen, Garage } from '../src/garage';
import { trackOf, type Mode } from '../src/sim/maps';
import { Fall, furthest, LAND, STONES, cliffAt } from '../src/sim/plunge';
import { DT, initPhysics, Race } from '../src/sim/race';
import { KINDS, SPECS, type VehicleKind } from '../src/sim/vehicle';
import { HOME, racing, WIFI } from './network';

beforeAll(initPhysics);

const fall = (speed: number, kind: VehicleKind, id: number): Fall => {
  const f = new Fall({ speed, lane: ((id % 5) - 2) / 2.5, turn: ((id % 3) - 1) * 0.1 }, SPECS[kind], 1000, id);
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

test('whoever got furthest is first, and whoever still falls is not on the list', () => {
  expect(furthest([{ metres: 10 }, { metres: null }, { metres: 30 }])[0].metres).toBe(30);
  expect(furthest([{ metres: null }])).toEqual([]);
});

/** Puts somebody just before the line of their last lap, and drives on until they are through. */
const through = (mode?: Mode): Race => {
  const race = new Race(trackOf('canyon'), ['jeep'], 5, undefined, undefined, 'easy', mode);
  while (race.time < 0) race.step();
  race.racers[0].finishedAt = null;
  return race;
};
test('only a plain race ends at the cliff', () => {
  const plain = through();
  const hard = through('hardcore');
  expect([plain.plunges, hard.plunges]).toEqual([true, false]);
  const r = plain.racers[0];
  r.vehicle.body.setLinvel({ x: 20, y: 0, z: 0 }, true);
  for (let t = 0; t < 0.1; t += DT) plain.step();
  const leap = plain.leapOf(r);
  expect(leap.speed).toBeGreaterThan(0);
  expect(Math.abs(leap.lane)).toBeLessThanOrEqual(1);
  plain.dispose();
  hard.dispose();
});

test('the server tells everybody how the others came over the line', () => {
  const { net, friends } = racing([HOME, WIFI]);
  const { race } = [...net.rooms.values()][0] as unknown as { race: Race };
  race.leaps.set(7, { speed: 31, lane: 0.5, turn: 0.1 });
  net.run(1);
  for (const f of friends) expect(f.race!.leaps.get(7)).toEqual({ speed: 31, lane: 0.5, turn: 0.1 });
  // Once the room has ended the race, every page drives the bots by itself, and those do not count.
  [...net.rooms.values()][0].end();
  net.run(0.3);
  for (const f of friends) expect([...f.race!.sealed!]).toEqual([7]);
});

test('the furthest fall pays once for a race, and more on a harder map', () => {
  const kept = new Map<string, string>();
  const g = new Garage({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } as Storage);
  g.earn(300, 9);
  g.fall(fallen(1), 9);
  g.fall(fallen(1), 9);
  expect(g.kept.dollars).toBe(450);
  expect(fallen(3)).toBeGreaterThan(fallen(1));
});
