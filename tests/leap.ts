import type { Gap, Way } from '../src/sim/maps/map';
import { Race, type Racer } from '../src/sim/race';
import type { Route, Sample, Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import type { VehicleKind } from '../src/sim/vehicle';
import { Weather } from '../src/sim/weather';

export const KINDS: VehicleKind[] = ['jeep', 'buggy', 'truck', 'tanker', 'bike'];
/** What became of a leap: how fast they were at the lip, how many metres behind the edge of the landing they came down, and whether they had to be put back. */
export interface Leap { fast: number; spare: number; back: boolean }

/** Puts somebody on a road, `d` metres along it, and leaves the driving to a person. */
export function start(race: Race, route: Route, d: number, speed: number): Racer {
  const [me] = race.racers;
  const p = route.samples[Math.round(d / route.step)];
  race.time = Math.max(race.time, 0.01);
  me.bot = false;
  me.vehicle.place(v3(p.x, p.y + 0.9, p.z), Math.atan2(p.tx, p.tz), speed);
  Object.assign(me, { route, s: p.s, progress: p.s - race.track.startS, far: -Infinity, farAt: race.time });
  return me;
}

/**
 * Holds the wheel for one step, as a person without a boost does who looks at the road ahead of them. They lift their foot
 * for bends, unless they are `flat` out. Returns how far along the road they are.
 */
export function hold({ vehicle: v, controls }: Racer, route: Route, flat: (d: number) => boolean): number {
  const { pos } = v;
  const far = (q: Sample): number => Math.hypot(q.x - pos.x, q.y - pos.y, q.z - pos.z);
  const at = route.samples.reduce((a, q) => (far(q) < far(a) ? q : a));
  const d = at.d + (pos.x - at.x) * at.tx + (pos.z - at.z) * at.tz;
  const ahead = (m: number): Sample => route.samples[Math.min(route.samples.length - 1, Math.max(0, Math.round((d + m) / route.step)))];
  const to = ahead(8 + v.speed * 0.45);
  const [x, z] = [to.x - pos.x, to.z - pos.z];
  const angle = Math.atan2(z * v.fwd.x - x * v.fwd.z, x * v.fwd.x + z * v.fwd.z);
  const now = v.body.linvel();
  const slip = Math.atan2(now.z * v.fwd.x - now.x * v.fwd.z, Math.max(6, v.speed));
  // A realistic car is heavier on its tyres, so a good driver brakes sooner for it and is gentle with the gas while it slides.
  const slow = v.speed > (v.real ? Math.min(ahead(v.speed * 0.3).vmax * 0.85, ahead(v.speed * 0.8).vmax * 0.95, ahead(v.speed * 1.5).vmax + 2) : Math.min(ahead(v.speed * 0.5).vmax * 0.92, ahead(v.speed).vmax + 3)) && !flat(d);
  const gas = v.real && !flat(d) ? Math.max(0.3, 1 - Math.abs(slip) * 2.5) : 1;
  // Nobody steers in the air.
  Object.assign(controls, { boost: false, handbrake: false, steer: v.grounded ? Math.max(-1, Math.min(1, (angle + slip * 0.4) * (v.real ? 4 : 2))) : 0, throttle: v.grounded && !slow ? gas : 0, brake: slow ? 0.4 : 0 });
  return d;
}

/** All holes in a road that people fly over. */
export const holes = ({ gap, gaps = [] }: Way): Gap[] => [...(gap ? [gap] : []), ...gaps];

/** Lets the weather of a map, or rain where it has none, be there in full from now on, whatever the seed says. */
export function pour(race: Race): void {
  const weather = Object.assign(Object.create(Weather.prototype), { race, what: race.track.map.weather ?? 'rain', at: 0, since: -99 }) as Weather;
  Object.assign(race, { weather });
}

/** From here to the lip nobody lifts their foot, unless there is a bend left that is sharp for their car. Before that, they slow down for the bends as every good driver does. */
const [RUN, BEND, REAL_BEND] = [70, 20, 32];
/**
 * A person drives a road with a gap from its start without any boost, and leaps over one of its holes. They come onto the road at an easy pace.
 * Their car falls faster than that of a bot, so whatever they clear a bot clears as well.
 */
export function leap(track: Track, name: string, kind: VehicleKind, hole = 0, wet = false): Leap {
  const race = new Race(track, [kind], 3, 1, 1);
  if (wet) pour(race);
  const route = track.routes.find((r) => r.name === name)!;
  const { d: lip, length } = holes(track.net!.ways.find((w) => w.name === name)!)[hole];
  const free = Math.max(lip - RUN, ...route.samples.filter((p) => p.d < lip && p.vmax < (race.real ? REAL_BEND : BEND)).map((p) => p.d));
  const me = start(race, route, 0, 22);
  const out: Leap = { fast: 0, spare: -Infinity, back: false };
  while (race.time < 40 && !out.back) {
    const d = hold(me, route, (at) => at > free);
    if (d < lip) out.fast = me.vehicle.speed;
    else if (d > lip + 4 && out.spare === -Infinity && me.vehicle.grounded) out.spare = d - lip - length;
    // A bike flies further than anybody has to.
    if (d > lip + length + 25) {
      if (out.spare === -Infinity) out.spare = 25;
      break;
    }
    race.step();
    out.back = race.events.some((e) => e.type === 'reset');
    race.events = [];
  }
  race.dispose();
  return out;
}
