import { isMap, mapAfter, mapsFor, MODES, modeOn, modesOf, type MapId, type Mode } from '../sim/maps';

/** A game, and the map that it is played on. */
export interface Choice { mode: Mode; map: MapId }

/** What the people in a room can vote for after a race. `votes` has a number for each of them, which is -1 for whoever has not voted. `chosen` is the one that won, once the vote is over. */
export interface Ballot { choices: Choice[]; votes: number[]; chosen: number | null }

/** How many things people can vote for. They have to fit side by side on a phone. */
const CHOICES = 4;

/** After a game people have this long to pick what comes next, in seconds. Then it starts by itself. */
export const PICKS = 30;
/** So much later it starts, because every page has to build the map first. Whoever is among friends or alone waits less for that than strangers do. */
export const BUILDS = { open: 10, own: 5 };

/** How many games a party can put in a row. */
export const LONGEST_PLAN = 10;
/** Makes a list of games fit to play, whatever somebody sent. */
export function planFrom(list: unknown): Choice[] {
  if (!Array.isArray(list)) return [];
  return (list as (Partial<Choice> | null)[]).slice(0, LONGEST_PLAN).flatMap((c) => (c && isMap(c.map) ? [{ mode: modeOn(c.map, c.mode), map: c.map }] : []));
}

export const sameGame = (a: Choice, b: Partial<Choice> | null | undefined): boolean => a.mode === b?.mode && a.map === b.map;

const pick = <T>(all: readonly T[], rand: () => number): T => all[Math.floor(rand() * all.length)];
function shuffled<T>(all: readonly T[], rand: () => number): T[] {
  const list = [...all];
  for (let i = list.length - 1; i > 0; i--) {
    const k = Math.floor(rand() * (i + 1));
    [list[i], list[k]] = [list[k], list[i]];
  }
  return list;
}

/** Any game on any of its maps. Each game is as likely as the others, however many maps it has. */
export function anything(rand: () => number = Math.random): Choice {
  const mode = pick(MODES, rand);
  return { mode, map: pick(mapsFor(mode), rand) };
}

/**
 * What people can vote for after a game. The first one goes on with the same game on its next map, which is what happens
 * when nobody votes. Two others are other games, and the last one is the same game again on one more map.
 */
export function choicesAfter({ mode, map }: Choice, rand: () => number = Math.random): Choice[] {
  // Whoever has just lost to a ghost wants to try the same road again.
  if (mode === 'rally') {
    const next = mapAfter(map, mode);
    return [{ mode, map }, { mode, map: next }, { mode, map: mapAfter(next, mode) }, modesOf(map).length ? { mode: modeOn(map, 'race'), map } : anything(rand)];
  }
  const list: Choice[] = [{ mode, map: mapAfter(map, mode) }];
  /** Adds a game on a map that people have not just seen, and that is not in the list yet, if it has one. */
  const add = (m: Mode): void => {
    const free = mapsFor(m).filter((id) => !list.some((c) => c.mode === m && c.map === id));
    const seen = [map, ...list.map((c) => c.map)];
    const fresh = free.filter((id) => !seen.includes(id));
    if (free.length) list.push({ mode: m, map: pick(fresh.length ? fresh : free, rand) });
  };
  const others = shuffled(MODES.filter((m) => m !== mode), rand);
  others.slice(0, CHOICES - 2).forEach(add);
  // The map that they come from is not much of a choice.
  if (mapsFor(mode).some((id) => id !== map && id !== list[0].map)) add(mode);
  for (const m of others.slice(CHOICES - 2)) if (list.length < CHOICES) add(m);
  return list;
}

/** Which choice has won. When some have the same number of votes, one of them is drawn. Without any votes it is the first. */
export function winner(choices: Choice[], votes: number[], rand: () => number = Math.random): number {
  const count = choices.map((_, i) => votes.filter((v) => v === i).length);
  const most = Math.max(...count);
  return most ? pick(count.flatMap((n, i) => (n === most ? [i] : [])), rand) : 0;
}
