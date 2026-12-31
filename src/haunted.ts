/** The ghosts of the rally, as this page loads them, and how fast this player has been on each map. */
import type { Race } from './sim/race';
import { HAUNTS } from './sim/ghost';
import type { MapId } from './sim/maps';

const FILES = import.meta.glob<string>('./ghosts/*.bin', { query: '?url&no-inline', import: 'default', eager: true });
const got = new Map<string, Promise<ArrayBuffer>>();

/** Brings the ghost of this map into a race. It takes less than the countdown. */
export function haunt(race: Race, map: MapId): void {
  const url = FILES[`./ghosts/${map}.bin`];
  if (!race.phantom || !url) return;
  const file = got.get(map) ?? fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))));
  got.set(map, file);
  file.then((f) => race.phantom!.load(f), () => {
    // Without it there is still its time to beat.
    got.delete(map);
    race.phantom!.racer.gone = true;
  });
}

/** The best times of this player, in seconds of the race. They are times in a rally car, and only this device keeps them. The older ones, from before there were any, are under `rally`. */
const KEY = 'rallycars';
/** The stages whose road is another one than at first. Nobody could beat a time from the old and much faster road, so times on the new one have a name of their own. */
const REBUILT: Partial<Record<MapId, string>> = { turini: 'turini2', vargasen: 'vargasen2', dunesea: 'dunesea2' };
const named = (map: MapId): string => REBUILT[map] ?? map;
function times(): Record<string, number | undefined> {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '') as unknown;
    return all && typeof all === 'object' ? { ...all } : {};
  } catch {
    return {};
  }
}
export function bestOn(map: MapId): number | null {
  const t = times()[named(map)];
  return typeof t === 'number' && t > 0 ? t : null;
}
/** Keeps a time if it is the best one, and says whether it is. */
export function keepTime(map: MapId, time: number): boolean {
  const was = bestOn(map);
  if (was !== null && was <= time) return false;
  localStorage.setItem(KEY, JSON.stringify({ ...times(), [named(map)]: time }));
  return true;
}
/** Whether this player has been faster than the ghost there. */
export const beatenOn = (map: MapId): boolean => (bestOn(map) ?? Infinity) < (HAUNTS[map]?.time ?? 0);
