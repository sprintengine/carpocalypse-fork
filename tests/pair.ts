import { trackOf } from '../src/sim/maps';
import { DT, Race, type RaceEvent, type Racer } from '../src/sim/race';
import { add, v3 } from '../src/sim/vec';
import type { VehicleKind } from '../src/sim/vehicle';

/** Two people alone on the canyon road, the second one `gap` metres in front of the first and `side` metres to the right. */
export function pair(kind: VehicleKind, other: VehicleKind, gap: number, speed = 18, side = 0) {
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
