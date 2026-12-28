import { clamp } from './noise';
import type { Racer } from './race';
import { add, dot, len, mul, norm, sub, v3, type V3 } from './vec';

/**
 * What it helps to push the tanker of the own team. The physics engine would not do for that: with friends the two vehicles are
 * driven by two computers, and each of them sees the other one a little beside where it is. So whoever is close behind the
 * tanker and drives on helps, and nothing else counts.
 */
export const PUSH = {
  /** How much faster the tanker gets at most, compared with its own top speed, and how much of that is left on top of its boost. */
  top: 0.12,
  lit: 0.05,
  /** How hard it pushes at most, in m/s². */
  force: 3.2,
  /** How much of the most one of them brings from behind, and from the side. Two behind it are all that it takes. */
  behind: 0.6,
  side: 0.2,
  /** They push with all they have up to `near` metres behind it, and not at all from `far` on. That is about as far off as another computer sees them. */
  near: 1.4,
  far: 3.6,
  /** Beside it they have to touch it. */
  beside: 0.7,
  /** While they push and do not steer, they come round to the way that the tanker goes this fast. Otherwise they would slide off its back all the time. */
  grip: 4,
  /** The help comes and goes this fast, or every message about where they are would be a jolt. */
  quick: 5,
};
/** Nobody comes back out of the tanker faster than this, in m/s, for each metre that they are inside it, and at most. */
const OUT = { each: 5, most: 4 };

const flat = (v: V3): V3 => norm(v3(v.x, 0, v.z));

/** Where somebody is beside the tanker: how far ahead of its middle, how far to its right, and how much air there is between the two along and across it. */
export interface Beside { fwd: V3; right: V3; ahead: number; across: number; along: number; aside: number; high: number }

export function besides(t: Racer, r: Racer): Beside {
  const [v, w] = [t.vehicle, r.vehicle];
  const fwd = flat(v.fwd);
  const right = v3(-fwd.z, 0, fwd.x);
  const way = sub(w.pos, v.pos);
  const [ahead, across] = [dot(way, fwd), dot(way, right)];
  const nose = flat(w.fwd);
  const [c, s] = [Math.abs(dot(nose, fwd)), Math.abs(dot(nose, right))];
  const { half } = w.spec;
  return {
    fwd, right, ahead, across, high: way.y,
    along: Math.abs(ahead) - v.spec.half.z - half.z * c - half.x * s,
    aside: Math.abs(across) - v.spec.half.x - half.x * c - half.z * s,
  };
}

/** How much somebody helps the tanker at the moment, from 0 to 1. */
export function helps(t: Racer, r: Racer): number {
  const [v, w] = [t.vehicle, r.vehicle];
  if (!w.crewed || r.wait || r.burn || !w.grounded || !v.crewed) return 0;
  // A phone has its gas down all the time, so what counts is that they keep up with it.
  if ((r.controls.throttle < 0.3 && !w.lit) || w.speed < v.speed - 5 || dot(w.fwd, v.fwd) < 0.75) return 0;
  const { ahead, along, aside, high } = besides(t, r);
  if (Math.abs(high) > 2.2) return 0;
  // From behind they have to be behind it, and not only beside its corner.
  if (ahead < 0 && along > -1 && aside < -0.1) return PUSH.behind * (1 - clamp((along - PUSH.near) / (PUSH.far - PUSH.near), 0, 1));
  return along < -0.5 && aside < PUSH.beside ? PUSH.side : 0;
}

/** Pushes the tanker, on the computer that drives it. It only ever gets faster along its nose, so nothing lifts it or turns it round. */
export function shove(t: Racer, much: number, top: number, dt: number): void {
  const v = t.vehicle;
  if (!much || v.grounded < 3 || v.speed < 1 || t.wait || !v.crewed) return;
  const more = Math.min(PUSH.force * much * dt, Math.max(0, top - v.speed));
  // Whoever brakes wants to brake.
  if (t.controls.brake < 0.1) v.body.setLinvel(add(v.body.linvel(), mul(v.fwd, more)), true);
}

