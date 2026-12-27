import { hardcoreOf } from '../../src/sim/hardcore';
import { KINDS, type VehicleKind } from '../../src/sim/vehicle';
import type { Check } from '../check';
import { Wrecks, type Places } from '../road';
import { mean, percent, share, spread, sum } from '../stats';

/** How many of 20 should get to the finish. */
const FINISH = [6, 12] as const;

interface Match {
  racers: { kind: VehicleKind; finished: boolean; /** How many spare wheels they still had at the end, for those who finished. */ spares: number }[];
  /** How many were still in it a minute after the start. */
  early: number;
  places: Places;
}

/** Hardcore. It is good when about half of them get there, and when the light vehicles have a chance beside the heavy ones. */
export const hardcore: Check<Match> = {
  watch(race) {
    const game = hardcoreOf(race)!;
    const wrecks = new Wrecks(race);
    let early = race.racers.length;
    return {
      step(events) {
        wrecks.step(events);
        if (race.time <= 60) early = race.racers.filter((r) => r.outAt === null).length;
      },
      result: () => ({ racers: race.racers.map((r) => ({ kind: r.vehicle.kind, finished: r.finishedAt !== null, spares: game.spares(r) })), early, places: wrecks.places }),
    };
  },
  lines(all) {
    const there = all.map((m) => m.racers.filter((r) => r.finished).length);
    const racers = all.flatMap((m) => m.racers);
    return [
      { name: 'finished', value: all.length ? `${mean(there).toFixed(1)} on average, ${spread(there, (n) => n.toFixed())}` : 'none to count', aim: `${FINISH.join(' to ')} of 20` },
      { name: 'nobody finished', value: share(there.filter((n) => !n).length, all.length) },
      { name: 'left after a minute', value: all.length ? mean(all.map((m) => m.early)).toFixed(1) : 'none to count' },
      ...KINDS.filter((k) => racers.some((r) => r.kind === k)).map((k) => {
        const own = racers.filter((r) => r.kind === k);
        return { name: `${k}s that survive`, value: share(own.filter((r) => r.finished).length, own.length) };
      }),
      { name: 'spares that were left', value: racers.some((r) => r.finished) ? `${percent(sum(racers.map((r) => +(r.finished && r.spares > 0))) / racers.filter((r) => r.finished).length)} of those who finished` : 'nobody finished' },
      ...Wrecks.lines(all.map((m) => m.places), all[0]?.racers.length ?? 1),
    ];
  },
};
