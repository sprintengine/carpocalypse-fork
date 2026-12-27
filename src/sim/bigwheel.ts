import { clamp, lerp } from './noise';
import { beside, HUB, onLap, POND } from './maps/carnivalroute';

/**
 * The big wheel of Night Carnival, which comes off in the last lap. It creaks for `creak` seconds, rolls from its stand onto
 * the main road at `joins`, goes along the road at `pace` while it sways to both sides, leaves it at `leaves` and ends in the
 * pond. `r` is its size and `wide` how thick it is.
 */
export const WHEEL = { r: 19, wide: 2.2, creak: 2.2, rush: 20, joins: 1965, leaves: 2322, pace: 11, sway: 3.6, swing: 0.85, sinks: 2 };
/** Where it stands on the ground, the way that it rolls as an angle from X to Z, how far it has rolled in metres, and how much of it has sunk, from 0 to 1. */
export interface Rolling { x: number; z: number; way: number; far: number; sunk: number }

function spot(t: number): Omit<Rolling, 'way'> {
  const join = onLap(WHEEL.joins);
  const [run, along] = [Math.hypot(join.x - HUB[0], join.z - HUB[1]), (WHEEL.leaves - WHEEL.joins) / WHEEL.pace];
  const first = run / WHEEL.rush;
  const on = Math.max(0, t - WHEEL.creak);
  if (on < first) {
    // It swings from the middle of the fair into the way of the road, and starts slowly.
    const s = on / first;
    const k = s * lerp(0.35, 1, s);
    const u = 1 - k;
    const [mx, mz] = [join.x - join.tx * 55, join.z - join.tz * 55];
    return { x: u * u * HUB[0] + 2 * u * k * mx + k * k * join.x, z: u * u * HUB[1] + 2 * u * k * mz + k * k * join.z, far: k * run, sunk: 0 };
  }
  const drive = on - first;
  const sway = (q: number): number => Math.sin(q * WHEEL.swing) * WHEEL.sway;
  if (drive < along) {
    const [x, z] = beside(WHEEL.joins + drive * WHEEL.pace, sway(drive));
    return { x, z, far: run + drive * WHEEL.pace, sunk: 0 };
  }
  const [x, z] = beside(WHEEL.leaves, sway(along));
  const last = Math.hypot(POND.x - x, POND.z - z) / WHEEL.pace;
  const s = clamp((drive - along) / last, 0, 1);
  return { x: lerp(x, POND.x, s), z: lerp(z, POND.z, s), far: run + (along + s * last) * WHEEL.pace, sunk: clamp((drive - along - last) / WHEEL.sinks, 0, 1) };
}

/** Where the wheel is `t` seconds after it came off. It is null before that, and once it has sunk. */
export function rollAt(t: number): Rolling | null {
  if (t < 0) return null;
  const now = spot(t);
  if (now.sunk >= 1) return null;
  const [a, b] = [spot(Math.max(0, t - 0.05)), spot(t + 0.05)];
  // While it still stands, it looks the way that it is about to roll.
  const [p, q] = Math.hypot(b.x - a.x, b.z - a.z) > 1e-4 ? [a, b] : t < WHEEL.creak + 1 ? [spot(WHEEL.creak), spot(WHEEL.creak + 0.1)] : [spot(t - WHEEL.sinks - 0.2), now];
  return { ...now, way: Math.atan2(q.z - p.z, q.x - p.x) };
}
