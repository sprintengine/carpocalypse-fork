/** Lets nets drive the bots of a race. Which road they take, and when they call down a disaster, stays as it is for the other bots. */
import { between } from '../sim/cast';
import type { Race, Racer } from '../sim/race';
import { act, DOES, HOLD, look, Net, SEES } from './driver';
import { hold, limitOf } from './held';

/**
 * How a net holds back on any level below carnage. It lifts off at this much of the top speed of its car, comes to a bend this much faster than the other bots
 * think is safe, which is less than it dares by itself, and saves this much of its boost.
 */
const HELD = { top: 0.95, bends: 1.06, keep: 0.35 };
/** In Hardcore it comes to a bend as it likes. When it has to brake in a way that it has never practised, it runs wide, and there that costs a life. */
const SPARED = { top: 0.9, bends: 99, keep: 0.5 };

/** `net` says who drives a bot. Where that is nobody yet, it drives as the bots always did. */
export function learned(race: Race, net: (r: Racer) => Net | null, who: (r: Racer) => boolean = () => true): void {
  const less = race.mode === 'hardcore' ? SPARED : HELD;
  const last = race.racers.map((): number[] => Array(DOES).fill(0));
  const see = new Float32Array(SEES);
  let step = 0;
  let at = race.time;
  /** How fast each of them wants to go at most. */
  const most = race.racers.map(() => Infinity);
  race.taught = (r) => {
    const mind = who(r) && race.time >= 0 ? net(r) : null;
    if (!mind) return false;
    const held = race.bite !== 'carnage';
    if (race.time !== at) [at, step] = [race.time, step + 1];
    const did = last[r.id];
    // They take turns, so that no step has more to do than another.
    if ((step + r.id) % HOLD === 0) {
      if (held) most[r.id] = limitOf(race, r, less);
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
    if (held) hold(r, most[r.id], less);
    return true;
  };
}
