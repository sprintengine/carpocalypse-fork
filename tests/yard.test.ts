import { beforeAll, describe, expect, it } from 'vitest';
import { headed, pointed } from '../src/sim/foresee';
import { isMap, trackOf, MAP_IDS } from '../src/sim/maps';
import { FIELDS, JUMPS, REACH, RUN_UP } from '../src/sim/maps/yard';
import { MOODS, POOL } from '../src/sim/practice';
import { DT, initPhysics, Race, type Racer } from '../src/sim/race';
import { v3, type V3 } from '../src/sim/vec';
import { mistakes } from './maps/check';

beforeAll(() => initPhysics());
const track = trackOf('yard');
const make = (kind: 'jeep' | 'bike' | 'buggy' | 'truck' = 'jeep'): Race => new Race(track, [kind], 5, undefined, undefined, undefined, 'test');
const run = (race: Race, seconds: number, each: (r: Racer, t: number) => void = () => {}): void => {
  for (let t = 0; t < seconds; t += DT) {
    each(race.racers[0], t);
    race.step();
  }
};
const put = (race: Race, x: number, z: number, yaw = Math.PI / 2): void => race.put(race.racers[0], v3(x, track.heightAt(x, z) + 1.1, z), yaw);
const apart = (a: V3, b: V3): number => Math.hypot(a.x - b.x, a.z - b.z);

describe('the test yard', () => {
  it('is well made, and nobody can choose it in the game', () => {
    expect(mistakes(track)).toEqual([]);
    expect(MAP_IDS).not.toContain('yard');
    expect(isMap('yard')).toBe(false);
  });

  it('has the ground on each field that its name promises', () => {
    for (const f of FIELDS) {
      const x = -REACH + (f.from + f.to) / 2;
      expect(track.groundOn(x, track.heightAt(x, f.z) + 0.5, f.z), f.ground).toBe(track.map.grounds![f.ground]);
    }
  });

  it('starts with the player alone, who can drive at once', () => {
    const race = make();
    expect(race.racers).toHaveLength(1 + POOL);
    run(race, 3, (r) => (r.controls.throttle = 1));
    expect(race.racers[0].vehicle.speed).toBeGreaterThan(8);
    expect(race.racers.slice(1).every((r) => race.practice!.out(r))).toBe(true);
  });

  it('brings in every kind of foe and sends them away', () => {
    for (const mood of MOODS) {
      const race = make();
      run(race, 0.5);
      const foe = race.practice!.bring(mood);
      const [from, gap] = [{ ...foe.vehicle.pos }, apart(foe.vehicle.pos, race.racers[0].vehicle.pos)];
      let near = gap;
      run(race, 8, (r) => (near = Math.min(near, apart(foe.vehicle.pos, r.vehicle.pos))));
      if (mood === 'parked') expect(apart(foe.vehicle.pos, from), mood).toBeLessThan(2);
      else if (mood === 'flees') expect(apart(foe.vehicle.pos, race.racers[0].vehicle.pos), mood).toBeGreaterThan(gap);
      else expect(near, mood).toBeLessThan(8);
      race.practice!.clear();
      run(race, 1);
      expect(race.practice!.out(foe)).toBe(true);
    }
  });

  it('never has more foes than there is room for', () => {
    const race = make();
    for (let i = 0; i < POOL + 3; i++) race.practice!.bring('chases');
    run(race, 5);
    expect(race.racers.every((r) => Number.isFinite(r.vehicle.pos.x))).toBe(true);
    expect(race.practice!.moods.filter(Boolean)).toHaveLength(POOL);
  });

  it('keeps the place and the foes when the player takes another vehicle', () => {
    const race = make();
    put(race, 60, -8, 1);
    race.practice!.bring('parked');
    run(race, 1);
    const other = make('truck');
    other.practice!.restore(race.practice!.keep());
    expect(apart(other.racers[0].vehicle.pos, race.racers[0].vehicle.pos)).toBeLessThan(1);
    expect(apart(other.racers[1].vehicle.pos, race.racers[1].vehicle.pos)).toBeLessThan(1);
    expect(other.practice!.moods[1]).toBe('parked');
  });

  it('points the line of the wheels to the side to which the player steers', () => {
    for (const steer of [-1, 1]) {
      const race = make();
      run(race, 2, (r) => Object.assign(r.controls, { throttle: 0.5, steer }));
      const v = race.racers[0].vehicle;
      const before = v.body.angvel().y;
      const end = pointed(v, 1).at(-1)!;
      const turned = (end.x - v.pos.x) * v.fwd.z - (end.z - v.pos.z) * v.fwd.x;
      expect(Math.sign(turned)).toBe(Math.sign(before));
    }
  });

  it('foretells where a steady bend leads', () => {
    const race = make();
    run(race, 4, (r) => Object.assign(r.controls, { throttle: 0.4, steer: 0.3 }));
    const { path } = headed(race.racers[0].vehicle, 1, (x, y, z) => track.floorAt(x, y, z));
    run(race, 1);
    expect(apart(path.at(-1)!, race.racers[0].vehicle.pos)).toBeLessThan(3);
  });

  it('foretells where a jump comes down, and measures it', () => {
    for (const jump of JUMPS) {
      const race = make();
      put(race, RUN_UP, jump.z);
      let lands: V3 | null = null;
      let air = 0;
      let miss = Infinity;
      run(race, 14, (r) => {
        r.controls.throttle = race.practice!.leap ? 0 : 1;
        air = r.vehicle.grounded ? 0 : air + 1;
        if (air === 12) lands = headed(r.vehicle, 1, (x, y, z) => track.floorAt(x, y, z)).lands;
        if (race.practice!.leap && lands && miss === Infinity) miss = apart(lands, r.vehicle.pos);
      });
      expect(race.practice!.leap, `z ${jump.z}`).not.toBeNull();
      expect(miss, `z ${jump.z}`).toBeLessThan(6);
    }
  });
});
