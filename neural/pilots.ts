/** Lets the net drive some of the bots of a real race. Which road they take, and when they call down a disaster, stays as it is for the other bots. */
import type { Race, Racer } from '../src/sim/race';
import { act, DOES, HOLD, look, Net, SEES } from './driver';

interface Bots { drive(r: Racer): void }

export function learned(race: Race, net: (r: Racer) => Net | null, who: (r: Racer) => boolean): void {
  const bots = (race as unknown as { bots: Bots }).bots;
  const drive = bots.drive.bind(bots);
  const last = race.racers.map((): number[] => Array(DOES).fill(0));
  const see = new Float32Array(SEES);
  let step = 0;
  let at = race.time;
  bots.drive = (r) => {
    const mind = net(r);
    if (!mind || !who(r) || race.time < 0) return drive(r);
    if (race.time !== at) [at, step] = [race.time, step + 1];
    // They take turns, so that no step has more to do than another.
    if ((step + r.id) % HOLD === 0) {
      look(race, r, last[r.id], see, r.fury ? 1 : r.mind?.temper ?? 0, r.mind?.sly ?? 0);
      const a = mind.run(see);
      last[r.id] = [Math.max(-1, Math.min(1, a[0])), Math.max(-1, Math.min(1, a[1])), ...[2, 3, 4, 5].map((d) => (a[d] > 0 ? 1 : 0))];
      act(r, last[r.id]);
      if (race.pickups?.wise(r)) race.pickups.call(r);
    } else act(r, [...last[r.id].slice(0, 4), 0, 0]);
  };
}
