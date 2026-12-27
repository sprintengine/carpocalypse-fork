import { lastOf } from '../../src/sim/last';
import { PACE, type VehicleKind } from '../../src/sim/vehicle';
import type { Check } from '../check';
import { Wrecks, type Places } from '../road';
import { mean, percent, quantile, share, spread, sum } from '../stats';

/** Somebody who has just become last had no time to do anything about it, in seconds. */
const SUDDEN = 2;
const LENGTH = [210, 270] as const;

interface Blown {
  kind: VehicleKind;
  /** For how many seconds they had been last without a break. */
  since: number;
  /** How many metres they were behind the next one. */
  behind: number;
  /** They lay in a wreck or in the lava, or stood on the road after that. */
  down: boolean;
}
interface Match { seconds: number; racers: number; blown: Blown[]; /** How often somebody else became last. */ swaps: number; /** How often that happened in the last three seconds of a fuse. */ late: number; places: Places }

/** Last One Rolling. It is good when people see their end coming and can still do something about it. */
export const last: Check<Match> = {
  watch(race) {
    const game = lastOf(race)!;
    const wrecks = new Wrecks(race);
    const n: Match = { seconds: 0, racers: race.racers.length, blown: [], swaps: 0, late: 0, places: wrecks.places };
    let [who, since] = [-1, 0];
    /** Who was down in the step before this one, because the bomb throws everybody off. */
    const down = new Set<number>();
    return {
      step(events) {
        wrecks.step(events);
        for (const e of events) {
          if (e.type !== 'out') continue;
          const r = race.racers[e.id];
          const next = Math.min(...race.racers.filter((o) => o.outAt === null).map((o) => o.progress));
          n.blown.push({ kind: r.vehicle.kind, since: e.id === who ? (race.time - since) / PACE : 0, behind: next - r.progress, down: down.has(e.id) });
          who = -1;
        }
        down.clear();
        for (const r of race.racers) if (r.ragdoll || r.burn || r.wait) down.add(r.id);
        const now = game.marked?.id ?? -1;
        if (now !== who) {
          if (who >= 0) {
            n.swaps++;
            if (game.fuse < 3 * PACE) n.late++;
          }
          [who, since] = [now, race.time];
        }
      },
      result: () => ({ ...n, seconds: race.time / PACE }),
    };
  },
  lines(all) {
    const blown = all.flatMap((m) => m.blown);
    const sudden = blown.filter((b) => b.since < SUDDEN);
    const inTime = all.filter((m) => m.seconds >= LENGTH[0] && m.seconds <= LENGTH[1]);
    const early = all.flatMap((m) => m.blown.slice(0, 5));
    const kinds = [...new Set(blown.map((b) => b.kind))].sort();
    return [
      { name: 'in good time', value: share(inTime.length, all.length), aim: 'all take 3:30 to 4:30' },
      { name: 'blown up suddenly', value: `${share(sudden.length, blown.length)} had been last for less than ${SUDDEN} s`, aim: 'less than 20%' },
      { name: 'last before that', value: blown.length ? spread(blown.map((b) => b.since), (s) => `${s.toFixed(1)} s`) : 'nobody' },
      { name: 'behind the next one', value: blown.length ? `${quantile(blown.map((b) => b.behind), 0.5).toFixed()} m in the middle, and ${percent(blown.filter((b) => b.behind < 15).length / blown.length)} by less than 15 m` : 'nobody' },
      { name: 'down at that moment', value: share(blown.filter((b) => b.down).length, blown.length) },
      { name: 'new last ones', value: all.length ? `${mean(all.map((m) => m.swaps)).toFixed(1)} a match, ${mean(all.map((m) => m.late)).toFixed(1)} of them in the last 3 s of a fuse` : 'none to count' },
      { name: 'among the first 5 out', value: kinds.map((k) => `${k} ${percent(early.filter((b) => b.kind === k).length / Math.max(1, early.length))}`).join(', ') || 'nobody' },
      { name: 'out for each match', value: all.length ? (sum(all.map((m) => m.blown.length)) / all.length).toFixed(1) : 'none to count' },
      ...Wrecks.lines(all.map((m) => m.places), all[0]?.racers ?? 1),
    ];
  },
};
