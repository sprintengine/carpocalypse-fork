import { clamp, lerp } from './noise';
import { PRO, slipOn } from './tyre';
import { dot } from './vec';
import { GRAVITY, slowly, type Vehicle } from './vehicle';

/** From how far off its way a car no longer follows an arc, and from where on it only counts that it gets straight again, in radians. */
const KNOCKED = { from: 0.15, to: 0.3 };
/** A tanker is slow to stop turning, so it looks so many seconds ahead at where its nose will point while it gets straight. The others only lose time and grip with that. */
const CALM = 0.2;

/**
 * How a bot turns the wheel of a car: along the arc that leads from the way that it goes now to a point that is `course` radians to the
 * right of its nose and `far` metres away. `slip` is how far to the right of its nose it goes. `used` is how much of the tyres that takes, from 0 to 1.
 */
export function steerTo(v: Vehicle, course: number, far: number, slip: number, hold: number): { steer: number; used: number } {
  const speed = Math.max(0, v.speed);
  const arc = (2 * Math.sin(clamp(course - slip, -1.5, 1.5))) / Math.max(6, far);
  const { front, grip } = v.spec;
  const most = grip * v.weight.grip * GRAVITY * hold * 0.9;
  const used = clamp((speed * speed * Math.abs(arc)) / most, 0, 1);
  const peak = slipOn(hold, v.mud).peak * v.weight.peak;
  const { real } = v;
  const spin = -dot(v.body.angvel(), v.up);
  const bite = Math.sign(arc) * peak * (2 / Math.PI) * Math.asin(used);
  const lock = lerp(PRO.lock[0], PRO.lock[1], clamp(speed / PRO.fast, 0, 1)) * (real ? real.lock / PRO.lock[0] : 1);
  const held = slip * (1 - (real?.counter ?? PRO.help)) + (front * spin) / Math.max(speed, 6) + bite;
  // Hardly moving, the tyres need no slip, and the car goes where its front wheels point.
  const steer = clamp(lerp(held, Math.atan((front - v.spec.rear) * arc), slowly(speed)) / lock, -1, 1);
  // Whoever has been knocked round turns the wheel as far as it goes, whatever the tyres make of that.
  const all = clamp((course + slip * 0.4 - (v.kind === 'tanker' ? spin * CALM : 0)) * 2.6, -1, 1);
  return { steer: lerp(steer, all, clamp((Math.abs(course) - KNOCKED.from) / (KNOCKED.to - KNOCKED.from), 0, 1)), used };
}

/** The same for a point `x` and `z` metres away, for whoever steers straight for somebody. */
export function steerAt(v: Vehicle, x: number, z: number, hold = 1): number {
  const vel = v.body.linvel();
  const slip = v.speed > 6 ? Math.atan2(vel.x * -v.fwd.z + vel.z * v.fwd.x, v.speed) : 0;
  return steerTo(v, Math.atan2(x * -v.fwd.z + z * v.fwd.x, x * v.fwd.x + z * v.fwd.z), Math.hypot(x, z), slip, hold).steer;
}

/** How much gas a tyre can take that already holds the car in a bend, and less still while the back slides out. */
export const gasFor = (used: number, slip: number): number => 1 - Math.max(clamp((used - 0.7) / 0.3, 0, 1), clamp((Math.abs(slip) - 0.15) / 0.2, 0, 1)) * 0.9;
