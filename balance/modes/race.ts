import type { Check } from '../check';
import { Roads, Wrecks, type Places, type Taken } from '../road';
import { mean } from '../stats';

/** What a train did to people in one race: how often it wrecked them, on the rails and once it had jumped them, and how often they leapt over it. */
interface Trains { hit: number; crash: number; hop: number }

/** A plain race shows what a map is like: whether every road is worth taking, and whether one place wrecks everybody. */
export const race: Check<{ racers: number; taken: Taken; places: Places; trains: Trains | null }> = {
  watch(match) {
    const [roads, wrecks] = [new Roads(match), new Wrecks(match)];
    const trains = match.railway && { hit: 0, crash: 0, hop: 0 };
    return {
      step(events) {
        roads.step();
        wrecks.step(events);
        if (trains) for (const e of events) {
          if (e.type === 'train') trains[e.crash ? 'crash' : 'hit']++;
          if (e.type === 'hop') trains.hop++;
        }
      },
      result: () => ({ racers: match.racers.length, taken: roads.taken, places: wrecks.places, trains }),
    };
  },
  lines(all) {
    const trains = all.flatMap((m) => m.trains ?? []);
    const each = (what: keyof Trains): string => mean(trains.map((t) => t[what])).toFixed(1);
    return [
      ...Roads.lines(all.map((m) => m.taken)), ...Wrecks.lines(all.map((m) => m.places), all[0]?.racers ?? 1),
      ...(trains.length ? [{ name: 'the train', value: `wrecks ${each('hit')} a race, and ${each('crash')} once it has jumped the rails. People leap over it ${each('hop')} times` }] : []),
    ];
  },
};
