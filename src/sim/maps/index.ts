import type { Mode } from '../arena';
import { Track } from '../track';
import { canyon } from './canyon';
import { carnival } from './carnival';
import { cauldron } from './cauldron';
import { dunes } from './dunes';
import { dunesea } from './dunesea';
import { ember } from './ember';
import { frost } from './frost';
import { gulch } from './gulch';
import { harbour } from './harbour';
import { jungle } from './jungle';
import { killard } from './killard';
import { killardloop } from './killardloop';
import { runaway } from './runaway';
import { scrapyard } from './scrapyard';
import { snowpark } from './snowpark';
import { stormcoast } from './stormcoast';
import { turini } from './turini';
import { vargasen } from './vargasen';
import type { MapData } from './map';
import { drift } from './drift';
import { yard } from './yard';

/** Every map in the game, in the order in which people see them. The look of each one is in `src/render/looks`. */
export const MAPS = {
  canyon,
  snowpark,
  cauldron,
  jungle,
  stormcoast,
  carnival,
  runaway,
  killard,
  killardloop,
  ember,
  frost,
  gulch,
  dunes,
  harbour,
  scrapyard,
  turini,
  vargasen,
  dunesea,
  yard,
  drift,
} satisfies Record<string, MapData>;

export type MapId = keyof typeof MAPS;
/** Nobody can pick these, and the server does not take them either. Those are only the test yard and the drift yard. Take a map out of this list to offer it. */
const HIDDEN: MapId[] = ['yard', 'drift'];
/** Nobody plays these with others, so the server never hears of them, and neither a match nor a vote offers them. */
const SOLO: readonly Mode[] = ['rally'];
export type { Mode } from '../arena';
/** Everything that somebody who is alone can play on a map. The first one is what it is usually for. */
function playsOf(id: MapId): Mode[] {
  const { arena, only, also = [] }: MapData = MAPS[id];
  return arena?.plays ?? (only ? [only] : ['race', ...also]);
}
/** What people can play on a map together. */
export const modesOf = (id: MapId): Mode[] => playsOf(id).filter((m) => !SOLO.includes(m));
/** The maps that somebody who is alone can pick. */
export const ALL_IDS = (Object.keys(MAPS) as MapId[]).filter((id) => !HIDDEN.includes(id));
/** The maps that people can pick together. */
export const MAP_IDS = ALL_IDS.filter((id) => modesOf(id).length);
export const mapsFor = (mode: Mode): MapId[] => ALL_IDS.filter((id) => playsOf(id).includes(mode)).sort((a, b) => playsOf(a).indexOf(mode) - playsOf(b).indexOf(mode));
/** Every game that has a map, in the order in which maps name them. The search for a match and the vote offer these. */
export const MODES: readonly Mode[] = [...new Set(MAP_IDS.flatMap(modesOf))];
/** What people play on this map when they asked for `mode`. */
export const modeOn = (id: MapId, mode: unknown): Mode => modesOf(id).find((m) => m === mode) ?? modesOf(id)[0];
/** The same for somebody who is alone. */
export const soloOn = (id: MapId, mode: unknown): Mode => playsOf(id).find((m) => m === mode) ?? playsOf(id)[0];
/** The map that follows on this one. Each mode goes round its own maps, so the only map of a mode follows on itself. */
export function mapAfter(id: MapId, mode: Mode = playsOf(id)[0]): MapId {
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
