import { Race, type RaceEvent, type Racer } from '../src/sim/race';
import type { Route, Sample, Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import type { VehicleKind } from '../src/sim/vehicle';

/** The point of a road that is nearest to a place on the lap. */
export const pointAt = (ro: Route, s: number): Sample => ro.samples.reduce((a, p) => (Math.abs(p.s - s) < Math.abs(a.s - s) ? p : a));

/** Puts people on the roads of one map, for tests of what happens to them there. */
export function on(track: Track): {
  route(name: string): Route;
  put(race: Race, id: number, name: string, s: number, lane?: number, speed?: number): Racer;
  /** Somebody alone on a road, with nobody at the wheel. */
  alone(kind: VehicleKind, name: string, s: number, time: number, lane?: number, speed?: number): { race: Race; me: Racer };
} {
  const route = (name: string): Route => track.routes.find((r) => r.name === name)!;
  const put = (race: Race, id: number, name: string, s: number, lane = 0, speed = 0): Racer => {
    const r = race.racers[id];
    const ro = route(name);
    const p = pointAt(ro, s);
    r.vehicle.place(v3(p.x - p.tz * lane, p.y + 0.9, p.z + p.tx * lane), Math.atan2(p.tx, p.tz), speed);
    Object.assign(r, { route: ro, s: p.s, progress: p.s - track.startS, far: -Infinity, farAt: race.time });
    return r;
  };
  return {
    route, put,
    alone: (kind, name, s, time, lane = 0, speed = 0) => {
      const race = new Race(track, [kind], 3, 1, 1);
      race.time = time;
      race.racers[0].bot = false;
      return { race, me: put(race, 0, name, s, lane, speed) };
    },
  };
}

/** Lets a race go on, and returns what has happened in it. */
export function run(race: Race, seconds: number, each: () => void = () => {}): RaceEvent[] {
  const all: RaceEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    each();
    race.step();
    all.push(...race.events);
    race.events = [];
  }
  return all;
}
