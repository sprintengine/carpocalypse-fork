import { CREWS } from '../../src/sim/crew';
import { GUARDS } from '../../src/sim/escorts';
import { HEIST, heistOf, type Hit, type Why } from '../../src/sim/heist';
import type { Haul, MapData } from '../../src/sim/maps/map';
import { PACE } from '../../src/sim/vehicle';
import type { Check } from '../check';
import { mean, percent, quantile, share, spread, sum } from '../stats';

/** What the plan wants. */
const AIM = { home: [0.6, 0.85], length: [75, 150], each: [0.2, 0.3], most: 0.7 } as const;
/** The lead has changed when another tanker is so many metres ahead. */
const AHEAD = 5;

/**
 * `HEIST_HEALTH=700` plays it with that much health, and `HEIST_ROAD=2400` on so many metres of road, with a checkpoint about
 * every 350 metres. With `HEIST_GUARDS=off` all the Jeeps only drive along. That is only for a map whose road is a lap, because every other one ends behind its zone.
 */
const usual = HEIST.health;
const roads = new Map<MapData, Haul>();
function settle(map: MapData): void {
  HEIST.health = Number(process.env.HEIST_HEALTH) || usual;
  const long = Number(process.env.HEIST_ROAD);
  if (!map.haul || map.net) return;
  if (!roads.has(map)) roads.set(map, map.haul);
  const { start, zone } = roads.get(map)!;
  const n = Math.round(long / 350);
  map.haul = long ? { start, checkpoints: Array.from({ length: n - 1 }, (_, i) => start + ((i + 1) * long) / n), zone: { ...zone, s: start + long } } : roads.get(map);
}

interface Round {
  why: Why;
  /** Which team has won it, and in which lane that one started. */
  took: number;
  lane: number;
  seconds: number;
  /** What part of the way each tanker did, what was left of its health, and whether it blew up. */
  tanks: { way: number; whole: number; blown: boolean }[];
  hits: { n: number; what: Hit['what']; from: Hit['from'] }[];
  /** How often another tanker took the lead. */
  leads: number;
  /** For how much of the time a tanker that still drove was pushed, two of them pushed it, somebody of another team pressed against it, and it stood still. */
  pushed: number;
  both: number;
  pressed: number;
  stood: number;
  /** The longest time that one of them stood still, in seconds. */
  longest: number;
  /** How many rockets teammates caught for a tanker, and how many Jeeps were wrecked. */
  caught: number;
  wrecks: number;
}
interface Match { road: number; rounds: Round[]; won: number; level: boolean; points: number[] }

