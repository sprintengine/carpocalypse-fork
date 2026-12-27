import type { Haul } from './maps/map';
import type { Racer } from './race';
import type { Route, Sample, Track } from './track';
import { clamp } from './noise';

/** A place where somebody can be put down, and how far to the right of the middle of the road that is. */
export interface Spot { route: Route; p: Sample; lane: number }

/** A place where bots can come at the tanker from the side: where a side road meets the main one, or where a leap comes down on it. */
export interface Crossing {
  route: Route;
  /** How far along the side road it is, in metres, and where on the lap that is on the main road. */
  d: number;
  s: number;
  /** How many metres they need to get up to speed for it. */
  run: number;
}

/** Nobody comes back closer than this to a gap, or they would drop into it, nor closer to the edge of the main road. */
const RUN_UP = 62;
const CLEAR = 4;
/** They come back on a side road when there is one this near to where they should, in metres along the road. */
const NEAR = 45;
/** A crossing is no closer than this to either end of its side road, because all roads lie on top of each other there. */
const ENDS = 75;
/** A place counts as passed this many metres behind it, and this many beside the road. */
const PAST = { behind: 20, beside: 4, high: 6 };

const known = new WeakMap<Track, Hauling>();

/**
 * The road of a heist: the main road from the start of the tanker to the zone, the side roads along it, and where they meet it.
 * Distances are in metres along the main road, and go on past the length of a lap.
 */
export class Hauling {
  /** The roads that the tanker takes, and all the others but the short cuts. */
  private readonly mains: Route[];
  private readonly beside: Spot[];
  readonly crossings: Crossing[];
  /** Which road the tanker takes at each place where roads split. */
  readonly straight: number[];

  private constructor(readonly track: Track) {
    const { net, main, routes } = track;
    this.mains = net ? routes.filter((r) => r.name.startsWith('main')) : [main];
    const sides = routes.filter((r) => !this.isMain(r) && !r.name.startsWith('cut'));
    this.beside = sides.flatMap((r) => this.spotsOn(r));
    this.crossings = sides.flatMap((r) => this.meetings(r));
    this.straight = net ? Object.keys(net.places).map((name) => Math.max(0, net.ways.filter((w) => w.from === name).findIndex((w) => w.name.startsWith('main')))) : track.branches.map(() => 0);
  }

  static of(track: Track): Hauling {
    let own = known.get(track);
    if (!own) known.set(track, (own = new Hauling(track)));
    return own;
  }

  /** The map says it, and somebody may change it to try another length. */
  get haul(): Haul {
    return this.track.map.haul!;
  }

  isMain(r: Route): boolean {
    return this.mains.includes(r);
  }

  /** How far along the road somebody is. */
  metres(r: Pick<Racer, 'progress'>): number {
    return this.track.startS + r.progress;
  }

  /** The main road at a distance. */
  on(at: number): Spot {
    const { track } = this;
    const s = track.round ? ((at % track.length) + track.length) % track.length : clamp(at, 0, track.length);
    const route = this.mains.find((r) => s >= r.s0 && s <= r.s1) ?? this.mains[0];
    return { route, p: track.sampleAt(route, s), lane: 0 };
  }

  /** Whether the tanker is just past a place on the main road. Beside the road does not count, or a short cut would. */
  passes(at: number, { x, y, z }: { x: number; y: number; z: number }): boolean {
    const { p } = this.on(at);
    const [dx, dz] = [x - p.x, z - p.z];
    const along = dx * p.tx + dz * p.tz;
    return along >= 0 && along < PAST.behind && Math.abs(dz * p.tx - dx * p.tz) < p.half + PAST.beside && Math.abs(y - p.y) < PAST.high;
  }

  /** Where somebody can come back about `at` metres along the road: on a side road that is free, or else at the edge of the main one. */
  landing(at: number, rand: () => number, free: (s: Spot) => boolean): Spot {
    const main = this.on(at);
    const near = this.beside.filter((q) => Math.abs(this.track.apart(main.p.s, q.p.s)) < NEAR && free(q));
    if (near.length) return near[Math.floor(rand() * near.length)];
    const side = rand() < 0.5 ? -1 : 1;
    const edges = [0, 8, -8, 16, -16].flatMap((more) => [side, -side].map((k): Spot => {
      const q = this.on(at + more);
      return { ...q, lane: k * (q.p.half - 1.4) };
    }));
    return edges.find((q) => q.p.solid && free(q)) ?? edges[0];
  }

  private toMain(p: Sample): { p: Sample; far: number } {
    let [best, far] = [this.mains[0].samples[0], Infinity];
    for (const r of this.mains) for (const q of r.samples) {
      const e = Math.hypot(q.x - p.x, q.z - p.z);
      if (e < far && Math.abs(this.track.apart(p.s, q.s)) < 160) [best, far] = [q, e];
    }
    return { p: best, far };
  }

  /** Places on a side road that are clear of the main one, with room to get away before a gap. */
  private spotsOn(route: Route): Spot[] {
    const step = Math.max(1, Math.round(10 / route.step));
    return route.samples.filter((p, i) => {
      if (i % step || route.samples.some((q) => !q.solid && q.d > p.d - 12 && q.d < p.d + RUN_UP)) return false;
      const soon = route.samples[Math.min(route.samples.length - 1, i + step * 2)];
      return [p, soon].every((q) => {
        const { p: m, far } = this.toMain(q);
        return far > m.half + CLEAR;
      });
    }).map((p) => ({ route, p, lane: 0 }));
  }

  private meetings(route: Route): Crossing[] {
    const { track } = this;
    const long = track.lengthOf(route);
    const lip = route.samples.findIndex((p) => !p.solid);
    if (track.net && lip > 0) {
      const land = route.samples.slice(lip).find((p) => p.solid)!;
      return [{ route, d: land.d + 4, s: land.s + 4, run: 118 }];
    }
    // The side roads of a lap only meet the main one again where they end.
    if (!track.net) return [{ route, d: long - 6, s: route.s1, run: 52 }];
    const out: Crossing[] = [];
    for (const p of route.samples) {
      if (p.d < ENDS || p.d > long - ENDS || p.d - (out.at(-1)?.d ?? -99) < 30) continue;
      const { p: m, far } = this.toMain(p);
      if (far < 1.6 && Math.abs(m.y - p.y) < 2) out.push({ route, d: p.d, s: m.s, run: 52 });
    }
    return out;
  }
}
