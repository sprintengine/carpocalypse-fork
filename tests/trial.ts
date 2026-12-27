import { PLAY } from '../src/net/wire';
import { MAPS, type Mode } from '../src/sim/maps';
import type { MapData } from '../src/sim/maps/map';
import type { Race } from '../src/sim/race';
import { ROADS } from '../src/sim/roads';
import { Rules } from '../src/sim/rules';

/** A game on a road that exists only in tests, with a byte for the network that no game has. */
export const TRIAL = 'trial' as Mode;
PLAY[TRIAL] = 99;

/** Nobody goes out in it but those whom the test names. */
export class Trial extends Rules {
  readonly doomed = new Set<number>();
  /** Something that only the server knows, for every racer. */
  spares = this.race.racers.map(() => 1);
  /** The test may take these away. */
  finish = true;
  things = true;

  step(): void {
    if (!this.race.judge) return;
    for (const id of this.doomed) this.race.putOut(this.race.racers[id]);
  }

  override get endless(): boolean {
    return !this.finish;
  }

  override get pickups(): boolean {
    return this.things;
  }

  override get said(): number[] {
    return this.spares;
  }

  override heed(said: number[]): void {
    this.spares = said;
  }
}

/** Lets people play it on Red Canyon, as a map does that names it. */
export function trial(): void {
  ROADS[TRIAL] = (race) => new Trial(race);
  (MAPS.canyon as MapData).also = [TRIAL];
}
export const rulesOf = (race: Race): Trial => race.rules as Trial;
/** These go out with the next step. */
export const doom = (race: Race, ...ids: number[]): void => ids.forEach((id) => rulesOf(race).doomed.add(id));
