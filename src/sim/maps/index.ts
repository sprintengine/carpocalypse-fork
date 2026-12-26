import type { Mode } from '../arena';
import { Track } from '../track';
import { canyon } from './canyon';
import { cauldron } from './cauldron';
import { dunes } from './dunes';
import { ember } from './ember';
import { frost } from './frost';
import { gulch } from './gulch';
import { jungle } from './jungle';
import { snowpark } from './snowpark';
import type { MapData } from './map';
import { yard } from './yard';

/** Every map in the game, in the order in which people see them. The look of each one is in `src/render/looks`. */
export const MAPS = {
  canyon,
  snowpark,
  cauldron,
  jungle,
  ember,
  frost,
  gulch,
  dunes,
  yard,
} satisfies Record<string, MapData>;

export type MapId = keyof typeof MAPS;
/** The maps that people can pick. The test yard is not one of them, and the server does not take it either. */
export const MAP_IDS = (Object.keys(MAPS) as MapId[]).filter((id) => id !== 'yard');
export type { Mode } from '../arena';
/** What people can play on a map. The first one is what it is usually for. */
export const modesOf = (id: MapId): Mode[] => (MAPS[id] as MapData).arena?.plays ?? ['race', ...((MAPS[id] as MapData).also ?? [])];
export const mapsFor = (mode: Mode): MapId[] => MAP_IDS.filter((id) => modesOf(id).includes(mode)).sort((a, b) => modesOf(a).indexOf(mode) - modesOf(b).indexOf(mode));
/** Every game that has a map, in the order in which maps name them. The picker, the search for a match and the vote offer these. */
export const MODES: readonly Mode[] = [...new Set(MAP_IDS.flatMap(modesOf))];
/** What people play on this map when they asked for `mode`. */
export const modeOn = (id: MapId, mode: unknown): Mode => modesOf(id).find((m) => m === mode) ?? modesOf(id)[0];
/** The map that follows on this one. Each mode goes round its own maps, so the only map of a mode follows on itself. */
export function mapAfter(id: MapId, mode: Mode = modesOf(id)[0]): MapId {
  const ids = mapsFor(mode);
  return ids[(ids.indexOf(id) + 1) % ids.length] ?? id;
}
export const isMap = (m: unknown): m is MapId => (MAP_IDS as unknown[]).includes(m);

const built = new Map<MapId, Track>();
/** The track of a map. It takes a while to build, so that happens once, the first time that somebody needs it. */
export function trackOf(id: MapId): Track {
  let track = built.get(id);
  if (!track) built.set(id, (track = new Track(MAPS[id])));
  return track;
}
