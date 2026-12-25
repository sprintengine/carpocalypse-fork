import type { FlagHud } from './flaghud';
import type { Stage } from './render/stage';
import type { Race } from './sim/race';

/** The race that is on the screen, for everything that shows it. */
export interface Playing {
  stage: Stage;
  race: Race;
  /** Which racer this player drives. */
  mine: number;
  /** Only in capture the flag. */
  teams: FlagHud | null;
}
