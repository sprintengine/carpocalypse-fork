import { between } from './cast';
import { HILL, type Hill } from './hill';
import type { Field } from './nav';
import { Pilot, type Goal, type Mind as Base } from './pilot';
import type { Race, Racer } from './race';
import { teamOf, type Team } from './teams';
import { PACE } from './vehicle';

/** What a bot does now: it stays in the ring, goes for whoever comes near it, or waits at the next place. */
type Role = 'hold' | 'hunt' | 'early';
interface Mind extends Base {
  role: Role;
  /** They are where they want to be, and stay there. */
  stands: boolean;
}

/** How many of a team should be in the ring. */
const HOLD = 2;
/** They share out their roles again this often, in seconds of the race. Whoever has one keeps it unless somebody else is this much nearer, in squares of open ground. */
const AGAIN = { every: 1, keeps: 12 };
/** A person who is this close to the ring, or to the next place, does what a bot would have to do there, in metres. */
const NEAR = 26;
/** They stop when they are this close to the middle of the ring. No car can go round in it. */
const STANDS = 4.5;
/** A foe who is this close to the ring is met at its edge, so that the armour on the nose takes the hit, and not the side. `edge` is how far that is from the middle, in metres. */
const MEET = { from: 30, edge: 3.5 };
/** How fast they may be there, and how much faster for each metre that is still left. On ice they stop later. */
const COMES = { pace: 5, more: 0.9, ice: 0.4 };
/** Hunters go for whoever is this close to the ring, in metres. */
const GUARD = 14;
/** Everybody goes for a foe who is this close in front of them, and a hot temper for one who is up to `hot` metres further away. Somebody they are furious with counts from further still. */
const REACH = { foe: 20, hot: 22, fury: 90 };
/** Whoever holds the ring only leaves it for somebody who is this close to it. */
const DOOR = 2;
/** What a bot does on the way, in metres per second of the race. Whoever would come too late goes to the next place at once. */
const PACED = 20;

/** Drives the bots in King of the Hill. */
export class Keepers extends Pilot<Mind> {
  private readonly sharedAt: [number, number] = [-Infinity, -Infinity];

  constructor(race: Race, private readonly hill: Hill, rand: () => number) {
    super(race, hill, rand, (r, mind) => ({ ...mind, role: r.id % 4 < 2 ? 'hold' : 'hunt', stands: false }));
  }

  /** What each bot of a team does, for tests. */
  roles(team: Team): Role[] {
    return this.race.racers.filter((r) => teamOf(r.id) === team && r.bot).map((r) => this.minds[r.id].role);
  }

  /** They never take the path that floods. It is hardly shorter, and it ends in a step where many get stuck until the lava comes. */
  private way(to: { x: number; z: number }): Field {
    return this.hill.nav.to(to.x, to.z, true);
  }

  /** How long the way to a place is for them, in squares of open ground. */
  private cost(r: Racer, to: { x: number; z: number }): number {
    const { x, z } = r.vehicle.pos;
    return this.hill.nav.costAt(this.way(to), x, z);
  }

  /** Shares out what there is to do among the bots of a team. People do what they like, so the bots do the rest. */
  private share(team: Team): void {
    const { hill, race } = this;
    const all = race.racers.filter((r) => teamOf(r.id) === team && this.there(r));
    const people = all.filter((r) => !r.bot);
    const left = new Set(all.filter((r) => r.bot));
    const nearest = (to: { x: number; z: number }, role: Role): Racer | null => {
      let [best, least]: [Racer | null, number] = [null, Infinity];
      for (const r of left) {
        const far = this.cost(r, to) - (this.minds[r.id].role === role ? AGAIN.keeps : 0);
        if (far < least) [best, least] = [r, far];
      }
      return best;
    };
    const give = (role: Role, to: { x: number; z: number }): void => {
      const r = nearest(to, role);
      if (!r) return;
      left.delete(r);
      this.minds[r.id].role = role;
    };
    const { spot, next } = hill;
    for (let n = people.filter((r) => this.far(r, spot) < NEAR).length; n < HOLD; n++) give('hold', spot);
    if (next && !people.some((r) => this.far(r, next) < NEAR)) give('early', next);
    for (const r of left) this.minds[r.id].role = 'hunt';
    // Whoever is out does nothing for now, so nobody counts on them.
    for (const r of race.racers) if (r.bot && teamOf(r.id) === team && !this.there(r)) this.minds[r.id].role = 'hunt';
  }

