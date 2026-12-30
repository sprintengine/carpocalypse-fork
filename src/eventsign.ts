import type { Playing } from './playing';
import type { Place } from './sim/calamity';

/** Whoever joins so many seconds after it began sees for themselves how it goes. */
const FRESH = 3;

/** Announces the one big thing that happens in a race, once and as it begins. */
export class EventSign {
  private was = false;

  constructor(private readonly announce: (kind: Place['kind']) => void) {}

  /** Another race begins. */
  clear(): void {
    this.was = false;
  }

  tick({ race: { calamity, racers }, mine, demo, after }: Playing): void {
    if (!calamity || calamity.since === null || this.was) return;
    this.was = true;
    if (!demo && !after && calamity.age < FRESH && racers[mine].finishedAt === null) this.announce(calamity.plan.kind);
  }
}
