import { convoyOf, HELP } from '../../src/sim/convoy';
import { MAPS } from '../../src/sim/maps';
import { PACE, type VehicleKind } from '../../src/sim/vehicle';
import type { Check } from '../check';
import { Roads, Wrecks, type Places, type Taken } from '../road';
import { mean, percent, share, spread } from '../stats';
import { TEXT } from '../../src/text';

/** `CONVOY_HELP=off` plays it without anything that helps a team, to see what the help is worth. */
const helped = (): boolean => process.env.CONVOY_HELP !== 'off';
/** How long the first team should take, how far apart it should arrive, in seconds, and how many of the wins each team should have. */
const AIM = { length: [210, 300], apart: 40, wins: [0.2, 0.3] } as const;
/** The road of Storm Coast is longer than the one of Snow Park, so a match may take longer there. */
const LONG = 320;
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

interface Match {
  /** The team that won, and when, in seconds. */
  won: number;
  first: number;
  /** The most that this should be on the map. */
  limit: number;
  /** How long after its first one its last one came, and what that one drove. */
  apart: number;
  last: VehicleKind;
  /** For how much of the time a tanker filled each of the others, on average, and how often somebody came back beside a teammate or on their own. */
  filled: number;
  beside: number;
  alone: number;
  /** How often another team got into the lead, how often that was in the last fifth of the match, and whether the winners led halfway. */
  leads: number;
  late: number;
  held: boolean;
  /** How many of each team were at the bottom at the end. */
  home: number[];
  places: Places;
  taken: Taken;
}

/** Convoy. It is good when every team wins as often as the others, and when a team stays together until the end. */
export const convoy: Check<Match> = {
  wins: 'being the first one of the first team that is done',
  watch(race) {
    HELP.on = helped();
    const game = convoyOf(race)!;
    const [wrecks, roads] = [new Wrecks(race), new Roads(race)];
    const n = { filled: 0, looked: 0, beside: 0, alone: 0 };
    const led: { side: number; at: number }[] = [];
    let was = race.racers.map((r) => r.progress);
    return {
      step(events) {
        wrecks.step(events);
        roads.step();
        for (const e of events) if (e.type === 'reset') n[race.racers[e.id].progress > was[e.id] + 1 ? 'beside' : 'alone']++;
        was = race.racers.map((r) => r.progress);
        if (race.time < 0) return;
        const [side] = game.table;
        if (led.at(-1)?.side !== side) led.push({ side, at: race.time });
        for (const r of race.racers) if (r.vehicle.kind !== 'tanker' && r.finishedAt === null) {
          n.looked++;
          if (game.fills(r)) n.filled++;
        }
      },
      result() {
        const [won] = game.table;
        const at = game.team(won).map((r) => (r.finishedAt ?? race.time) / PACE);
        const first = Math.max(...at);
        const half = led.filter((l) => l.at / PACE < first / 2).at(-1);
        return {
          won, first, limit: race.track.map === MAPS.stormcoast ? LONG : AIM.length[1], apart: first - Math.min(...at), last: game.team(won)[at.indexOf(first)].vehicle.kind,
          filled: n.filled / Math.max(1, n.looked), beside: n.beside, alone: n.alone,
          leads: led.length - 1, late: led.filter((l) => l.at / PACE > first * 0.8).length, held: half?.side === won,
          home: game.table.map((side) => game.team(side).filter((r) => r.finishedAt !== null).length),
          places: wrecks.places, taken: roads.taken,
        };
      },
    };
  },
  lines(all) {
    if (!all.length) return [{ name: 'teams', value: 'none to count' }];
    const within = (n: number, [from, to]: readonly [number, number]): boolean => n >= from && n <= to;
    const kinds = [...new Set(all.map((m) => m.last))].sort();
    const rate = (f: (m: Match) => number): string => mean(all.map(f)).toFixed(1);
    return [
      { name: 'help', value: helped() ? 'on' : 'OFF' },
      ...TEXT.crews.map((name, side) => ({ name: `team ${name}`, value: `${share(all.filter((m) => m.won === side).length, all.length)} of the wins`, aim: `${percent(AIM.wins[0])} to ${percent(AIM.wins[1])}` })),
      { name: 'first team is done', value: `${spread(all.map((m) => m.first), clock)}, in time ${share(all.filter((m) => within(m.first, [AIM.length[0], m.limit])).length, all.length)}`, aim: `${clock(AIM.length[0])} to ${clock(all[0].limit)}` },
      { name: 'its last one comes', value: `${spread(all.map((m) => m.apart), (s) => `${s.toFixed()} s`)} after its first, in time ${share(all.filter((m) => m.apart < AIM.apart).length, all.length)}`, aim: `less than ${AIM.apart} s` },
      { name: 'its last one is a', value: kinds.map((k) => `${k} ${percent(all.filter((m) => m.last === k).length / all.length)}`).join(', ') },
      { name: 'filled by a tanker', value: `${percent(mean(all.map((m) => m.filled)))} of the time` },
      { name: 'back on the road', value: `${rate((m) => m.beside)} beside a teammate and ${rate((m) => m.alone)} alone in each match` },
      { name: 'another team leads', value: `${rate((m) => m.leads)} times a match, ${rate((m) => m.late)} of them in its last fifth` },
      { name: 'led halfway and won', value: share(all.filter((m) => m.held).length, all.length) },
      { name: 'at the bottom', value: `${[1, 2, 3].map((i) => rate((m) => m.home[i])).join(', ')} of the 2nd, 3rd and 4th team when it ends` },
      ...Roads.lines(all.map((m) => m.taken)),
      ...Wrecks.lines(all.map((m) => m.places), 20),
    ];
  },
};
