import { LIES, racing } from './out';
import type { Race, Racer } from './race';
import { Rules } from './rules';
import { add, mul, v3 } from './vec';
import { PACE } from './vehicle';

/** When the first one goes, and how long it takes until the next one does, in seconds of the race. */
export const FUSE = { first: 30 * PACE, each: 12 * PACE };
/** Nobody can take over a bot when the first bomb goes off sooner than this, because it might be on that very vehicle. */
const HURRY = 6 * PACE;
/** Whoever is just ahead of the last one gets in their way when they are no more than so many metres apart, and so do this many of them. */
const BARS = { far: 45, many: 2 };
/** Whoever lasted this long gets all the points for their place, in seconds of the race. Before that it is less, or it would pay to go out at once and start again. */
const PAID = 120 * PACE;
/** How fast the bomb throws a vehicle up, and how fast it turns over, in m/s and radians a second. Heavy ones get less of it. */
const TOSS = { up: 11, roll: 3.5, heavy: 2700 };

/**
 * Last One Rolling: everybody goes round, and whenever the clock reaches zero, whoever is last blows up. The one who is left
 * at the end has won. When the bomb goes off next follows from when the last one did, which every computer knows from
 * `outAt`. So there is nothing more to send, and the clock is right for somebody who comes back or has just come as well.
 */
export class Last extends Rules {
  private readonly thrown = new Set<number>();

  /** How many are still in it. */
  get left(): number {
    return this.race.racers.filter(racing).length;
  }

  /** When the bomb goes off next, in seconds of the race. */
  private get due(): number {
    const latest = this.race.racers.reduce((t, r) => Math.max(t, r.outAt ?? -Infinity), -Infinity);
    return latest === -Infinity ? FUSE.first : latest + FUSE.each;
  }

  /** How many seconds of the race are left until then. It stands at zero while the server has not yet said who it was. */
  get fuse(): number {
    return Math.max(0, this.due - this.race.time);
  }

  step(): void {
    const { race } = this;
    if (race.judge && race.time >= this.due) {
      // The places are of the step before this one, so what counts is how far they are now. When two are level to the hair, the one with the bomb goes.
      const last = race.racers.filter(racing).reduce<Racer | null>((a, r) => (!a || r.progress < a.progress || (r.progress === a.progress && r.place > a.place) ? r : a), null);
      if (last && this.left > 1) race.putOut(last);
    }
    const [winner, other] = race.racers.filter(racing);
    if (race.judge && winner && !other) winner.finishedAt = race.time;
    for (const r of race.racers) this.toss(r);
  }

  /** The bomb throws them into the air. Every computer does that for itself, but not for somebody who went long ago. */
  private toss(r: Racer): void {
    if (r.outAt === null || this.thrown.has(r.id)) return;
    this.thrown.add(r.id);
    if (r.gone || r.burn || this.race.time - r.outAt > LIES / 4) return;
    const { body, spec, fwd } = r.vehicle;
    const k = 1 - 0.35 * Math.min(1, spec.mass / TOSS.heavy);
    const now = body.linvel();
    body.setLinvel(v3(now.x * 0.6, Math.max(0, now.y) + TOSS.up * k, now.z * 0.6), true);
    body.setAngvel(add(body.angvel(), mul(fwd, (r.id % 2 ? 1 : -1) * TOSS.roll * k)), true);
  }

  override get endless(): boolean {
    return true;
  }

  override get open(): boolean {
    return super.open && this.fuse > HURRY;
  }

  override worth(r: Racer): number {
    return r.outAt === null ? 1 : Math.min(1, r.outAt / PAID);
  }

  /** The bomb is on whoever is last. The server says who that is, so everybody sees it on the same roof. */
  override get marked(): Racer | null {
    const { race } = this;
    if (race.time < 0 || this.left < 2) return null;
    return race.racers.reduce<Racer | null>((a, r) => (racing(r) && (!a || r.place > a.place) ? r : a), null);
  }

  override bars(r: Racer): Racer | null {
    const { marked, race } = this;
    // At the start everybody is still in one heap.
    if (!marked || r === marked || !racing(r) || race.bite === 'easy' || race.time < FUSE.first - FUSE.each) return null;
    const ahead = r.progress - marked.progress;
    return marked.place - r.place <= BARS.many && ahead > 3 && ahead < BARS.far ? marked : null;
  }
}

/** The rules of this game, where people play it. */
export const lastOf = (race: Race): Last | null => (race.rules instanceof Last ? race.rules : null);
