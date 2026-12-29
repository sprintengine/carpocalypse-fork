import { availableParallelism } from 'node:os';
import type { MapData } from '../src/sim/maps/map';
import { mapsFor, MAPS, MAP_IDS, type MapId, type Mode } from '../src/sim/maps';
import { FIELDS, type Order } from './jobs';
import { CHECKS } from './modes';

export const USAGE = `npm run balance -- <mode> [map] [races] [--seed=1] [--workers=3] [--addons]

  mode     ${Object.keys(CHECKS).join(', ')}
  map      ${MAP_IDS.join(', ')}. Without one, every map of the mode
  races    for each map, once with light cars only and once with some heavy ones. 32 without a number
  seed     another one plays other matches
  workers  how many matches run side by side. BALANCE_WORKERS says it as well. One core stays free without either
  addons   everybody draws lots for their add-ons, and a table says how many places each of them is worth`;

/** Somebody asked for what does not exist. They get to see the sentence, and no trace of the code. */
export class Mistake extends Error {}

function whole(what: string, text: string, least: number): number {
  const n = Number(text);
  if (!/^\d+$/.test(text) || n < least || n > 2 ** 32 - 1) throw new Mistake(`${what} has to be a whole number from ${least} on, and not "${text}".`);
  return n;
}

export function parse(args: readonly string[], env: Record<string, string | undefined> = {}): Order {
  const options = new Map<string, string>();
  const words: string[] = [];
  for (const a of args) {
    if (!a.startsWith('-')) {
      words.push(a);
      continue;
    }
    if (a === '--addons') {
      options.set('addons', '');
      continue;
    }
    const [, name, value] = /^--(seed|workers)=(.*)$/.exec(a) ?? [];
    if (!name) throw new Mistake(`"${a}" is not an option. There are --seed=1, --workers=3 and --addons.`);
    options.set(name, value);
  }
  const mode = words.shift();
  if (!mode) throw new Mistake('Which mode?');
  if (!Object.hasOwn(CHECKS, mode)) throw new Mistake(`There is no mode "${mode}" to check. There are ${Object.keys(CHECKS).join(', ')}.`);
  // Without a map, the number may come right after the mode.
  const map = words.length && !/^\d/.test(words[0]) ? words.shift() : undefined;
  // A map can have a road for the heist without being offered for it, to try things out.
  const fits = mode === 'heist' && map ? MAP_IDS.filter((id) => (MAPS[id] as MapData).haul) : mapsFor(mode as Mode);
  if (map !== undefined && !fits.includes(map as MapId)) {
    const why = (MAP_IDS as string[]).includes(map) ? `Nobody can play ${mode} on ${map}.` : `There is no map "${map}".`;
    throw new Mistake(`${why} For ${mode} there are ${fits.join(', ') || 'no maps yet'}.`);
  }
  if (!fits.length) throw new Mistake(`No map is for ${mode} yet.`);
  const races = words.length ? whole('The number of races', words.shift()!, 1) : 32;
  if (words.length) throw new Mistake(`"${words[0]}" is too much.`);
  return {
    mode: mode as Mode,
    maps: map ? [map as MapId] : fits,
    races,
    fields: options.has('addons') ? ['addons'] : FIELDS,
    base: whole('The seed', options.get('seed') ?? '1', 0),
    workers: whole('The number of workers', options.get('workers') ?? env.BALANCE_WORKERS ?? String(Math.max(1, availableParallelism() - 1)), 1),
  };
}
