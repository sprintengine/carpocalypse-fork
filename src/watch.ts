import { racing } from './sim/out';
import type { Race, Racer } from './sim/race';
import { PACE } from './sim/vehicle';

/** Somebody else has to lead for so many seconds of the race before the camera goes over to them. */
const LEADS = 2 * PACE;

/** Whether the race is over for somebody, so that they see the results. Whoever is out waits for the others, unless no room runs the race any more. */
export const through = (race: Race, id: number, following: boolean): boolean => {
  const { finishedAt, outAt } = race.racers[id];
  // In a convoy nobody is through before the match is.
  if (race.crew) return race.settled;
  return finishedAt !== null || (outAt !== null && (race.settled || !following));
};

/** Whom somebody watches who is out themselves, or who waits for their team: whoever leads, or the last one of the team, until they pick another one. */
export class Watch {
  /** The racer in the picture, or null as long as there is nobody to see. */
  at: number | null = null;
  /** They have picked this one, so the camera stays there whoever leads. */
  private picked = false;
  /** Since when somebody else leads. */
  private since = Infinity;

  /** `whom` picks the one to watch, and `among` says whom else they can go on to. */
  constructor(private readonly whom = (race: Race): Racer | undefined => race.standings.find(racing), private readonly among: (r: Racer) => boolean = racing) {}

  /** Call this once per frame. It says whether the camera has to go to somebody else now. */
  tick(race: Race): boolean {
    const lead = this.whom(race);
    // Once nobody is on the way any more, the picture stays with whoever won, or where it was.
    if (!lead) return this.go(this.at !== null && race.racers[this.at].outAt === null ? this.at : race.standings.find((r) => r.outAt === null)?.id ?? null);
    if (this.at === null || !racing(race.racers[this.at])) {
      this.picked = false;
      return this.go(lead.id);
    }
    if (this.picked || lead.id === this.at) this.since = Infinity;
    else this.since = Math.min(this.since, race.time);
    return race.time - this.since > LEADS && this.go(lead.id);
  }

  /** Goes on to the next one behind, and from the last one to whoever leads. */
  next(race: Race): boolean {
    const all = race.standings.filter(this.among);
    if (!all.length) return false;
    this.picked = true;
    return this.go(all[(all.findIndex((r) => r.id === this.at) + 1) % all.length].id);
  }

  private go(to: number | null): boolean {
    this.since = Infinity;
    const cut = to !== null && to !== this.at;
    this.at = to;
    return cut;
  }
}
