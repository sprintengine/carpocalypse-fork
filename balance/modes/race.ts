import type { Check } from '../check';
import { Roads, Wrecks, type Places, type Taken } from '../road';

/** A plain race shows what a map is like: whether every road is worth taking, and whether one place wrecks everybody. */
export const race: Check<{ racers: number; taken: Taken; places: Places }> = {
  watch(match) {
    const [roads, wrecks] = [new Roads(match), new Wrecks(match)];
    return {
      step(events) {
        roads.step();
        wrecks.step(events);
      },
      result: () => ({ racers: match.racers.length, taken: roads.taken, places: wrecks.places }),
    };
  },
  lines: (all) => [...Roads.lines(all.map((m) => m.taken)), ...Wrecks.lines(all.map((m) => m.places), all[0]?.racers ?? 1)],
};
