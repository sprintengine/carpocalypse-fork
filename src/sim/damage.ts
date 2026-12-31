import { JACK, RAM_PLATE, SOLID, weakOf } from './addons';
import type { Race, Racer } from './race';
import { isBig, PACE, type VehicleKind } from './vehicle';
import { add, dot, len, mul, rotate, sub, v3, type V3 } from './vec';

/** How long a wreck lies on the road before it is whole again, in seconds of the race. Bikes throw their riders more often, so it takes them less. */
export const wrecked = (kind: VehicleKind): number => (kind === 'bike' ? 1.7 : 2.7) * PACE;
/** All four wheels are off. */
export const ALL = 0b1111;
/** The back wheel of a bike is off. The physics gives a bike two wheels side by side, where the picture has one. */
export const BACK = 0b1100;
/** For so many seconds after a wreck or a wait, nothing breaks. */
const SAFE = 3;
/** One crash is often several hits in a row, and they take only one wheel. */
const AGAIN = 1;
/** How long somebody drives on three wheels before the fourth is back, in seconds of the race. */
export const WHEEL_BACK = 10 * PACE;
/** How long somebody has to be on their roof, in seconds. */
const ROOF = 0.8;
/**
 * How hard a hit has to be, as a sudden change of speed in metres per second: one that lands on a wheel and takes it off,
 * one elsewhere that shakes off the nearest wheel, and one that wrecks the vehicle. `landing` is for coming down on all
 * four wheels, which nearly never breaks anything.
 */
export const HARD = { wheel: 8, body: 17, wreck: 25, landing: 22 };
/** The truck and the tanker stand more, and their wheels most of all. */
export const TRUCK = { wheel: 14, body: 24, wreck: 31, landing: 28 };
/** A wheel can be hit this far inwards from its middle, and this far beyond the tyre, in metres. */
const ZONE = { inwards: 0.5, beyond: 0.25 };

/** How much of a ram each end of a vehicle feels. There is armour on the front, so whoever hits with the nose gets off lightly. */
export const ARMOUR = { nose: 0.4, rest: 1.3 };

/**
 * With full damage a crash also wears down what drives the vehicle. A hit from `from` m/s on does so: on the nose it takes `engine` of the pull
 * for every further m/s, and near a front wheel it bends the axle by `axle`, but never more than `most`. All of it mends itself: that begins `calm` seconds
 * after the last hit, and the worst takes `mends` seconds. The numbers go from 0 to 1.
 */
export const WEAR = { from: 5, engine: 0.05, axle: 0.06, most: 0.85, blast: 0.5, calm: 4, mends: 6 };

interface State {
  /** How long nothing can break yet. */
  safe: number;
  /** How long they have been on their roof. */
  roof: number;
  /** The wheels that were off in the last step, and for how long that has been so. */
  lost: number;
  since: number;
}

/**
 * Decides what a crash breaks. Only the computer that drives a vehicle decides that, and the others copy it, so that
 * everybody sees the same. A crash throws the rider off a bike, by a rule of its own in `race.ts`.
 */
export class Damage {
  private readonly states: State[] = [];

  constructor(private readonly race: Race) {}

  /** Runs for everybody after every physics step. */
  step(r: Racer): void {
    const v = r.vehicle;
    const { time, world } = this.race;
    const s = (this.states[r.id] ??= { safe: 1, roof: 0, lost: 0, since: 0 });
    // Every computer keeps these times, because any of them may have to drive this vehicle next.
    s.safe = r.ragdoll || r.wait ? SAFE : time > 0 ? Math.max(0, s.safe - world.timestep) : s.safe;
    s.roof = v.crewed && v.up.y < 0.25 ? s.roof + world.timestep : 0;
    s.since += world.timestep;
    if (this.race.harm && !this.race.rules?.lasting) this.wear(r, world.timestep);
    if (r.remote || !v.crewed) return this.note(r, s);
    // Something else may have taken a wheel off since the last step, and then `since` does not count for that one yet.
    if (v.lost && !this.race.rules?.lasting && v.lost === s.lost && s.since > WHEEL_BACK * (v.fit.body === 'jack' ? JACK.back : 1)) v.lost = 0;
    // Between two teams, the health of a vehicle says when a wheel comes off.
    if (v.kind === 'bike' || this.race.teams) return this.note(r, s);
    // Nobody would dare to touch anybody in infected if that broke their own vehicle. Only a bomb does.
    if (!r.burn && !this.race.there(r) && !s.safe && !this.race.infected && !this.race.rules?.tough(r)) this.crash(r, s);
    this.note(r, s);
  }

