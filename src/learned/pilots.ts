/** Lets nets drive the bots of a race. Which road they take, and when they call down a disaster, stays as it is for the other bots. */
import type { Race, Racer } from '../sim/race';
import { act, DOES, HOLD, look, Net, SEES } from './driver';

/** `net` says who drives a bot. Where that is nobody yet, it drives as the bots always did. */
export function learned(race: Race, net: (r: Racer) => Net | null, who: (r: Racer) => boolean = () => true): void {
  const last = race.racers.map((): number[] => Array(DOES).fill(0));
  const see = new Float32Array(SEES);
  let step = 0;
  let at = race.time;
  race.taught = (r) => {
    const mind = who(r) && race.time >= 0 ? net(r) : null;
    if (!mind) return false;
    if (race.time !== at) [at, step] = [race.time, step + 1];
    const did = last[r.id];
    // They take turns, so that no step has more to do than another.
    if ((step + r.id) % HOLD === 0) {
      look(race, r, did, see, r.fury ? 1 : r.mind?.temper ?? 0, r.mind?.sly ?? 0);
      const a = mind.run(see);
      for (let i = 0; i < DOES; i++) did[i] = i < 2 ? Math.max(-1, Math.min(1, a[i])) : a[i] > 0 ? 1 : 0;
      act(r, did);
      if (race.pickups?.wise(r)) race.pickups.call(r);
    } else {
      act(r, did);
      // One press is enough for the special move and the bomb.
      r.controls.move = r.controls.bomb = false;
    }
    return true;
  };
}
