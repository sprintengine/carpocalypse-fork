import { Pilot, type Goal } from './pilot';
import type { Practice } from './practice';
import type { Race, Racer } from './race';

/** Whoever is this near and in sight goes straight for the player, in metres. */
const SEEN = 46;
/** Whoever is much faster than the player flies past when they turn. So this is how much faster they may be, at once and for each metre between them, as in infected. */
const CLOSING = { chases: 8, attacks: 13, more: 0.3 };
/** Somebody flees from a player who is this near, and strolls otherwise. */
const AFRAID = 50;
const STROLL = 13;
/** The least time between two bombs, in seconds. */
const BOMB = 4;
const HAVENS = [[-170, -8], [170, -8], [-170, 44], [170, 44], [0, -8], [0, 44], [-60, 96], [60, 96]] as const;

/** Drives the foes in the test yard, each in the mood that the player asked for. */
export class Drill extends Pilot {
  private readonly to: (readonly [number, number] | null)[] = [];

  constructor(race: Race, private readonly yard: Practice, rand: () => number) {
    super(race, yard, rand, (_, mind) => mind);
  }

  private mood(r: Racer): Practice['moods'][number] {
    return this.yard.moods[r.id];
  }

  drive(r: Racer): void {
    if (this.mood(r) === 'parked') return void Object.assign(r.controls, { throttle: 0, brake: 0, steer: 0, handbrake: true, boost: false, bomb: false, move: false });
    super.drive(r);
    if (this.mood(r) !== 'attacks') r.controls.move = false;
    // In a race they leave people alone for a while after a hit. Here they are asked to attack, so they always do when they can.
    else if (this.race.moves.ready(r) && this.race.moves.prey(r).includes(this.yard.me)) r.controls.move = true;
  }

  protected think(r: Racer): void {
    super.think(r);
    const mind = this.minds[r.id];
    const mood = this.mood(r);
    const { me } = this.yard;
    const far = this.far(r, me.vehicle.pos);
    if (mood === 'flees') mind.most = Math.min(mind.most, far < AFRAID ? 60 : STROLL);
    else if (mind.prey && (mood === 'chases' || mood === 'attacks')) mind.most = Math.min(mind.most, Math.max(0, me.vehicle.speed) + CLOSING[mood] + CLOSING.more * far);
  }

  protected goal(r: Racer): Goal {
    const { nav, me } = this.yard;
    const { pos } = me.vehicle;
    if (this.mood(r) !== 'flees') {
      const [x, z] = nav.nearest(pos.x, pos.z);
      return { x, z, way: nav.to(x, z, false), most: 60 };
    }
    const old = this.to[r.id];
    if (!old || this.far(r, { x: old[0], z: old[1] }) < 24) {
      const own = r.vehicle.pos;
      // Far from the player, and not past them.
      const worth = ([x, z]: readonly [number, number]): number => {
        const [ax, az, bx, bz] = [x - own.x, z - own.z, pos.x - own.x, pos.z - own.z];
        const past = (ax * bx + az * bz) / ((Math.hypot(ax, az) || 1) * (Math.hypot(bx, bz) || 1));
        return Math.hypot(x - pos.x, z - pos.z) - past * 80 + this.rand() * 40;
      };
      this.to[r.id] = HAVENS.filter((h) => h !== old).map((h) => ({ h, w: worth(h) })).sort((a, b) => b.w - a.w)[0].h;
    }
    const [x, z] = this.to[r.id]!;
    return { x, z, way: nav.to(x, z, false), most: 60 };
  }

  protected hunt(r: Racer): Racer | null {
    const { me } = this.yard;
    return this.mood(r) !== 'flees' && this.there(me) && this.far(r, me.vehicle.pos) < SEEN ? me : null;
  }

  protected bombs(r: Racer): boolean {
    return this.mood(r) === 'attacks' && r.dropped > BOMB && this.chased(r);
  }
}
