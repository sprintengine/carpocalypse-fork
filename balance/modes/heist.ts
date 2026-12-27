import { HEIST, heistOf, type Hit, type How } from '../../src/sim/heist';
import type { Haul, MapData } from '../../src/sim/maps/map';
import { PACE } from '../../src/sim/vehicle';
import type { Check } from '../check';
import { mean, percent, quantile, share, spread, sum } from '../stats';

/** What the plan wants. */
const AIM = { home: [0.4, 0.55], length: [80, 150], half: 0.5, most: 0.7 } as const;

/**
 * `HEIST_HEALTH=700` plays it with that much health, and `HEIST_ROAD=2400` on so many metres of road, with a checkpoint about
 * every 350 metres. That is only for a map whose road is a lap, because every other one ends behind its zone.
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
  how: How;
  seconds: number;
  /** What part of the way the tanker did. */
  way: number;
  /** What was left of its health, from 0 to 1. */
  whole: number;
  hits: { n: number; what: Hit['what']; from: Hit['from'] }[];
}
interface Match { road: number; rounds: Round[]; /** The best one had driven, with a tanker that arrived or without. */ driver: 'home' | 'lost' | null; points: number[] }

/** Tanker Heist. It is good when about half of the tankers arrive, and when most of the others get far. */
export const heist: Check<Match> = {
  wins: 'the most points after three rounds, as driver or as attacker',
  kind: () => 'jeep',
  watch(race) {
    settle(race.track.map);
    const game = heistOf(race)!;
    // It was made before anybody said how much health it has.
    game.health = HEIST.health;
    const rounds: Round[] = [];
    const drivers: number[] = [];
    let hits: Round['hits'] = [];
    game.watch = ({ n, what, from }) => hits.push({ n, what, from });
    return {
      step(events) {
        for (const e of events) if (e.type === 'round' && e.what === 'ends') {
          rounds.push({ how: game.how!, seconds: (game.ended! - game.from) / PACE, way: game.way, whole: game.whole, hits });
          drivers.push(game.driver);
          hits = [];
        }
      },
      result() {
        const best = race.standings[0].id;
        const drove = drivers.indexOf(best);
        const { start, zone } = game.road.haul;
        return { road: zone.s - start, rounds, driver: drove < 0 ? null : rounds[drove].how === 'home' ? 'home' : 'lost', points: [...game.points].sort((a, b) => b - a) };
      },
    };
  },
  lines(all) {
    const rounds = all.flatMap((m) => m.rounds);
    if (!rounds.length) return [{ name: 'rounds', value: 'none to count' }];
    const home = rounds.filter((r) => r.how === 'home');
    const lost = rounds.filter((r) => r.how !== 'home');
    const hits = rounds.flatMap((r) => r.hits);
    const total = sum(hits.map((h) => h.n));
    const part = (f: (h: Round['hits'][number]) => boolean): string => percent(sum(hits.filter(f).map((h) => h.n)) / Math.max(1, total));
    const long = rounds.map((r) => r.seconds);
    const resets = rounds.map((r) => r.hits.filter((h) => h.what === 'road').length);
    return [
      { name: 'road and health', value: `${all[0].road.toFixed()} m, ${process.env.HEIST_HEALTH || usual}` },
      { name: 'the tanker arrives', value: share(home.length, rounds.length), aim: `${percent(AIM.home[0])} to ${percent(AIM.home[1])}` },
      { name: 'with health left', value: home.length ? spread(home.map((r) => r.whole), percent) : 'never' },
      { name: 'it blows up', value: `${share(rounds.filter((r) => r.how === 'blown').length, rounds.length)}, and the time is up in ${share(rounds.filter((r) => r.how === 'late').length, rounds.length)}` },
      { name: 'a round takes', value: `${quantile(long, 0.5).toFixed()} s in the middle, ${quantile(long, 0.1).toFixed()} to ${quantile(long, 0.9).toFixed()} s for most`, aim: `${AIM.length[0]} to ${AIM.length[1]} s in the middle` },
      { name: 'lost beyond halfway', value: share(lost.filter((r) => r.way > 0.5).length, lost.length), aim: `at least ${percent(AIM.half)}` },
      { name: 'lost at', value: lost.length ? spread(lost.map((r) => r.way), percent) : 'never' },
      { name: 'damage through', value: `rockets ${part((h) => h.what === 'rocket')}, rams ${part((h) => h.what === 'ram')}, bombs ${part((h) => h.what === 'bomb')}, the road ${part((h) => h.what === 'road')}`, aim: `rockets the most, and nothing above ${percent(AIM.most)}` },
      { name: 'rockets that hit', value: `${mean(rounds.map((r) => r.hits.filter((h) => h.what === 'rocket').length)).toFixed(1)} a round, one every ${(sum(long) / Math.max(1, hits.filter((h) => h.what === 'rocket').length)).toFixed(1)} s` },
      { name: 'rams from', value: (['behind', 'side', 'front'] as const).map((from) => `${from} ${part((h) => h.from === from)}`).join(', ') },
      { name: 'put back', value: `${mean(resets).toFixed(1)} times a round, never in ${share(resets.filter((n) => !n).length, resets.length)}` },
      { name: 'the winner', value: `had driven a tanker that arrived in ${share(all.filter((m) => m.driver === 'home').length, all.length)}, one that did not in ${share(all.filter((m) => m.driver === 'lost').length, all.length)}` },
      { name: 'points of the best', value: [0, 1, 2, 4, 9].map((i) => mean(all.map((m) => m.points[i])).toFixed()).join(', ') + ' for place 1, 2, 3, 5 and 10' },
    ];
  },
};
