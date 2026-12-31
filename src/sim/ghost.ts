import laps from '../ghosts/laps.json';
import type { Fit } from './addons';
import type { MapId } from './maps';
import type { Race, Racer } from './race';
import type { RallyCar } from './rallycars';
import { add, mul, sub, v3, type Q4, type V3 } from './vec';

/** The fastest race that a bot has driven alone on a map, as `neural/ghosts.ts` has found it. Where everybody was is in the file beside it. */
export interface Haunt {
  /** Which of the bots it is, as a number in the cast. */
  who: number;
  fit: Fit;
  /** The rally car that it drove, if it was one. */
  car?: RallyCar;
  /** How long it took, in seconds of the race. */
  time: number;
  /** The seed of that race. The train and the waves follow from it, so people race with the same one. */
  seed: number;
}

/** The ghost of each map that has one. A map without one is not offered. */
export const HAUNTS = laps as Partial<Record<MapId, Haunt>>;

/** What one line of a file says. */
export interface Trace { pos: V3; rot: Q4; steer: number; throttle: number; brake: number; handbrake: boolean; boost: boolean; progress: number }

/** There is a line for every so many steps, and each has so many numbers. */
export const EVERY = 3;
const WIDE = 11;
const [HAND, BOOST] = [1, 2];
/** The most that a number in the file can be. */
const FULL = 32767;

/** Writes a race down in a few bytes: how much a metre and a metre of the way are, and then line after line. */
export function writeGhost(lines: readonly Trace[]): ArrayBuffer {
  const most = (of: (t: Trace) => number): number => Math.max(...lines.map(of)) / FULL;
  const metre = most(({ pos: p }) => Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)));
  const way = most((t) => Math.abs(t.progress));
  const file = new ArrayBuffer(8 + lines.length * WIDE * 2);
  new Float32Array(file, 0, 2).set([metre, way]);
  const all = new Int16Array(file, 8);
  lines.forEach(({ pos, rot, steer, throttle, brake, handbrake, boost, progress }, i) => all.set([
    pos.x / metre, pos.y / metre, pos.z / metre, rot.x * FULL, rot.y * FULL, rot.z * FULL, rot.w * FULL, steer * FULL, (throttle - brake) * FULL, (handbrake ? HAND : 0) | (boost ? BOOST : 0), progress / way,
  ].map(Math.round), i * WIDE));
  return file;
}

export function readGhost(file: ArrayBuffer): Trace[] {
  const [metre, way] = new Float32Array(file, 0, 2);
  const all = new Int16Array(file, 8);
  return Array.from({ length: Math.floor(all.length / WIDE) }, (_, i) => {
    const [x, y, z, a, b, c, d, steer, pedal, flags, progress] = all.subarray(i * WIDE, (i + 1) * WIDE);
    return {
      pos: v3(x * metre, y * metre, z * metre), rot: { x: a / FULL, y: b / FULL, z: c / FULL, w: d / FULL },
      steer: steer / FULL, throttle: Math.max(0, pedal / FULL), brake: Math.max(0, -pedal / FULL), handbrake: !!(flags & HAND), boost: !!(flags & BOOST), progress: progress * way,
    };
  });
}

/** Drives the ghost: it does again what a bot did in another race. Nobody can touch it, and it touches nobody. */
export class Ghost {
  private lines: readonly Trace[] = [];
  /** How many seconds are between two lines. */
  private readonly gap: number;

  constructor(private readonly race: Race, readonly racer: Racer, readonly time: number, step: number) {
    this.gap = EVERY * step;
    racer.remote = true;
    racer.vehicle.ghost = true;
  }

  /** Where it was comes a moment after the race has been made. Until then it stands at the start. */
  load(file: ArrayBuffer): void {
    this.lines = readGhost(file);
  }

  /** Puts it where it was at this time. Call it right after the physics. */
  place(): void {
    const { racer: r, lines } = this;
    const { time } = this.race;
    if (time >= this.time) r.finishedAt = this.time;
    if (time < 0 || r.gone || !lines.length) return;
    const at = time / this.gap;
    const i = Math.floor(at);
    if (i + 1 >= lines.length) {
      // It has rolled on for a moment behind the finish, and then it fades away.
      r.gone = true;
      return;
    }
    const [a, b] = [lines[i], lines[i + 1]];
    const [before, after] = [lines[Math.max(0, i - 1)], lines[Math.min(lines.length - 1, i + 2)]];
    const t = at - i;
    const { body } = r.vehicle;
    // A curve through the places looks smooth, where straight lines between them would have corners.
    const [out, into] = [mul(sub(b.pos, before.pos), 0.5), mul(sub(after.pos, a.pos), 0.5)];
    const [t2, t3] = [t * t, t * t * t];
    const pos = add(add(mul(a.pos, 2 * t3 - 3 * t2 + 1), mul(b.pos, 3 * t2 - 2 * t3)), add(mul(out, t3 - 2 * t2 + t), mul(into, t3 - t2)));
    const way = a.rot.x * b.rot.x + a.rot.y * b.rot.y + a.rot.z * b.rot.z + a.rot.w * b.rot.w < 0 ? -1 : 1;
    const q = (['x', 'y', 'z', 'w'] as const).map((k) => a.rot[k] * (1 - t) + b.rot[k] * way * t);
    const l = Math.hypot(...q);
    body.setTranslation(pos, true);
    body.setRotation({ x: q[0] / l, y: q[1] / l, z: q[2] / l, w: q[3] / l }, true);
    body.setLinvel(mul(sub(b.pos, a.pos), 1 / this.gap), true);
    body.setAngvel(v3(), true);
    Object.assign(r.controls, { steer: a.steer, throttle: a.throttle, brake: a.brake, handbrake: a.handbrake, boost: a.boost });
    r.progress = a.progress + (b.progress - a.progress) * t;
  }

  /** How many seconds somebody is behind the ghost, at the place where they are now. It is negative when they are ahead, and null before anybody has got anywhere. */
  behind({ progress, finishedAt }: Racer): number | null {
    const { lines } = this;
    if (finishedAt !== null) return finishedAt - this.time;
    if (progress <= 0 || !lines.length) return null;
    let [low, high] = [0, lines.length - 1];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (lines[mid].progress < progress) low = mid + 1;
      else high = mid;
    }
    if (!low) return null;
    const [a, b] = [lines[low - 1].progress, lines[low].progress];
    return this.race.time - (low - 1 + (b > a ? (progress - a) / (b - a) : 0)) * this.gap;
  }
}