  /** The engine and the front axle suffer, and mend while nothing happens. Whoever is safe from crashes is safe from this as well. */
  private wear(r: Racer, dt: number): void {
    const v = r.vehicle;
    const { harm } = v;
    harm.calm += dt;
    if (harm.calm > WEAR.calm) {
      const less = (n: number): number => Math.sign(n) * Math.max(0, Math.abs(n) - dt / WEAR.mends);
      [harm.engine, harm.bent] = [less(harm.engine), less(harm.bent)];
    }
    const force = v.impact;
    if (force < WEAR.from || v.cleanLanding || r.remote || !v.crewed || this.states[r.id].safe || this.race.rules?.tough(r)) return;
    const at = this.hitAt(r);
    if (!at) return;
    const hard = (this.felt(r) - WEAR.from) / (isBig(v.kind) ? 1.5 : 1);
    if (hard <= 0) return;
    if (at.z > v.spec.half.z * 0.55) this.hurt(r, hard * WEAR.engine, 0);
    if (at.z > 0 && Math.abs(at.x) > v.spec.wheelX * 0.45) this.hurt(r, 0, Math.sign(at.x) * hard * WEAR.axle);
  }
  private hurt(r: Racer, engine: number, bent: number): void {
    const { harm } = r.vehicle;
    const { most } = WEAR;
    harm.engine = Math.min(most, harm.engine + engine);
    harm.bent = Math.max(-most, Math.min(most, harm.bent + bent));
    harm.calm = 0;
  }

  /** Tells everybody on this computer about the wheels that have just come off. */
  private note(r: Racer, s: State): void {
    if (s.lost === r.vehicle.lost) return;
    r.vehicle.wheels.forEach((_, wheel) => {
      // Two wheels of a bike are one.
      if (r.vehicle.kind === 'bike' && wheel % 2) return;
      if (r.vehicle.lost & ~s.lost & (1 << wheel)) this.race.events.push({ type: 'wheel', id: r.id, wheel });
    });
    s.lost = r.vehicle.lost;
    s.since = 0;
  }

  /**
   * What a vehicle feels of a ram by another one, compared with what it would without any armour. It is null while the two do
   * not touch. What counts is the place of the hit, because a long flank can be hit far from its middle.
   */
  armour(r: Racer, by: Racer): number | null {
    const [v, w] = [r.vehicle, by.vehicle];
    if (len(sub(w.pos, v.pos)) > len(v.spec.half) + len(w.spec.half) + 2) return null;
    const at = this.hitAt(r, by);
    if (!at) return null;
    // A corner belongs to the front when they were driving that way, and to the side when somebody came from there.
    const [ahead, aside] = [at.z / v.spec.half.z, Math.abs(at.x) / v.spec.half.x];
    const closing = sub(v.expected, w.expected);
    const nose = ahead > 0.8 && (ahead > aside + 0.1 || dot(closing, v.fwd) > 0.6 * len(closing));
    return nose ? ARMOUR.nose * (v.fit.body === 'ram' ? RAM_PLATE.nose : 1) : ARMOUR.rest * weakOf(v.fit);
  }

  /** Who has just hit them, and how much of it they feel. When several touch them, it is the one who came at them the fastest. */
  rammer(r: Racer): { by: Racer; part: number } | null {
    let [best, most]: [{ by: Racer; part: number } | null, number] = [null, -Infinity];
    for (const by of this.race.racers) {
      const part = by === r ? null : this.armour(r, by);
      if (part === null) continue;
      const [v, w] = [r.vehicle, by.vehicle];
      const way = sub(v.pos, w.pos);
      const pace = dot(sub(w.expected, v.expected), way) / (len(way) || 1);
      if (pace > most) [best, most] = [{ by, part }, pace];
    }
    return best;
  }

