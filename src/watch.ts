import type { Convoy } from './sim/convoy';
import type { Race, Racer } from './sim/race';
import { PACE } from './sim/vehicle';

/** Somebody else has to lead for so many seconds of the race before the camera goes over to them. */
const LEADS = 2 * PACE;

/** Whether the race is over for somebody, so that they see the results by themselves. Whoever is out watches the others first. `following` is false once the room has ended a race that still goes on here. */
export const through = (race: Race, id: number, following: boolean): boolean => {
  const { finishedAt, outAt } = race.racers[id];
  // In a convoy nobody is through before the match is.
  if (race.crew) return race.settled;
  return finishedAt !== null || (outAt !== null && (race.settled || !following));
};

/** Whom somebody watches who is through themselves, or who waits for their team: whoever leads, or the last one of the team, until they pick another one. */
export class Watch {
  /** The racer in the picture, or null as long as there is nobody to see. */
  at: number | null = null;
  /** They have picked this one, so the camera stays there whoever leads. */
  private picked = false;
  /** Since when somebody else leads. */
  private since = Infinity;

  /** `whom` picks the one to watch, `among` says whom else they can go on to, and those of them whom `first` names come before the others. */
  constructor(private readonly whom = (race: Race): Racer | undefined => race.standings.find((r) => race.drives(r)), private readonly among: (r: Racer, race: Race) => boolean = (r, race) => race.drives(r), private readonly first: (r: Racer) => boolean = () => false) {}

  /** For a convoy: the last one of the own team, and then whoever else is still on the way. */
  static team(game: Convoy, side: number): Watch {
    const own = (r: Racer): boolean => game.side(r) === side;
    return new Watch((race) => {
      const last = game.last(side);
      return race.drives(last) ? last : race.standings.find((r) => race.drives(r));
    }, undefined, own);
  }

  /** Call this once per frame. It says whether the camera has to go to somebody else now. */
  tick(race: Race): boolean {
    // Whoever has come over the line drives off the cliff there, and nobody wants to miss that.
    if (this.at !== null && race.falling(this.at)) return false;
    const lead = this.whom(race);
    // Once nobody is on the way any more, the picture stays with whoever won, or where it was.
    if (!lead) return this.go(this.at !== null && race.racers[this.at].outAt === null ? this.at : race.standings.find((r) => r.outAt === null)?.id ?? null);
    if (this.at === null || !race.drives(race.racers[this.at])) {
      this.picked = false;
      return this.go(lead.id);
    }
    if (this.picked || lead.id === this.at) this.since = Infinity;
    else this.since = Math.min(this.since, race.time);
    return race.time - this.since > LEADS && this.go(lead.id);
  }

  /** Goes on to the next one behind, and from the last one to whoever leads. */
  next(race: Race): boolean {
    const free = race.standings.filter((r) => this.among(r, race));
    const all = [...free.filter(this.first), ...free.filter((r) => !this.first(r))];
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
