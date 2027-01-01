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

/** The best times of this player, in seconds of the race. They are times in a realistic rally car, and only this device keeps them. The older ones are under `rallycars`, and those from before there were any rally cars under `rally`. */
const KEY = 'realrally';
function times(): Partial<Record<MapId, number>> {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '') as unknown;
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
}
export function bestOn(map: MapId): number | null {
  const t = times()[map];
  return typeof t === 'number' && t > 0 ? t : null;
}
/** Keeps a time if it is the best one, and says whether it is. */
export function keepTime(map: MapId, time: number): boolean {
  const was = bestOn(map);
  if (was !== null && was <= time) return false;
  localStorage.setItem(KEY, JSON.stringify({ ...times(), [map]: time }));
  return true;
}
/** Whether this player has been faster than the ghost there. */
export const beatenOn = (map: MapId): boolean => (bestOn(map) ?? Infinity) < (HAUNTS[map]?.time ?? 0);