  /** Who has just driven into them, and not the other way round. */
  culprit(r: Racer): Racer | null {
    const by = this.rammer(r)?.by;
    if (!by) return null;
    const way = sub(r.vehicle.pos, by.vehicle.pos);
    const far = len(way) || 1;
    const [theirs, mine] = [dot(by.vehicle.expected, way) / far, -dot(r.vehicle.expected, way) / far];
    return theirs + mine > 1 && theirs > mine ? by : null;
  }

  /** How hard the collision of this step was for them, as a change of speed. A ram counts for less on the nose and for more elsewhere. */
  felt(r: Racer): number {
    const v = r.vehicle;
    if (v.impact < 1.5 || v.cleanLanding) return v.impact;
    const hit = this.rammer(r);
    // Bumping into a teammate breaks nothing.
    return hit && this.race.mates(hit.by, r) ? 0 : v.impact * (hit?.part ?? 1);
  }

  private crash(r: Racer, s: State): void {
    const v = r.vehicle;
    const impact = this.felt(r);
    const hard = isBig(v.kind) ? TRUCK : HARD;
    if (s.roof > ROOF || (!v.cleanLanding && impact > hard.wreck)) return this.race.throwRider(r);
    const tough = v.tyres === 'solid' ? SOLID.tough : 1;
    if (impact < hard.wheel * tough || (v.lost && s.since < AGAIN)) return;
    if (v.cleanLanding && v.impact < hard.landing) return;
    const at = this.hitAt(r) ?? v3();
    const near = this.nearest(r, at);
    const { local } = near.w;
    const on = Math.abs(at.x) > v.spec.wheelX - ZONE.inwards && Math.abs(at.z - local.z) < v.spec.wheelR + ZONE.beyond;
    if (!on && impact < hard.body * tough) return;
    this.tear(r, near.i);
  }

  private nearest(r: Racer, at: V3) {
    return r.vehicle.wheels.map((w, i) => ({ w, i, far: Math.hypot(w.local.x - at.x, w.local.z - at.z) })).sort((a, b) => a.far - b.far)[0];
  }

  /** The second wheel is one too many. A hit on the corner that has none left does no more harm there. */
  private tear(r: Racer, i: number): void {
    const v = r.vehicle;
    if (v.lost && !(v.lost & (1 << i))) this.race.throwRider(r);
    else v.lost |= 1 << i;
  }

  /** A bomb went off below them, or a missile hit them. It takes the nearest wheel. On a bike that is always the back one, and the next hit throws the rider off. */
  bombed(r: Racer, at: V3): void {
    const v = r.vehicle;
    if (this.race.teams || this.race.rules?.tough(r) || !v.crewed || r.finishedAt !== null || this.states[r.id]?.safe) return;
    const { x, y, z, w } = v.rot;
    if (this.race.harm) this.hurt(r, WEAR.blast, 0);
    if (v.kind !== 'bike') this.tear(r, this.nearest(r, rotate({ x: -x, y: -y, z: -z, w }, sub(at, v.pos))).i);
    else if (v.lost) this.race.throwRider(r);
    else v.lost = BACK;
    // Bombs go off after the crashes of this step. Without this, the next step would take the wheel for one that has been off for long.
    this.note(r, this.states[r.id]);
  }

  /** The middle of the last collision, as the vehicle sees it, or of the one with another vehicle. It is null when they touch nothing. A flat wall across the nose has its middle between the wheels. */
  hitAt(r: Racer, by?: Racer): V3 | null {
    const v = r.vehicle;
    const { world } = this.race;
    let sum = v3();
    let all = 0;
    for (let i = 0; i < v.body.numColliders(); i++) {
      const own = v.body.collider(i);
      world.contactPairsWith(own, (other) => (!by || other.parent()?.handle === by.vehicle.body.handle) && world.contactPair(own, other, (m, flipped) => {
        for (let k = 0; k < m.numContacts(); k++) {
          const p = flipped ? m.localContactPoint2(k) : m.localContactPoint1(k);
          if (!p || m.contactDist(k) > 0.05) continue;
          // After about half of the crashes the push is no longer known, and then all the points count the same.
          const push = m.contactImpulse(k) || 1e-6;
          sum = add(sum, mul(add(p, own.translationWrtParent() ?? v3()), push));
          all += push;
        }
      }));
    }
    return all ? mul(sum, 1 / all) : null;
  }
}
