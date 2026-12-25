import { Track } from '../track';
import { canyon } from './canyon';
import { cauldron } from './cauldron';
import { ember } from './ember';
import { frost } from './frost';
import { jungle } from './jungle';
import { snowpark } from './snowpark';
import type { MapData } from './map';

/** Every map in the game, in the order in which people see them. The look of each one is in `src/render/looks`. */
export const MAPS = {
  canyon,
  snowpark,
  cauldron,
  jungle,
  ember,
  frost,
} satisfies Record<string, MapData>;

export type MapId = keyof typeof MAPS;
export const MAP_IDS = Object.keys(MAPS) as MapId[];
/** What people play on a map: they race on it, or two teams capture the flag. */
export type Mode = 'race' | 'flags';
export const modeOf = (id: MapId): Mode => ((MAPS[id] as MapData).arena ? 'flags' : 'race');
export const mapsFor = (mode: Mode): MapId[] => MAP_IDS.filter((id) => modeOf(id) === mode);
/** The map that follows on this one. Each mode goes round its own maps, so the only map of a mode follows on itself. */
export function mapAfter(id: MapId): MapId {
  const ids = mapsFor(modeOf(id));
  return ids[(ids.indexOf(id) + 1) % ids.length];
}
export const isMap = (m: unknown): m is MapId => typeof m === 'string' && Object.hasOwn(MAPS, m);

const built = new Map<MapId, Track>();
/** The track of a map. It takes a while to build, so that happens once, the first time that somebody needs it. */
export function trackOf(id: MapId): Track {
  let track = built.get(id);
  if (!track) built.set(id, (track = new Track(MAPS[id])));
  return track;
}