/** Tanker Heist. It is good when every team wins as often, when most rounds end with a tanker at the zone, and when some of the others blow up on the way. */
export const heist: Check<Match> = {
  wins: 'being the best of the team that won more rounds',
  kind: () => 'jeep',
  watch(race) {
    settle(race.track.map);
    GUARDS.on = process.env.HEIST_GUARDS !== 'off';
    const game = heistOf(race)!;
    // They were made before anybody said how much health they have.
    for (const t of game.tanks) t.health = HEIST.health;
    const rounds: Round[] = [];
    const fresh = () => ({ hits: [] as Round['hits'], leads: 0, steps: 0, pushed: 0, both: 0, pressed: 0, stood: 0, longest: 0, caught: 0, wrecks: 0 });
    let now = fresh();
    let first = -1;
    let lanes: number[] = [];
    const still = game.tanks.map(() => 0);
    const startsIn = (): number[] => {
      const p = game.road.on(game.road.haul.start).p;
      const across = game.tanks.map((t) => (game.at(t).vehicle.pos.z - p.z) * p.tx - (game.at(t).vehicle.pos.x - p.x) * p.tz);
      return across.map((x) => across.filter((y) => y < x).length);
    };
    game.watch = ({ n, what, from }) => now.hits.push({ n, what, from });
    return {
      step(events) {
        if (race.time < game.from) lanes = startsIn();
        else if (game.ended === null) {
          const { ranks } = game;
          if (ranks[0].team !== first && (first < 0 || game.far(ranks[0]) > game.far(game.tanks[first]) + AHEAD)) {
            if (first >= 0) now.leads++;
            first = ranks[0].team;
          }
          for (const t of game.left) {
            now.steps++;
            if (t.pushers.length) now.pushed++;
            if (t.pushers.length > 1) now.both++;
            if (t.pressers.length) now.pressed++;
            const stands = race.time > game.from + 3 * PACE && Math.abs(game.at(t).vehicle.speed) < 2;
            still[t.team] = stands ? still[t.team] + race.world.timestep / PACE : 0;
            if (stands) now.stood++;
            now.longest = Math.max(now.longest, still[t.team]);
          }
        }
        for (const e of events) {
          if (e.type === 'tanker' && e.what === 'saved') now.caught++;
          else if (e.type === 'thrown' && !game.isTanker(race.racers[e.id])) now.wrecks++;
          else if (e.type === 'round' && e.what === 'ends') {
            const { steps, pushed, both, pressed, stood, ...rest } = now;
            const part = (n: number): number => n / Math.max(1, steps);
            rounds.push({
              ...rest, why: game.why!, took: game.took!, lane: lanes[game.took!], seconds: (game.ended! - game.from) / PACE, pushed: part(pushed), both: part(both), pressed: part(pressed), stood: part(stood),
              tanks: game.tanks.map((t) => ({ way: t.metres / game.long, whole: game.whole(t), blown: t.fate === 'blown' })),
            });
            now = fresh();
            first = -1;
          }
        }
      },
      result() {
        const [a, b] = game.table.map((team) => game.tally[team].won);
        return { road: game.long, rounds, won: game.table[0], level: a === b, points: [...game.points].sort((p, q) => q - p) };
      },
    };
  },
  lines(all) {
    const rounds = all.flatMap((m) => m.rounds);
    if (!rounds.length) return [{ name: 'rounds', value: 'none to count' }];
    const hits = rounds.flatMap((r) => r.hits);
    const total = sum(hits.map((h) => h.n));
    const part = (f: (h: Round['hits'][number]) => boolean): string => percent(sum(hits.filter(f).map((h) => h.n)) / Math.max(1, total));
    const long = rounds.map((r) => r.seconds);
    const why = (w: Why): string => share(rounds.filter((r) => r.why === w).length, rounds.length);
    const each = (n: number, of: (i: number) => number): string => CREWS.map((_, i) => percent(of(i) / n)).join(', ');
    const lost = rounds.map((r) => r.tanks.filter((t) => t.blown).length);
    const often = (what: Hit['what']): string => (hits.filter((h) => h.what === what).length / rounds.length).toFixed(1);
    const aim = `${percent(AIM.each[0])} to ${percent(AIM.each[1])} each`;
    return [
      { name: 'road and health', value: `${all[0].road.toFixed()} m, ${process.env.HEIST_HEALTH || usual}${GUARDS.on ? '' : ', and all the Jeeps only drive along'}` },
      { name: 'a tanker gets home', value: why('home'), aim: `${percent(AIM.home[0])} to ${percent(AIM.home[1])}` },
      { name: 'otherwise', value: `all of them blow up in ${why('gone')}, and the time is up in ${why('late')}` },
      { name: 'tankers blown up', value: `${mean(lost).toFixed(1)} a round. None: ${[0, 1, 2, 3, 4].map((n) => percent(lost.filter((k) => k === n).length / lost.length)).join(', ')} :all four`, aim: 'one to three in most' },
      { name: 'blown up at', value: spread(rounds.flatMap((r) => r.tanks.filter((t) => t.blown).map((t) => t.way)), percent) },
      { name: 'health of the winner', value: spread(rounds.map((r) => r.tanks[r.took].whole), percent) },
      { name: 'a round takes', value: `${quantile(long, 0.5).toFixed()} s in the middle, ${quantile(long, 0.1).toFixed()} to ${quantile(long, 0.9).toFixed()} s for most`, aim: `${AIM.length[0]} to ${AIM.length[1]} s in the middle` },
      { name: 'rounds by team', value: each(rounds.length, (i) => rounds.filter((r) => r.took === i).length), aim },
      { name: 'rounds by lane', value: each(rounds.length, (i) => rounds.filter((r) => r.lane === i).length), aim },
      { name: 'matches by team', value: `${each(all.length, (i) => all.filter((m) => m.won === i).length)}, and as many rounds for two teams in ${share(all.filter((m) => m.level).length, all.length)}`, aim },
      { name: 'the lead changes', value: `${mean(rounds.map((r) => r.leads)).toFixed(1)} times a round, and never in ${percent(rounds.filter((r) => !r.leads).length / rounds.length)}`, aim: 'several times' },
      { name: 'damage through', value: `rockets ${part((h) => h.what === 'rocket')}, rams ${part((h) => h.what === 'ram')}, pressing ${part((h) => h.what === 'press')}, bombs ${part((h) => h.what === 'bomb')}, the road ${part((h) => h.what === 'road')}`, aim: `nothing above ${percent(AIM.most)}` },
      { name: 'hits', value: `${often('rocket')} rockets and ${often('ram')} rams a round, and ${mean(rounds.map((r) => r.caught)).toFixed(1)} rockets that teammates caught` },
      { name: 'rams from', value: (['behind', 'side', 'front'] as const).map((from) => `${from} ${part((h) => h.from === from)}`).join(', ') },
      { name: 'pushed', value: `${percent(mean(rounds.map((r) => r.pushed)))} of the time, and by two of them ${percent(mean(rounds.map((r) => r.both)))}` },
      { name: 'pressed by others', value: `${percent(mean(rounds.map((r) => r.pressed)))} of the time` },
      { name: 'Jeeps wrecked', value: `${mean(rounds.map((r) => r.wrecks)).toFixed(1)} a round` },
      { name: 'stands still', value: `${percent(mean(rounds.map((r) => r.stood)))} of the time, and for ${quantile(rounds.map((r) => r.longest), 0.5).toFixed(1)} s at most in the middle, ${Math.max(...rounds.map((r) => r.longest)).toFixed(1)} s in the worst round` },
      { name: 'put back', value: `${(hits.filter((h) => h.what === 'road').length / rounds.length).toFixed(1)} times a round` },
      { name: 'points of the best', value: [0, 1, 4, 9, 19].map((i) => mean(all.map((m) => m.points[i])).toFixed()).join(', ') + ' for place 1, 2, 5, 10 and 20' },
    ];
  },
};
