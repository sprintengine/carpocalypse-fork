import type { Race, Racer } from './race';
import { racing } from './out';
import { Rules } from './rules';

/** How many spare wheels everybody starts with. Each one is a life. */
export const SPARES = 1;
/** For so many seconds after somebody can drive again, an accident costs nothing. Nothing breaks on a car for as long either. */
const GRACE = 3;
/** Whoever takes over a vehicle that lies in a wreck or in the lava sees that begin again within this time. It is over long before the start of a race is. */
const TAKEN = 0.5;
/** The count of accidents goes from 0 to this and round again, so that it fits into every message. */
const ROUND = 7;
/** A page tells of no more new accidents than this at once. Anything more means that its count is behind that of the server. */
const MOST = 3;

/**
 * Hardcore: a race in which a wreck, a rider who is thrown off, and lava each cost a life. Whoever has none to spare is out
 * for good. The first one over the line wins, or whoever got furthest when nobody gets there.
 *
 * Whoever drives a vehicle knows best what happened to it, so their computer counts its accidents in `falls`, and every
 * message has that count. Whoever judges the race takes the lives for it, and tells everybody how many are left.
 */
export class Hardcore extends Rules {
  /** How many spare wheels each of them has left. */
  private readonly left: number[];
  /** The accidents of each of them that have cost a life already. */
  private readonly counted: number[];
  /** Who is in the middle of an accident. However much more happens to them until they are back on the road, it is the same one. */
  private readonly down: boolean[];
  private readonly grace: number[];
  /** The server has said at least once how many are left. */
  private told = false;

  constructor(race: Race) {
    super(race);
    this.left = race.racers.map(() => SPARES);
    this.counted = race.racers.map(() => 0);
    this.down = race.racers.map(() => false);
    this.grace = race.racers.map(() => 0);
  }

  /** How many spare wheels somebody has left. */
  spares(r: Racer): number {
    return this.left[r.id];
  }

  /** Their next accident is the last one. */
  last(r: Racer): boolean {
    return racing(r) && !this.left[r.id];
  }

  step(dt: number): void {
    for (const r of this.race.racers) {
      if (!racing(r)) continue;
      this.watch(r, dt);
      const more = (r.falls - this.counted[r.id]) & ROUND;
      this.counted[r.id] = r.falls;
      if (this.race.judge && more && more <= MOST) this.take(r, more);
    }
  }

  /** Counts an accident of somebody who is driven here. Everybody is watched, because any computer may have to drive any of them next. */
  private watch(r: Racer, dt: number): void {
    const { id } = r;
    const hurt = !!r.ragdoll || r.burn > 0;
    if (hurt && !this.down[id] && !r.remote && !this.grace[id] && !r.vehicle.ghost) r.falls = (r.falls + 1) & ROUND;
    this.down[id] = hurt;
    this.grace[id] = hurt || r.wait ? GRACE : Math.max(0, this.grace[id] - dt);
  }

  /** Whoever drove until now has counted the accident that they may be in. */
  override taken(r: Racer): void {
    this.grace[r.id] = Math.max(this.grace[r.id], TAKEN);
  }

  private take(r: Racer, lives: number): void {
    const left = this.left[r.id] - lives;
    if (left < 0) this.race.putOut(r);
    this.lose(r, Math.max(0, left));
  }

  private lose(r: Racer, left: number): void {
    if (left < this.left[r.id]) this.race.events.push({ type: 'spare', id: r.id, left, at: r.vehicle.pos });
    this.left[r.id] = left;
  }

  /** Whoever got further is better, however long it took them. */
  override order(a: Racer, b: Racer): number {
    return b.progress - a.progress || b.outAt! - a.outAt!;
  }

  /** The part of the way that they got. Without this it would pay to crash at once and start again. */
  override worth(r: Racer): number {
    return r.outAt === null ? 1 : Math.min(1, Math.max(0, r.progress / this.race.goal));
  }

  override wary(r: Racer): boolean {
    return this.last(r);
  }

  override get said(): number[] {
    return this.left;
  }

  override heed(said: number[]): void {
    said.forEach((left, id) => {
      const r = this.race.racers[id];
      // A page that has just come did not see how they lost it.
      if (this.told) this.lose(r, left);
      else this.left[id] = left;
    });
    this.told = true;
  }
}

/** The rules of this game, where people play it. */
export const hardcoreOf = (race: Race): Hardcore | null => (race.rules instanceof Hardcore ? race.rules : null);
