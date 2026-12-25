import { beforeAll, expect, test, vi } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { v3 } from '../src/sim/vec';
import { KINDS, type VehicleKind } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

/** Two vehicles on the straight behind the start line. The first drives into the second, which stands turned by `turn` radians. */
function ram(kinds: [VehicleKind, VehicleKind], turn: number, speed: number): { hit: number; hits: number; broken: boolean[]; real: number[] } {
  const track = trackOf('canyon');
  const race = new Race(track, kinds, 1, 3, 2);
  while (race.time < 1.5) race.step();
  const p = track.sampleAt(track.main, track.startS + 20);
  const yaw = Math.atan2(p.tx, p.tz);
  const at = (d: number): ReturnType<typeof v3> => v3(p.x + p.tx * d, track.heightAt(p.x + p.tx * d, p.z + p.tz * d) + 1, p.z + p.tz * d);
  const [a, b] = race.racers;
  a.vehicle.place(at(0), yaw, 0);
  b.vehicle.place(at(9), yaw + turn, 0);
  for (let i = 0; i < 30; i++) race.step();
  a.vehicle.place(a.vehicle.pos, yaw, speed);
  const [most, real] = [[0, 0], [0, 0]];
  const broken = [false, false];
  for (let i = 0; i < 40; i++) {
    race.step();
    race.racers.forEach((r, k) => {
      if (race['damage'].rammed(r)) {
        most[k] = Math.max(most[k], race['damage'].felt(r));
        real[k] = Math.max(real[k], r.vehicle.impact);
      }
      broken[k] ||= !!r.vehicle.lost || !!r.ragdoll;
    });
  }
  race.dispose();
  return { hits: most[0], hit: most[1], broken, real };
}

test.each(KINDS)('a %s that rams with its nose feels far less than the one that it hits on the side or on the back', (kind) => {
  for (const turn of [Math.PI / 2, 0]) {
    const { hits, hit, real } = ram([kind, kind], turn, 20);
    expect(real[0]).toBeGreaterThan(3);
    expect(hits).toBeCloseTo(real[0] * 0.4, 1);
    expect(hit).toBeCloseTo(real[1] * 1.3, 1);
    expect(hit).toBeGreaterThan(hits * 2);
  }
});

test('two who meet nose to nose both have their armour', () => {
  const { hits, hit, real } = ram(['jeep', 'jeep'], Math.PI, 20);
  expect(hits).toBeCloseTo(real[0] * 0.4, 1);
  expect(hit).toBeCloseTo(real[1] * 0.4, 1);
});

test('a hard ram into the side breaks the one who is hit, and not the one who hits', () => {
  expect(ram(['jeep', 'jeep'], Math.PI / 2, 26).broken).toEqual([false, true]);
  expect(ram(['truck', 'buggy'], Math.PI / 2, 24).broken).toEqual([false, true]);
});
