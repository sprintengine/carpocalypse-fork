/** How a race has ended, for the leaderboards and for what people keep of their own races. */
import { CAST } from '../sim/cast';
import type { MapId, Mode } from '../sim/maps';
import { racing } from '../sim/out';
import type { Race, Racer } from '../sim/race';
import { teamOf } from '../sim/teams';
import { PACE } from '../sim/vehicle';
import { TEXT } from '../text';
import { sameAs, TIMED, type Outcome, type Score } from './score';

/** Nobody can tell these apart from a bot, or from anybody else who has not picked a name. */
const USUAL = new Set([...CAST.map((c) => c.name), TEXT.you, TEXT.somebody].map(sameAs));
/** Whether somebody has given themselves a name. Nobody else is on a leaderboard. */
export const isNamed = (name: string): boolean => !!name && !USUAL.has(sameAs(name));

/** How one of them did. In a game of teams everybody on the best one has won. */
export function scoreOf(race: Race, r: Racer, mode: Mode): Pick<Score, 'place' | 'won' | 'time' | 'kind'> {
  const first = race.teams ? race.teams.won === teamOf(r.id) : (race.crew && race.rules ? race.rules.paid(r) : r.place) === 1;
  // The room may end a race before anybody is there, and then whoever leads it has won nothing.
  const won = first && (r.finishedAt !== null || !!race.rules?.over);
  // Whoever took over a bot has not driven the whole way.
  const time = TIMED.includes(mode) && r.finishedAt !== null && !race.late.has(r.id) ? r.finishedAt / PACE : null;
  return { place: r.place, won, time, kind: r.vehicle.car ?? r.vehicle.kind };
}

/** `drove` are the names of the people who got to the end, by the numbers of their racers, and `had` are all the racers that were ever with a person. */
export function outcomeOf(race: Race, map: MapId, mode: Mode, drove: ReadonlyMap<number, string>, had: ReadonlySet<number>): Outcome {
  // Once a person has come over the line, or the game itself is decided, those behind have lost. But when everybody was out early the race stops in the middle, and nobody knows what the bots would have done.
  const fair = !!race.rules?.over || race.racers.some((r) => drove.has(r.id) && r.finishedAt !== null);
  const scores = race.racers.flatMap((r): Score[] => {
    const name = drove.get(r.id);
    if (name !== undefined ? !isNamed(name) : had.has(r.id)) return [];
    if (!fair && (name === undefined || racing(r))) return [];
    const score = scoreOf(race, r, mode);
    return [name !== undefined ? { ...score, name, bot: false } : { ...score, name: race.castOf(r.id).name, bot: true, kind: '' }];
  });
  return { id: crypto.randomUUID(), mode, map, of: race.racers.length, scores };
}
