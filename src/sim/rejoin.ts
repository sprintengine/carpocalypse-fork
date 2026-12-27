import type { Race, Racer } from './race';
import { HOLE, holeAt, WAVE, waveAt } from './surf';
import type { Route, Sample } from './track';
import { len, sub, type V3 } from './vec';

/** A place on the road, and the point where a vehicle is put down there. */
export interface Landing { route: Route; p: Sample; at: V3 }

/** For so long after the wait somebody is still so slow that whatever comes gets them, in seconds. */
const SLOW = 3;
/** How much room there is to the next vehicle, in metres. */
const ROOM = 4.2;
/** It looks for a better place in steps of so many metres, up to so many of them back. */
const [STEP, STEPS] = [6, 8];

/** Whether the sea would get somebody who stands here before they are away again. */
function drowns(race: Race, p: Sample, at: V3, wait: number): boolean {
  const { shore } = race.track.map;
  if (!shore) return false;
  const [from, to] = [race.time, race.time + wait + SLOW];
  const comes = (when: (time: number) => boolean): boolean => {
    for (let t = from; t <= to; t += 0.5) if (when(t)) return true;
    return false;
  };
  return shore.holes.some((h) => Math.hypot(at.x - h.x, at.z - h.z) < HOLE.reach + 3 && comes((t) => holeAt(h, t).state === 2))
    || shore.beaches.some((b) => p.s > b.from && p.s < b.to && p.y < WAVE.high && comes((t) => waveAt(b, t).state === 2));
}

/**
 * Where somebody comes back beside a teammate, or null when their own place is better. `own` is that place, and `there` is
 * where the teammate would come back. That one is safe from gaps, lava and whatever comes down. Here it only has to be free, dry
 * and further on.
 */
export function landing(race: Race, r: Racer, own: Sample, there: { route: Route; p: Sample }): Landing | null {
  const { track } = race;
  let { p } = there;
  // It may lie on the road before the one where the teammate is.
  const route = track.routes.find((q) => q.samples.includes(p)) ?? there.route;
  for (let i = 0; i < STEPS; i++) {
    if (!p.solid || track.apart(own.s, p.s) <= 0) return null;
    const at = race.freeLane(r, route, p);
    const free = race.racers.every((o) => o === r || len(sub(o.vehicle.pos, at)) > ROOM);
    if (free && track.lavaAt(at.x, at.z) < at.y - 1 && race.calamity?.safe(at, r.wait) !== false && !drowns(race, p, at, r.wait)) return { route, p, at };
    // Further back on the same road. Close to a gap that would eat up the run-up, so they go to their own place there.
    const back = track.sampleAt(route, p.s - (STEP * (route.s1 - route.s0)) / track.lengthOf(route));
    if (back === p || back.s < route.s0 + 1 || route.samples.some((q) => !q.solid && q.s > back.s && q.d - back.d < 70)) return null;
    p = back;
  }
  return null;
}
