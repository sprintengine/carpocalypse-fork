import { clamp, lerp } from './noise';
import type { Route, Sample, Track } from './track';

/** What a fast driver knows about one place on the road. */
export interface Spot {
  /** How far to the right of the middle they drive there, in metres. */
  lane: number;
  /** How much that way turns to the right, and how much it curves upwards, both in radians a metre. */
  turn: number;
  rise: number;
}

/** They stay so many metres from the edge, and come no closer to it than `ends` metres for each metre to where the road parts or meets another one. */
const ROOM = { edge: 2.6, ends: 0.12 };
/** They look for the line in steps of so many metres, first roughly and then finely, and so many times for each. */
const STEPS = [32, 16, 8, 4];
const ROUNDS = 120;

const made = new WeakMap<Track, Line>();

/**
 * The racing line: wide into a bend, close to the inside of it, and wide out again. That makes every bend as wide as the road
 * allows, and so as fast. It is the same for everybody, so a track finds it once.
 */
export class Line {
  private readonly spots = new Map<Sample, Spot>();

  private constructor(track: Track) {
    for (const route of track.routes) this.find(route);
  }

  /** A server runs many races on one track, so they share it. */
  static of(track: Track): Line {
    let line = made.get(track);
    if (!line) made.set(track, (line = new Line(track)));
    return line;
  }

  at(p: Sample): Spot {
    return this.spots.get(p) ?? { lane: 0, turn: 0, rise: 0 };
  }

  private find({ samples, step, closed }: Route): void {
    const all = samples.length;
    const long = all * step;
    let known: (d: number) => number = () => 0;
    for (const each of STEPS) {
      const n = Math.max(closed ? 8 : 5, Math.round(long / each) + (closed ? 0 : 1));
      const own = closed ? long / n : ((all - 1) * step) / (n - 1);
      const at = (i: number): Sample => samples[Math.min(all - 1, Math.round((i * own) / step))];
      const nodes = Array.from({ length: n }, (_, i) => at(i));
      const most = nodes.map((p, i) => Math.max(0, Math.min(p.half - ROOM.edge, closed ? Infinity : Math.min(i, n - 1 - i) * own * ROOM.ends)));
      const lanes = nodes.map((_, i) => clamp(known(i * own), -most[i], most[i]));
      const [xs, zs] = [nodes.map((p, i) => p.x - p.tz * lanes[i]), nodes.map((p, i) => p.z + p.tx * lanes[i])];
      const of = (i: number): number => (closed ? (i + n) % n : clamp(i, 0, n - 1));
      for (let round = 0; round < ROUNDS; round++) for (let i = 0; i < n; i++) {
        const [a, b, c, d] = [of(i - 2), of(i - 1), of(i + 1), of(i + 2)];
        const p = nodes[i];
        const [x, z] = [(4 * (xs[b] + xs[c]) - xs[a] - xs[d]) / 6, (4 * (zs[b] + zs[c]) - zs[a] - zs[d]) / 6];
        lanes[i] = clamp((x - p.x) * -p.tz + (z - p.z) * p.tx, -most[i], most[i]);
        [xs[i], zs[i]] = [p.x - p.tz * lanes[i], p.z + p.tx * lanes[i]];
      }
      known = (d) => {
        const i = d / own;
        return lerp(lanes[of(Math.floor(i))], lanes[of(Math.floor(i) + 1)], i % 1);
      };
    }
    // Measured over a stretch, or every small dent in the road would count as a bend.
    const span = Math.max(1, Math.round(8 / step));
    const of = (i: number): number => (closed ? (i + all) % all : clamp(i, 0, all - 1));
    const lanes = samples.map((_, i) => known(i * step));
    const place = (i: number): [number, number, number] => { const p = samples[of(i)]; const l = lanes[of(i)]; return [p.x - p.tz * l, p.y, p.z + p.tx * l]; };
    samples.forEach((p, i) => {
      const [a, b, c] = [place(i - span), place(i), place(i + span)];
      const [u, w] = [[b[0] - a[0], b[2] - a[2]], [c[0] - b[0], c[2] - b[2]]];
      const [far, on] = [Math.hypot(u[0], u[1]), Math.hypot(w[0], w[1])];
      const mean = Math.max(1, (far + on) / 2);
      const turn = far && on ? Math.atan2(u[0] * w[1] - u[1] * w[0], u[0] * w[0] + u[1] * w[1]) / mean : 0;
      const rise = far && on ? ((c[1] - b[1]) / on - (b[1] - a[1]) / far) / mean : 0;
      this.spots.set(p, { lane: lanes[i], turn, rise });
    });
  }
}
