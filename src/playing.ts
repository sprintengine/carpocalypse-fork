import type { ArenaHud } from './arenahud';
import type { ConvoyHud } from './convoyhud';
import type { FlagHud } from './flaghud';
import type { HeistHud } from './heisthud';
import type { HuntHud } from './hunthud';
import type { InfectedHud } from './infectedhud';
import type { LastHud } from './lasthud';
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
  /** Which racer is in the picture. It is another one while this player is out and watches. */
  eye: number;
  /** Only in capture the flag. */
  teams: FlagHud | null;
  /** Only in infected. */
  plague: InfectedHud | null;
  /** What lies over the picture in any game on an arena. */
  board: ArenaHud | null;
  /** Only in Last One Rolling. */
  last: LastHud | null;
  /** Only in Convoy. */
  convoy: ConvoyHud | null;
  /** Only in Tanker Heist. */
  heist: HeistHud | null;
  /** Only where everybody drives for themselves: the rival of this player, and who has a price on their head. */
  hunt: HuntHud | null;
  /** This player has seen the results already, and only watches the rest. */
  after: boolean;
  /** Whether it is the race between bots behind the landing page, where nothing happens to this player. */
  demo: boolean;
}
