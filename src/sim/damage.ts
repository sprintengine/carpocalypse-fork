import type { Race, Racer } from './race';
import { PACE, type Vehicle, type VehicleKind } from './vehicle';
import { add, dot, len, mul, rotate, sub, v3, type V3 } from './vec';

/** How long a wreck lies on the road before it is whole again, in seconds of the race. Bikes throw their riders more often, so it takes them less. */
export const wrecked = (kind: VehicleKind): number => (kind === 'bike' ? 1.7 : 2.7) * PACE;
/** All four wheels are off. */
export const ALL = 0b1111;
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
/** The truck stands more, and its wheels most of all. */
export const TRUCK = { wheel: 14, body: 24, wreck: 31, landing: 28 };
/** A wheel can be hit this far inwards from its middle, and this far beyond the tyre, in metres. */
const ZONE = { inwards: 0.5, beyond: 0.25 };

/** How much of a ram each end of a vehicle feels. There is armour on the front, so whoever hits with the nose gets off lightly. `arc` is how wide the front is, as a cosine. */
const ARMOUR = { nose: 0.4, rest: 1.3, arc: 0.75 };
/** What a vehicle feels of a ram that comes from `way`, which has a length of 1. */
export const armour = (v: Vehicle, way: V3): number => (dot(v.fwd, way) > ARMOUR.arc ? ARMOUR.nose : ARMOUR.rest);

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
 * everybody sees the same. The bike has a rule of its own, which is in `race.ts`.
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
    // In capture the flag, the health of a vehicle says when a wheel comes off.
    if (r.remote || v.kind === 'bike' || !v.crewed || this.race.flags) return this.note(r, s);
    if (v.lost && s.since > WHEEL_BACK) v.lost = 0;
    if (!r.burn && r.finishedAt === null && !s.safe) this.crash(r, s);
    this.note(r, s);
  }

  /** Tells everybody on this computer about the wheels that have just come off. */
  private note(r: Racer, s: State): void {
    if (s.lost === r.vehicle.lost) return;
    r.vehicle.wheels.forEach((_, wheel) => {
      if (r.vehicle.lost & ~s.lost & (1 << wheel)) this.race.events.push({ type: 'wheel', id: r.id, wheel });
    });
    s.lost = r.vehicle.lost;
    s.since = 0;
  }

  /** The other vehicle in a collision of this step, or null when they hit something else. */
  rammed(r: Racer): Racer | null {
    const v = r.vehicle;
    if (v.impact < 1.5) return null;
    let [best, least]: [Racer | null, number] = [null, Infinity];
    for (const o of this.race.racers) {
      const w = o.vehicle;
      if (o === r) continue;
      const way = sub(w.pos, v.pos);
      const far = len(way);
      if (far > v.spec.half.z + w.spec.half.z + 0.8 || far >= least || dot(sub(v.expected, w.expected), way) < far) continue;
      [best, least] = [o, far];
    }
    return best;
  }

  /** How hard the collision of this step was for them, as a change of speed. A ram counts for less on the nose and for more elsewhere. */
  felt(r: Racer): number {
    const v = r.vehicle;
    const by = v.cleanLanding ? null : this.rammed(r);
    if (!by) return v.impact;
    const way = sub(by.vehicle.pos, v.pos);
    return v.impact * armour(v, mul(way, 1 / (len(way) || 1)));
  }

  private crash(r: Racer, s: State): void {
    const v = r.vehicle;
    const impact = this.felt(r);
    const hard = v.kind === 'truck' ? TRUCK : HARD;
    if (s.roof > ROOF || (!v.cleanLanding && impact > hard.wreck)) return this.race.throwRider(r);
    if (impact < hard.wheel || (v.lost && s.since < AGAIN)) return;
    if (v.cleanLanding && v.impact < hard.landing) return;
    const at = this.hitAt(r);
    const near = this.nearest(r, at);
    const { local } = near.w;
    const on = Math.abs(at.x) > v.spec.wheelX - ZONE.inwards && Math.abs(at.z - local.z) < v.spec.wheelR + ZONE.beyond;
    if (!on && impact < hard.body) return;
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

  /** A bomb went off below them. It takes the nearest wheel, or throws the rider off a bike. */
  bombed(r: Racer, at: V3): void {
    const v = r.vehicle;
    if (this.race.flags || !v.crewed || r.finishedAt !== null || this.states[r.id]?.safe) return;
    if (v.kind === 'bike') return this.race.throwRider(r);
    const { x, y, z, w } = v.rot;
    this.tear(r, this.nearest(r, rotate({ x: -x, y: -y, z: -z, w }, sub(at, v.pos))).i);
  }

  /** The middle of the last collision, as the vehicle sees it. A flat wall across the nose has its middle between the wheels. */
  private hitAt(r: Racer): V3 {
    const v = r.vehicle;
    const { world } = this.race;
    let sum = v3();
    let all = 0;
    for (let i = 0; i < v.body.numColliders(); i++) {
      const own = v.body.collider(i);
      world.contactPairsWith(own, (other) => world.contactPair(own, other, (m, flipped) => {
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
    return all ? mul(sum, 1 / all) : sum;
  }
}