/** Keeps whoever pushes the tanker behind it as long as they do not steer away, on the computer that drives them. */
export function hold(t: Racer, r: Racer, dt: number): void {
  const w = r.vehicle;
  const q = besides(t, r);
  if (q.ahead > 0 || q.along > 0.8 || q.aside > -0.1 || !helps(t, r)) return;
  const k = Math.min(1, PUSH.grip * dt) * clamp(1.5 - Math.abs(r.controls.steer) * 2.5, 0, 1);
  const { body } = w;
  const past = dot(sub(body.linvel(), t.vehicle.body.linvel()), q.right);
  body.setLinvel(add(body.linvel(), mul(q.right, -past * k)), true);
  const nose = flat(w.fwd);
  // How far they would have to turn to the left, in radians, and how much faster they turn than the tanker.
  const off = nose.z * q.fwd.x - nose.x * q.fwd.z;
  const ang = body.angvel();
  body.setAngvel(v3(ang.x, ang.y + (off * PUSH.grip - (ang.y - t.vehicle.body.angvel().y)) * k, ang.z), true);
}

/**
 * Keeps somebody out of the tanker of their own team, on the computer that drives them. They get as fast as the tanker where
 * they touch it, and the tanker feels nothing of it. So nobody is hurt, and nobody who stands in its way stops it. It answers how hard they came at it, in m/s.
 */
export function bump(t: Racer, r: Racer): number {
  if (!r.vehicle.crewed || r.wait || r.vehicle.ghost) return 0;
  const q = besides(t, r);
  if (q.along >= 0 || q.aside >= 0 || Math.abs(q.high) > 2.4) return 0;
  const { body } = r.vehicle;
  const long = q.along > q.aside;
  const out = long ? mul(q.fwd, Math.sign(q.ahead) || 1) : mul(q.right, Math.sign(q.across) || 1);
  const deep = -(long ? q.along : q.aside);
  const away = dot(sub(body.linvel(), t.vehicle.body.linvel()), out);
  const want = Math.min(OUT.most, deep * OUT.each);
  if (away < want) body.setLinvel(add(body.linvel(), mul(out, want - away)), true);
  return Math.max(0, -away);
}

/** Whoever is this close to the tanker of another team presses against it, in metres. Another computer sees them a little beside where they are. */
const TOUCH = 0.35;
/** Whoever bounces against its back is not there all the time, so they count as pressing from behind up to this far away. */
const BOUNCE = 1;
/** A tanker that comes at somebody of another team faster than this, in m/s, wrecks them. */
const CRUSH = 7;
/** What pressing against the tanker of another team does to its speed: it loses `drag` m/s² down to `least` of its top speed, and below that it can still gain `free` of what it would alone. */
const HELD = { drag: 1.2, least: 0.75, free: 0.35 };

/** Whether somebody touches a tanker. */
export function touches(t: Racer, r: Racer, room = TOUCH): boolean {
  const [v, w] = [t.vehicle, r.vehicle];
  if (!w.crewed || r.wait || w.ghost || v.ghost || !v.crewed || t.wait || len(sub(v.pos, w.pos)) > 9) return false;
  const { along, aside, high } = besides(t, r);
  return along < room && aside < TOUCH && Math.abs(high) < 2.2;
}

/**
 * Whoever leans on the tanker of another team from behind would push it, so this takes back what they add and a little more, on the computer that drives it.
 * `was` is how fast it went a step ago. From the front they only stand in its way, and that is what the physics engine is good at.
 */
export function resist(t: Racer, foes: readonly Racer[], was: number, top: number, dt: number): void {
  const v = t.vehicle;
  if (v.speed < 1 || !v.crewed || !foes.some((r) => touches(t, r, BOUNCE) && besides(t, r).ahead < v.spec.half.z * 0.5)) return;
  const most = Math.max(was - HELD.drag * dt, Math.min(was + v.spec.accel * HELD.free * dt, top * HELD.least));
  if (v.speed > most) v.body.setLinvel(add(v.body.linvel(), mul(v.fwd, most - v.speed)), true);
}

/** Whether a tanker of another team has just driven into somebody with its nose or its flank, so hard that nothing is left of them. Whoever drives into it themselves is not run over. */
export function crushes(t: Racer, r: Racer): boolean {
  const [v, w] = [t.vehicle, r.vehicle];
  if (w.impact < 1.5 || w.cleanLanding || !touches(t, r)) return false;
  const way = flat(sub(w.pos, v.pos));
  return dot(v.expected, way) - Math.max(0, dot(w.expected, way)) > CRUSH && dot(way, flat(v.fwd)) > 0;
}
