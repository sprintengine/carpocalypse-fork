import { beforeAll, expect, test, vi } from 'vitest';
import { BITES } from '../src/sim/cast';
import { Line } from '../src/sim/line';
import { trackOf } from '../src/sim/maps';
import { CHASED, DT, HANDICAP, initPhysics, Race, type Racer } from '../src/sim/race';
import { RALLY_RIDDEN, weakened } from '../src/sim/real';
import type { VehicleKind } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

const KINDS: VehicleKind[] = ['jeep', 'buggy', 'truck', 'tanker', 'bike'];
/** Everything about a vehicle that decides how it drives, apart from the parts that somebody put on it. */
const car = ({ vehicle: v }: Racer) => ({ pro: v.pro, ride: v.ride, weight: v.weight, feel: v.feel, boost: v.boost, limit: v.limit, grip: v.spec.grip, vmax: v.spec.vmax, mass: v.spec.mass });

test('in a race the bots have exactly the car that people have, to the end, and only on hard a slightly weaker one', () => {
  for (const bite of BITES) {
    const race = new Race(trackOf('canyon'), KINDS, 3, undefined, undefined, bite);
    const people = Object.fromEntries(race.racers.slice(0, KINDS.length).map((r) => [r.vehicle.kind, r]));
    const bots = race.racers.filter((r) => r.bot);
    expect(new Set(bots.map((r) => r.vehicle.kind)).size).toBeGreaterThan(3);
    const check = (): void => {
      race.step();
      if (bite === 'hard') for (const r of bots) {
        const { grip, ...rest } = car(r);
        const [full, mine] = [people[r.vehicle.kind].vehicle, r.vehicle];
        expect(grip / full.spec.grip, r.vehicle.kind).toBeCloseTo(0.88, 2);
        expect(mine.real!.hp, r.vehicle.kind).toBeLessThan(full.real!.hp);
        expect(rest.vmax, r.vehicle.kind).toBe(full.spec.vmax);
      } else for (const r of bots) expect(car(r), `${r.vehicle.kind} in ${bite}`).toEqual(car(people[r.vehicle.kind]));
    };
    check();
    // Not when they are far behind, far ahead or angry, and not behind the finish either.
    race.time = 40;
    bots[0].progress -= 3000;
    bots[1].progress += 3000;
    bots[2].fury = { at: 0, left: 20 } as never;
    check();
    for (const r of [bots[3], people[bots[3].vehicle.kind]]) r.finishedAt = 40;
    check();
    race.dispose();
  }
});

test.each([['flags', 'ember'], ['hill', 'frost'], ['infected', 'dunes'], ['heist', 'scrapyard'], ['convoy', 'snowpark']] as const)('in %s the bots have the car that people have, too', (mode, map) => {
  for (const bite of BITES) {
    const race = new Race(trackOf(map), ['jeep', 'bike'], 3, undefined, undefined, bite, mode);
    expect(race.racers.some((r) => r.bot)).toBe(true);
    for (let i = 0; i < 90; i++) {
      race.step();
      for (const { vehicle: v, ...r } of race.racers) {
        const what = `${v.kind}, bot: ${r.bot}, in ${bite}`;
        expect(v.pro, what).toBe(v.kind !== 'bike');
        expect(v.ride, what).toBe(v.kind === 'bike' ? RALLY_RIDDEN : null);
        // Only on hard the bots have a slightly weaker one.
        expect(v.real, what).toBe(weakened(v.kind, r.bot ? HANDICAP[bite] * (mode === 'infected' ? CHASED : 1) : 0));
        // Whoever is infected is faster, bot or not, and in Convoy everybody helps whoever is behind.
        if (mode !== 'infected') expect(v.boost, what).toBe(1);
      }
    }
    race.dispose();
  }
});

test('with the same pedals and the same wheel, a bot gets exactly as far as a person', () => {
  const far = [0, 1].map((n) => {
    const own = new Race(trackOf('canyon'), ['jeep'], 3);
    const [me, bot] = [own.racers[0], own.racers.find((r) => r.bot && r.vehicle.kind === 'jeep')!];
    const r = n ? bot : me;
    const { track } = own;
    const p = track.sampleAt(track.main, 60);
    own.racers.forEach((o) => { if (o !== r) o.vehicle.ghost = true; });
    (own as unknown as { bots: { drive(r: Racer): void } }).bots.drive = () => {};
    own.time = 1;
    own.step();
    own.equip(r.id);
    r.vehicle.place({ x: p.x, y: p.y + 1, z: p.z }, Math.atan2(p.tx, p.tz), 0);
    for (let t = 0; t < 4; t += DT) {
      Object.assign(r.controls, { throttle: 1, brake: 0, steer: t > 2 ? 0.2 : 0, boost: false });
      own.step();
    }
    const { x, z } = r.vehicle.pos;
    own.dispose();
    return Math.hypot(x - p.x, z - p.z);
  });
  expect(far[0]).toBeGreaterThan(30);
  expect(far[1]).toBeCloseTo(far[0], 1);
});

test('the racing line stays on the road and takes less out of the speed than its middle', () => {
  let [middle, best] = [0, 0];
  for (const map of ['canyon', 'cauldron', 'runaway', 'jungle'] as const) {
    const track = trackOf(map);
    const line = Line.of(track);
    for (const { samples, step } of track.routes) {
      const span = Math.round(8 / step);
      samples.forEach((p, i) => {
        const { lane, turn } = line.at(p);
        expect(Math.abs(lane)).toBeLessThan(p.half - 1.5);
        const [a, c] = [samples[i - span], samples[i + span]];
        if (!a || !c) return;
        const bend = Math.atan2(c.z - p.z, c.x - p.x) - Math.atan2(p.z - a.z, p.x - a.x);
        // How fast somebody gets round a bend goes with the root of how tight it is.
        middle += Math.sqrt(Math.abs(Math.asin(Math.sin(bend))) / 8);
        best += Math.sqrt(Math.abs(turn));
      });
    }
  }
  expect(best).toBeLessThan(middle);
});
