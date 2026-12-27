import { onLap, onRails, RAIL_Y, crossings } from './maps/runawayroute';
import { lerp, rng, smoothstep } from './noise';
import type { Race } from './race';

/** The railway of a map. Only one with a `net` can have it. */
export interface Rail {
  /** Where the main road crosses the rails: how far along the lap, and how far along the rails. The first one is where the train jumps them. */
  crossings: readonly { s: number; u: number }[];
  /** Where coal lies deep on the main roads, in metres of the lap. */
  coal: readonly (readonly [from: number, to: number])[];
}

/**
 * A long freight train that never stops. It runs over the land, on through the mountain and back again: `loop` metres in all.
 * It is `pace` m/s fast at the start of a race, and `more` faster after each second. A car is `long` metres long and takes `apart` with its coupling.
 */
export const TRAIN = { pace: 19, more: 0.042, loop: 1260, cars: 16, long: 12.4, apart: 13.4, wide: 3.2, high: 4.3 };
/** The bells ring at a crossing for so many seconds before the train is there. */
export const BELL = 6;
/**
 * In the last lap the train jumps the rails at the first crossing. So many cars slide onto the road. The first one stops `far` metres
 * behind the crossing, and the others `apart` metres behind each other, `lane` metres to the left and to the right in turn. The rest stop `stop` metres before the road.
 */
export const DERAIL = { cars: 3, far: 110, apart: 31, lane: 5.6, turn: 0.55, stop: 26 };
/** From when it is known that the train will jump the rails until it does, there are at least so many seconds. */
export const NOTICE = 8;

/** One car of the train: the middle of its floor, the way that it points, how fast it moves, and how far it leans over, from 0 to 1. Number 0 is the engine. */
export interface Car { k: number; x: number; y: number; z: number; tx: number; tz: number; vx: number; vz: number; off: boolean; tip: number }

/** How far somebody has gone who brakes evenly from `v` to a stop over `d` metres. */
const braked = (v: number, d: number, t: number): number => (t >= (2 * d) / v ? d : v * t - (v * v * t * t) / (4 * d));

/** Where the train is in one race. It follows from the seed and the time alone, so nobody has to send it. */
export class Timetable {
  private readonly first: number;
  constructor(seed: number) {
    this.first = 150 + rng(seed * 977 + 5)() * TRAIN.loop;
  }

  /** How far it has run in all. */
  private run(t: number): number {
    return this.first + TRAIN.pace * t + (TRAIN.more * t * t) / 2;
  }
  pace(t: number): number {
    return TRAIN.pace + TRAIN.more * t;
  }
  /** How far along the rails its front is. Beyond the end of them it is in the mountain. */
  front(t: number): number {
    return ((this.run(t) % TRAIN.loop) + TRAIN.loop) % TRAIN.loop;
  }
  /** Whether it is over a place on the rails, or nearer to it than `spare` metres. */
  over(t: number, u: number, spare = 0): boolean {
    const front = this.front(t);
    return [front - TRAIN.loop, front, front + TRAIN.loop].some((f) => f > u - spare && f - TRAIN.cars * TRAIN.apart < u + spare);
  }
  /** The seconds until its front gets to a place on the rails next. */
  until(t: number, u: number): number {
    const run = this.run(t);
    const v = this.pace(t);
    return (Math.sqrt(v * v + 2 * TRAIN.more * (u + Math.ceil((run - u) / TRAIN.loop) * TRAIN.loop - run)) - v) / TRAIN.more;
  }
  /** When it jumps the rails, if somebody began the last lap at `since`. */
  jumps(since: number): number {
    const { u } = crossings().east;
    const wait = this.until(since, u);
    return since + (wait < NOTICE ? wait + 1 + this.until(since + wait + 1, u) : wait);
  }

  /** All cars that can be seen. `jumps` is when the train jumps the rails, or null as long as nobody knows. */
  cars(t: number, jumps: number | null): Car[] {
    return jumps === null || t < jumps ? this.running(t) : this.crashed(t - jumps, this.pace(jumps));
  }

  private running(t: number): Car[] {
    const [front, v] = [this.front(t), this.pace(t)];
    const out: Car[] = [];
    for (let k = 0; k < TRAIN.cars; k++) {
      let u = front - k * TRAIN.apart - TRAIN.long / 2;
      if (u < -30) u += TRAIN.loop;
      const p = onRails(u);
      if (Math.abs(p.x) < 535) out.push({ ...p, k, y: RAIL_Y, vx: p.tx * v, vz: p.tz * v, off: false, tip: 0 });
    }
    return out;
  }

  /** `age` is the seconds since the front was at the crossing, and `v` how fast it was. */
  private crashed(age: number, v: number): Car[] {
    const { u } = crossings().east;
    return Array.from({ length: TRAIN.cars }, (_, k): Car => {
      const from = -k * TRAIN.apart - TRAIN.long / 2;
      const off = k < DERAIL.cars;
      const all = (off ? DERAIL.far - k * DERAIL.apart : -DERAIL.stop - (k - DERAIL.cars) * TRAIN.apart - TRAIN.long / 2) - from;
      const at = (seconds: number): { x: number; z: number; tx: number; tz: number; done: number } => {
        const s = braked(v, all, seconds);
        const done = off ? smoothstep(0.25, 1, s / all) : 0;
        return { ...(off ? slide(from + s, k, done) : onRails(u + from + s)), done };
      };
      const [p, q] = [at(age), at(age + 0.05)];
      const turn = (k % 2 ? 1 : -1) * DERAIL.turn * p.done;
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      // Off the rails it lies as deep as the road, which is level there.
      return { k, x: p.x, y: RAIL_Y, z: p.z, tx: p.tx * c - p.tz * s, tz: p.tz * c + p.tx * s, vx: (q.x - p.x) / 0.05, vz: (q.z - p.z) / 0.05, off, tip: p.done };
    });
  }
}

/** The way that the first cars take, `s` metres behind the crossing: on along the rails, and over to the road. */
function slide(s: number, k: number, done: number): { x: number; z: number; tx: number; tz: number } {
  const { d, u } = crossings().east;
  const lane = (k % 2 ? 1 : -1) * DERAIL.lane * done;
  const at = (far: number): [x: number, z: number] => {
    const [r, p] = [onRails(u + Math.min(far, 30)), onLap(d + far)];
    const w = smoothstep(-8, 46, far);
    return [lerp(r.x, p.x - p.tz * lane, w), lerp(r.z, p.z + p.tx * lane, w)];
  };
  const [a, b] = [at(s), at(s + 1)];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { x: a[0], z: a[1], tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
}

/** The train in one race. */
export class Railway {
  readonly times: Timetable;
  /** All cars as they are now. */
  cars: Car[] = [];

  constructor(private readonly race: Race, readonly rail: Rail, seed: number) {
    this.times = new Timetable(seed);
  }

  /** When the train jumps the rails, or null as long as nobody has begun the last lap. */
  get jumps(): number | null {
    const since = this.race.calamity?.since ?? null;
    return since === null ? null : this.times.jumps(since);
  }
  /** Whether the bells of a crossing ring. Where the train has crashed they go on, and at the other crossing no train comes any more. */
  rings(crossing: number): boolean {
    const { time } = this.race;
    const { u } = this.rail.crossings[crossing];
    if (this.jumps !== null && time > this.jumps) return crossing === 0;
    return this.times.over(time, u, 3) || this.times.until(time, u) < BELL;
  }

  /** Runs after every physics step. */
  step(_dt: number): void {
    this.cars = this.times.cars(this.race.time, this.jumps);
  }
}
