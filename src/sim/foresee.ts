import { add, len, mul, v3, type V3 } from './vec';
import { GRAVITY, type Vehicle } from './vehicle';

const STEP = 0.05;
/** A path at a steady speed that bends by the same angle in every second, seen from above. */
function bend({ x, z }: V3, way: number, pace: number, turn: number, seconds: number): V3[] {
  const out = [v3(x, 0, z)];
  for (let t = STEP / 2; t < seconds; t += STEP) {
    const { x: a, z: b } = out[out.length - 1];
    out.push(v3(a + Math.sin(way + turn * t) * pace * STEP, 0, b + Math.cos(way + turn * t) * pace * STEP));
  }
  return out;
}

/** Where the front wheels point: the way that the vehicle would take if the tyres never slid. It is there even when it stands still. */
export function pointed(v: Vehicle, seconds: number): V3[] {
  const long = v.spec.front - v.spec.rear;
  const pace = Math.max(6, Math.abs(v.speed));
  // The front wheel of a bike that somebody rides follows a slide by itself, and a circle from it would curl up on the outside.
  if (v.ride && Math.abs(v.askew) > 0.15) return bend(v.pos, Math.atan2(v.fwd.x, v.fwd.z) + v.steerAngle, pace, 0, seconds);
  return bend(v.pos, Math.atan2(v.fwd.x, v.fwd.z), pace, (pace * Math.tan(v.steerAngle)) / long, seconds);
}

/** Where it really goes if nothing changes. On the ground it goes on bending as it does now, and in the air it falls. `lands` is where it comes down. */
export function headed(v: Vehicle, seconds: number, floorAt: (x: number, y: number, z: number) => number): { path: V3[]; lands: V3 | null } {
  const vel = v.body.linvel();
  const pos = v.pos;
  if (v.grounded) {
    const pace = Math.hypot(vel.x, vel.z);
    return { path: pace < 2 ? [] : bend(pos, Math.atan2(vel.x, vel.z), pace, v.body.angvel().y, seconds), lands: null };
  }
  const path = [v3(pos.x, pos.y, pos.z)];
  // The wheels touch the ground before the middle does.
  const under = v.spec.wheelR - v.spec.wheelY;
  for (let t = STEP; t < 6; t += STEP) {
    const at = add(add(pos, mul(vel, t)), v3(0, (-GRAVITY * v.weight.fall * t * t) / 2, 0));
    path.push(at);
    const floor = floorAt(at.x, at.y, at.z);
    if (at.y - under < floor) return { path, lands: v3(at.x, floor, at.z) };
  }
  return { path, lands: null };
}

/** How far the vehicle goes sideways, in degrees: the angle between its nose and its way. */
export function slide(v: Vehicle): number {
  const vel = v.body.linvel();
  if (len(vel) < 3) return 0;
  const a = Math.atan2(vel.x * v.fwd.z - vel.z * v.fwd.x, vel.x * v.fwd.x + vel.z * v.fwd.z);
  return Math.abs(a) * (180 / Math.PI);
}
