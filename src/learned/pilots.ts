/** Lets nets drive the bots of a race. Which road they take, and when they call down a disaster, stays as it is for the other bots. */
import { between } from '../sim/cast';
import type { Race, Racer } from '../sim/race';
import { act, DOES, HOLD, look, Net, SEES, waysOf } from './driver';

/**
 * How a net holds back on any level below carnage. It lifts off at this much of the top speed of its car, comes to a bend this much faster than the other bots
 * think is safe, which is less than it dares by itself, and saves this much of its boost.
 */
const HELD = { top: 0.95, bends: 1.06, keep: 0.35 };

/** `net` says who drives a bot. Where that is nobody yet, it drives as the bots always did. */
export function learned(race: Race, net: (r: Racer) => Net | null, who: (r: Racer) => boolean = () => true): void {
  const last = race.racers.map((): number[] => Array(DOES).fill(0));
  const see = new Float32Array(SEES);
  let step = 0;
  let at = race.time;
  /** How fast each of them wants to go at most. */
  const most = race.racers.map(() => Infinity);
  const limit = (r: Racer): number => {
    const ways = waysOf(race);
    // Whoever is too slow for a jump falls short of the other side.
    return ways.leap(r) ? Infinity : Math.min(r.vehicle.spec.vmax * HELD.top, ways.safe(r) * HELD.bends);
  };
  const hold = (r: Racer): void => {
    const [c, v, top] = [r.controls, r.vehicle, most[r.id]];
    if (top === Infinity || v.speed < 8 || !v.grounded) return;
    if (v.speed > top || r.fuel < HELD.keep) c.boost = false;
    if (v.speed > top) c.throttle = 0;
    // On a straight it is enough to lift off.
    if (top < v.spec.vmax * HELD.top) c.brake = Math.max(c.brake, Math.min(1, (v.speed - top - 0.7) / 3));
  };
  race.taught = (r) => {
    const mind = who(r) && race.time >= 0 ? net(r) : null;
    if (!mind) return false;
    const held = race.bite !== 'carnage';
    if (race.time !== at) [at, step] = [race.time, step + 1];
    const did = last[r.id];
    // They take turns, so that no step has more to do than another.
    if ((step + r.id) % HOLD === 0) {
      if (held) most[r.id] = limit(r);
      look(race, r, did, see, r.fury ? 1 : between(race.bite, 0, r.mind?.temper ?? 0), r.mind?.sly ?? 0);
      const a = mind.run(see);
      for (let i = 0; i < DOES; i++) did[i] = i < 2 ? Math.max(-1, Math.min(1, a[i])) : a[i] > 0 ? 1 : 0;
      act(r, did);
      if (race.pickups?.wise(r)) race.pickups.call(r);
    } else {
      act(r, did);
      // One press is enough for the special move and the bomb.
      r.controls.move = r.controls.bomb = false;
    }
    if (held) hold(r);
    return true;
  };
}
