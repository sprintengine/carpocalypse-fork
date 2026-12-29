import { racing } from './out';
import type { Race, Racer } from './race';

/**
 * A bot that is further than `off` metres beside its road, or `below` metres under it, for this many seconds is put back on it.
 * On a map where the roads below catch those who fall, it takes them `caught` seconds to get there.
 */
const STRAY = { off: 5, below: 2.5, most: 4, caught: 8 };
/** A person below a road who pushes against something for this many seconds is put back as well. They are below it from a metre on, because its foot is low. The road above them would hide from the race that they are off it. */
const WEDGED = 2.4;
const FOOT = 1;

/** Puts back whoever does not find the way to their road again, on a map where things stand beside the roads or people can get below them. */
export class Strays {
  /** For how long each bot has been away from the roads, and each person wedged. */
  private readonly lost: number[];

  /**
   * `stuck` says where else a person cannot get any further, besides below a road. On a map with walls beside its roads, a bot that
   * creeps along next to its road, slower than `creep` m/s, is on the wrong side of one.
   */
  constructor(private readonly race: Race, private readonly stuck: (r: Racer) => boolean = () => false, private readonly creep = 0) {
    this.lost = race.racers.map(() => 0);
  }

  /** Bots go straight for the road, also when something stands before it. People find the way round, unless they are wedged. */
  step(r: Racer, dt: number): void {
    const { race: { track }, lost } = this;
    if (r.remote || r.ragdoll || !racing(r)) {
      lost[r.id] = 0;
      return;
    }
    const { pos, body, grounded } = r.vehicle;
    const deep = track.sampleAt(r.route, r.s).y - pos.y;
    const under = deep > STRAY.below;
    const pace = Math.hypot(body.linvel().x, body.linvel().z);
    const wedged = (): boolean => grounded > 0 && (r.controls.throttle > 0.3 || r.controls.brake > 0.3) && pace < 1 && (deep > FOOT || this.stuck(r));
    lost[r.id] = (r.bot ? under || r.offTrack > (pace < this.creep ? 0.5 : STRAY.off) : wedged()) ? lost[r.id] + dt : 0;
    const most = track.net?.catches === undefined ? STRAY.most : STRAY.caught;
    if (lost[r.id] > (r.bot ? most : WEDGED)) this.race.reset(r);
  }
}
