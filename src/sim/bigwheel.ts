import { clamp, lerp } from './noise';
import { beside, HUB, onLap, POND } from './maps/carnivalroute';

/**
 * The big wheel of Night Carnival, which comes off in the last lap. It creaks for `creak` seconds, rolls from its stand onto
 * the main road at `joins`, where it slows down from `rush` to `pace`, goes along the road while it sways `sway` metres to
 * both sides, leaves it at `leaves` and ends in the pond. `r` is its size and `wide` how thick it is.
 */
export const WHEEL = { r: 19, wide: 2.2, creak: 2.2, rush: 26, joins: 1846, leaves: 1978, pace: 10, sway: 3.8, sinks: 2 };
/** It is furthest to the right for the first time after so many metres, because the last bumper stands in the middle of the road there. From then on it needs so many from the middle to one side. */
const SWING = { first: 40, then: 40 };
/** How fast it gets going, slows down for the road, and comes to rest in the pond, in m/s². */
const GAIN = { start: 10, road: 8, pond: 4 };
/** Every corner of its way is rounded off over so many metres to both sides. */
const ROUND = 9;
/** Where it stands on the ground, the way that it rolls as an angle from X to Z, how far it has rolled in metres, and how much of it has sunk, from 0 to 1. */
export interface Rolling { x: number; z: number; way: number; far: number; sunk: number }

type XZ = [x: number, z: number];
/** The line that it rolls along, with a point for each metre, how far along that it has come after each `TICK` seconds, and when it reaches the road. */
interface Course { line: XZ[]; far: number[]; joins: number }
const TICK = 1 / 30;

/** A bow from a to c that leaves a towards b, and comes to c from there. */
const bow = (a: XZ, b: XZ, c: XZ): XZ[] => Array.from({ length: 80 }, (_, i): XZ => {
  const [t, u] = [i / 80, 1 - i / 80];
  return [u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]];
});
/** The same line, with a point for each metre. */
function metres(line: XZ[]): XZ[] {
  const out: XZ[] = [line[0]];
  let left = 1;
  for (let i = 1; i < line.length; i++) {
    let [a, b] = [line[i - 1], line[i]];
    let l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (l >= left) {
      a = [lerp(a[0], b[0], left / l), lerp(a[1], b[1], left / l)];
      l -= left;
      left = 1;
      out.push(a);
    }
    left -= l;
  }
  return out;
}

function plan(): Course {
  const join = onLap(WHEEL.joins);
  const leave = onLap(WHEEL.leaves);
  const road: XZ[] = [];
  for (let d = 0; d <= WHEEL.leaves - WHEEL.joins; d++) {
    const turns = d < SWING.first ? d / SWING.first : 1 + (d - SWING.first) / SWING.then;
    road.push(beside(WHEEL.joins + d, Math.sin(turns * (Math.PI / 2)) * WHEEL.sway));
  }
  const end = road[road.length - 1];
  // It swings from the middle of the fair into the way of the road, and out of it to the pond.
  const raw = metres([
    ...bow([...HUB], [join.x - join.tx * 55, join.z - join.tz * 55], [join.x, join.z]), ...road,
    ...bow(end, [end[0] + leave.tx * 26, end[1] + leave.tz * 26], [POND.x, POND.z]), [POND.x, POND.z],
  ]);
  const line = raw.map((_, i): XZ => {
    const k = Math.min(ROUND, i, raw.length - 1 - i);
    const part = raw.slice(i - k, i + k + 1);
    return [part.reduce((n, p) => n + p[0], 0) / part.length, part.reduce((n, p) => n + p[1], 0) / part.length];
  });
  const long = line.length - 1;
  const on = line.reduce((best, p, i) => (Math.hypot(p[0] - join.x, p[1] - join.z) < Math.hypot(line[best][0] - join.x, line[best][1] - join.z) ? i : best), 0);
  const far = [0];
  let [d, joins] = [0, 0];
  while (d < long - 0.05) {
    const v = Math.min(
      Math.sqrt(2 * GAIN.start * d) + 0.2, Math.sqrt(2 * GAIN.pond * (long - d)) + 0.2,
      d < on ? Math.min(WHEEL.rush, Math.sqrt(WHEEL.pace ** 2 + 2 * GAIN.road * (on - d))) : WHEEL.pace,
    );
    d = Math.min(long, d + v * TICK);
    far.push(d);
    if (!joins && d >= on) joins = WHEEL.creak + far.length * TICK;
  }
  return { line, far, joins };
}
let made: Course | null = null;
const course = (): Course => (made ??= plan());

const pointAt = ({ line }: Course, d: number): XZ => {
  const at = clamp(d, 0, line.length - 1);
  const [a, b] = [line[Math.floor(at)], line[Math.ceil(at)]];
  return [lerp(a[0], b[0], at % 1), lerp(a[1], b[1], at % 1)];
};

/** Where the wheel is `t` seconds after it came off. It is null before that, and once it has sunk. */
export function rollAt(t: number): Rolling | null {
  if (t < 0) return null;
  const c = course();
  const at = Math.max(0, t - WHEEL.creak) / TICK;
  const last = c.far.length - 1;
  const sunk = Math.max(0, at - last) * TICK / WHEEL.sinks;
  if (sunk >= 1) return null;
  const far = lerp(c.far[Math.min(last, Math.floor(at))], c.far[Math.min(last, Math.ceil(at))], at % 1);
  const [x, z] = pointAt(c, far);
  // While it still stands, it looks the way that it is about to roll.
  const long = c.line.length - 1;
  const [p, q] = [pointAt(c, Math.min(far, long - 1) - 1), pointAt(c, Math.max(far, 1) + 1)];
  return { x, z, far, sunk, way: Math.atan2(q[1] - p[1], q[0] - p[0]) };
}
/** When it gets to the road, and when it is all over, in seconds after it came off. */
export const wheelTimes = (): { joins: number; ends: number } => {
  const { joins, far } = course();
  return { joins, ends: WHEEL.creak + (far.length - 1) * TICK + WHEEL.sinks };
};
/** Whether a place is so near to the line that the wheel rolls along. */
export const onWheel = (x: number, z: number, near: number): boolean => course().line.some((p) => Math.hypot(p[0] - x, p[1] - z) < near);
