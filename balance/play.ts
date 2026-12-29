import { ADDONS_OF, SLOTS, type Fit } from '../src/sim/addons';
import { trackOf } from '../src/sim/maps';
import { rng } from '../src/sim/noise';
import { racing } from '../src/sim/out';
import { DT, Race } from '../src/sim/race';
import { alwaysChained, PACE, type VehicleKind } from '../src/sim/vehicle';
import { HEFT } from '../src/sim/weight';
import { mixed } from './cast';
import { fatten, heavies, stillHeavy } from './heavy';
import type { Job } from './jobs';
import { CHECKS } from './modes';

/** A match that takes longer than this never ends, in seconds. A room gives up after as long. */
export const CAP = 12 * 60;

/** What is left of one match. */
export interface Match {
  job: Job;
  /** False when it ran out of time. */
  ended: boolean;
  seconds: number;
  grid: { kind: VehicleKind; heavy: boolean; name: string; place: number; fit: Fit }[];
  /** The number of whoever won. */
  winner: number | null;
  /** When each of them crossed the line, in their order. It is empty in a game without one. */
  finishes: number[];
  /** Who was still on the way, as `tanker 17`. */
  left: string[];
  /** What the mode counted. */
  own: unknown;
}

/** Plays one whole match, without a screen and as fast as the computer can. `initPhysics` has to be done. */
export function play(job: Job, cap = CAP): Match {
  const check = CHECKS[job.mode];
  if (!check) throw new Error(`Nobody has written down what to count in ${job.mode}`);
  const race = mixed(job.seed, () => new Race(trackOf(job.map), [], job.seed, undefined, undefined, undefined, job.mode));
  const heavy = job.field !== 'light' ? heavies(race.racers, job.seed) : [];
  fatten(race, heavy);
  if (job.field === 'addons') {
    const lots = rng(job.seed ^ 0x51f3a);
    for (const r of race.racers) race.equip(r.id, Object.fromEntries(SLOTS.flatMap((s) => {
      // A truck has chains already.
      if (s === 'tyres' && alwaysChained(r.vehicle.kind)) return [];
      const all = [undefined, ...ADDONS_OF[s]];
      const what = all[Math.floor(lots() * all.length)];
      return what ? [[s, what]] : [];
    })) as Fit);
  }
  const watch = check.watch(race);
  let vehicles = race.racers.map((r) => r.vehicle);
  const over = (): boolean => (race.rules ? race.rules.over : !race.racers.some(racing));
  while (!over() && race.time < cap * PACE) {
    race.events = [];
    race.step();
    // Some games give people another vehicle on the way, and that one is as heavy as the one before it. Bots do not ride a heavy bike.
    const cars = heavy.filter((id) => race.racers[id].vehicle.kind !== 'bike');
    const other = cars.filter((id) => race.racers[id].vehicle !== vehicles[id]);
    if (other.length) {
      fatten(race, other);
      for (const id of other) race.racers[id].vehicle.weight = HEFT;
      vehicles = race.racers.map((r) => r.vehicle);
    }
    if (!stillHeavy(race, cars)) throw new Error('A heavy car has become light');
    watch.step?.(race.events);
  }
  const ended = over();
  const winner = ended ? (check.winner ? check.winner(race, rng(job.seed ^ 0x7d1e5)) : race.standings[0]) : null;
  const line = !race.contest && !race.rules?.endless;
  const match: Match = {
    job,
    ended,
    // The step that ended it began one step earlier, and the clock starts with the race.
    seconds: Math.max(0, race.time - DT) / PACE,
    grid: race.racers.map((r) => ({ kind: check.kind?.(race, r) ?? r.vehicle.kind, heavy: heavy.includes(r.id), name: r.mind?.name ?? '', place: r.place, fit: r.vehicle.fit })),
    winner: winner?.id ?? null,
    finishes: line ? race.racers.flatMap((r) => (r.finishedAt === null ? [] : [r.finishedAt / PACE])).sort((a, b) => a - b) : [],
    left: ended ? [] : race.racers.filter(racing).map((r) => `${r.vehicle.kind} ${r.id}`),
    own: watch.result(),
  };
  race.dispose();
  return match;
}
