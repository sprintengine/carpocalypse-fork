/** Lets nets drive the bots of a race. Which road they take, and when they call down a disaster, stays as it is for the other bots. */
import { between } from '../sim/cast';
import type { Race, Racer } from '../sim/race';
import { act, DOES, feel, FEELS, HOLD, look, Net, SEES, waysOf } from './driver';

/**
 * What makes a net a little slower below carnage, where the cars have no handicap. It takes a corner with less gas and without any boost, and saves some of its boost. On a straight it goes as fast as its car can,
 * because nobody has any fun with a rival whom they just fly past. A corner is where it turns the wheel further than `wheel`, and below `least` m/s it needs all its gas to get up a hill.
 */
const EASE = { wheel: 0.1, gas: 0.75, least: 14, keep: 0.5 };
/** The gas in Hardcore, where whoever takes a corner with a little less of it keeps more lives, and is no slower in the end. */
const SPARED = 0.45;

/** `net` says who drives a bot. Where that is nobody yet, it drives as the bots always did. */
export function learned(race: Race, net: (r: Racer) => Net | null, who: (r: Racer) => boolean = () => true): void {
  const last = race.racers.map((): number[] => Array(DOES).fill(0));
  const see = new Float32Array(SEES + FEELS);
  const gas = race.mode === 'hardcore' ? SPARED : EASE.gas;
  let step = 0;
  let at = race.time;
  /** Who holds back now. Nobody does before a jump, or they would fall short of the other side. */
  const eases = race.racers.map(() => false);
  race.taught = (r) => {
    const mind = who(r) && race.time >= 0 ? net(r) : null;
    if (!mind) return false;
    if (race.time !== at) [at, step] = [race.time, step + 1];
    const did = last[r.id];
    // They take turns, so that no step has more to do than another.
    if ((step + r.id) % HOLD === 0) {
      eases[r.id] = !race.real && race.bite !== 'carnage' && !waysOf(race).leap(r);
      look(race, r, did, see, r.fury ? 1 : between(race.bite, 0, r.mind?.temper ?? 0), r.mind?.sly ?? 0);
      if (race.real) feel(race, r, see);
      const a = mind.run(see);
      for (let i = 0; i < DOES; i++) did[i] = i < 2 ? Math.max(-1, Math.min(1, a[i])) : a[i] > 0 ? 1 : 0;
      act(r, did);
      if (race.pickups?.wise(r)) race.pickups.call(r);
    } else {
      act(r, did);
      // One press is enough for the special move and the bomb.
      r.controls.move = r.controls.bomb = false;
    }
    if (eases[r.id]) {
      const { controls: c, vehicle: v } = r;
      const corner = v.speed > EASE.least && Math.abs(did[0]) > EASE.wheel;
      if (corner) c.throttle = Math.min(c.throttle, gas);
      if (corner || r.fuel < EASE.keep) c.boost = false;
    }
    return true;
  };
}
