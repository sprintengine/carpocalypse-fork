import type { ArenaHud } from './arenahud';
import type { FlagHud } from './flaghud';
import type { InfectedHud } from './infectedhud';
import type { Actors } from './render/actors';
import type { Stage } from './render/stage';
import type { Race } from './sim/race';

/** The race that is on the screen, for everything that shows it. */
export interface Playing {
  stage: Stage;
  race: Race;
  actors: Actors;
  /** Which racer this player drives. */
  mine: number;
  /** Only in capture the flag. */
  teams: FlagHud | null;
  /** Only in infected. */
  plague: InfectedHud | null;
  /** Whichever of the two is on. */
  board: ArenaHud | null;
  /** Whether it is the race between bots behind the landing page, where nothing happens to this player. */
  demo: boolean;
}