  protected goal(r: Racer): Goal {
    const { hill, race } = this;
    const team = teamOf(r.id);
    if (race.time > this.sharedAt[team] + AGAIN.every * PACE) {
      this.sharedAt[team] = race.time;
      this.share(team);
    }
    const { spot, next } = hill;
    const { role } = this.minds[r.id];
    if (next && (role === 'early' || (this.cost(r, spot) * 2.5) / PACED > hill.stays)) return this.into(r, next);
    if (role !== 'hunt') return this.into(r, spot);
    const foes = race.racers.filter((o) => teamOf(o.id) !== team && this.there(o) && !hill.safe(o) && this.far(o, spot) < GUARD * this.habits[r.id].guard);
    // Somebody in the ring comes first.
    const worth = (o: Racer): number => this.far(r, o.vehicle.pos) - (this.far(o, spot) < HILL.radius ? 40 : 0);
    const foe = foes.length ? foes.reduce((a, b) => (worth(b) < worth(a) ? b : a)) : null;
    if (foe) {
      const { x, z } = foe.vehicle.pos;
      return { x, z, way: this.way({ x, z }), who: foe };
    }
    // With nobody to hunt they are of most use in the ring.
    return this.into(r, spot);
  }

  /** To the ring, and then they stay in it, with the nose towards whoever comes. */
  private into(r: Racer, to: { x: number; z: number }): Goal {
    const far = this.far(r, to);
    const own = this.habits[r.id];
    const most = COMES.pace * own.comes + far * (this.holds(to.x, to.z) < 1 ? COMES.ice : COMES.more) * own.more;
    if (far > HILL.radius) return { x: to.x, z: to.z, way: this.way(to), most };
    const foe = this.race.racers.filter((o) => !this.hill.friends(r, o) && this.there(o) && this.far(o, to) < MEET.from).sort((a, b) => this.far(a, to) - this.far(b, to))[0];
    this.minds[r.id].stands = !foe && far < STANDS * own.stands;
    if (!foe) return { ...to, way: null, most: far < STANDS * own.stands ? -2 : COMES.pace };
    const { pos } = foe.vehicle;
    const edge = Math.min(HILL.radius, MEET.edge * own.edge);
    const part = edge / Math.max(edge, this.far(foe, to));
    return { x: to.x + (pos.x - to.x) * part, z: to.z + (pos.z - to.z) * part, way: null, most: COMES.pace };
  }

  protected override think(r: Racer): void {
    this.minds[r.id].stands = false;
    super.think(r);
  }

  /** Whoever stands in the ring on purpose is not stuck. */
  protected override free(r: Racer, mind: Mind, angle: number): void {
    if (!mind.stands || mind.prey) return super.free(r, mind, angle);
    const { x, z } = r.vehicle.pos;
    Object.assign(mind, { still: 0, back: 0, was: { x, z, at: this.race.time } });
    Object.assign(r.controls, { throttle: 0, boost: false, handbrake: Math.abs(r.vehicle.speed) < 2 });
  }

  /** Somebody of the other team whom they can hit from here. */
  protected hunt(r: Racer): Racer | null {
    const { race, hill } = this;
    const v = r.vehicle;
    const { role } = this.minds[r.id];
    const { spot } = hill;
    const own = this.habits[r.id];
    const reach = (REACH.foe + between(race.bite, 0, REACH.hot * (r.mind?.temper ?? 0.4))) * own.foe;
    let [best, least]: [Racer | null, number] = [null, Infinity];
    for (const o of race.racers) {
      if (teamOf(o.id) === teamOf(r.id) || !this.there(o) || hill.safe(o)) continue;
      const q = o.vehicle.pos;
      const [dx, dz] = [q.x - v.pos.x, q.z - v.pos.z];
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      const side = Math.abs(dx * -v.fwd.z + dz * v.fwd.x);
      const at = this.far(o, spot);
      const foul = r.fury?.at === o.id;
      // On the way to the ring nobody turns round for somebody who has nothing to do with it.
      if (!foul && at > (role === 'hunt' ? GUARD * own.guard : HILL.radius + DOOR * own.door)) continue;
      if (ahead < 0 || Math.hypot(ahead, side) > (foul ? REACH.fury : reach) || side > (4 + ahead * (role === 'hunt' ? 1 : 0.6)) * own.cone || Math.abs(q.y - v.pos.y) > 4) continue;
      const far = ahead + side - (at < HILL.radius ? 40 : 0) - (foul ? 80 : 0);
      if (far < least && hill.nav.clear(v.pos.x, v.pos.z, q.x, q.z, 3)) [best, least] = [o, far];
    }
    return best;
  }

  protected bombs(r: Racer): boolean {
    return r.dropped > 14 * this.habits[r.id].bomb && r.vehicle.speed > 8 && this.chased(r);
  }
}
