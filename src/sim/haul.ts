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
/** Whoever comes back is at least this far ahead of the tanker. */
const AHEAD = 25;
/** When there is no room before the zone, they come back behind it: on a lap up to so many metres from it, and elsewhere up to so many metres before the road ends. */
const BEYOND = 60;
/** Nobody comes back closer than this to where the main road begins. */
const FIRST = 6;
const LAST = 12;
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

  /** How far along the road a place is, when it is less than half a lap from `near`. */
  private along(near: number, q: Spot): number {
    return near + this.track.apart(this.on(near).p.s, q.p.s);
  }

  /** The two edges of the main road at a distance. */
  private edges(at: number, side = 1): Spot[] {
    const q = this.on(at);
    return [side, -side].map((k) => ({ ...q, lane: k * (q.p.half - 1.4) }));
  }

  /**
   * Where somebody can come back about `at` metres along the road: on a side road that is free, or else at the edge of the
   * main one. It is always ahead of `lead`, which is where the tanker is when they drive off.
   */
  landing(at: number, lead: number, rand: () => number, free: (s: Spot) => boolean): Spot {
    const good = (q: Spot): boolean => this.along(at, q) > lead + AHEAD && free(q);
    const main = this.on(at);
    const near = this.beside.filter((q) => Math.abs(this.track.apart(main.p.s, q.p.s)) < NEAR && good(q));
    if (near.length) return near[Math.floor(rand() * near.length)];
    const side = rand() < 0.5 ? -1 : 1;
    const edge = [0, 8, -8, 16, -16].flatMap((more) => this.edges(at + more, side)).find((q) => q.p.solid && good(q));
    return edge ?? this.anywhere(at, lead, side, good);
  }

  /** Where somebody can come back on the main road at a distance, or else the nearest free place before that. They have room for a run-up before any gap. */
  after(at: number, free: (s: Spot) => boolean): Spot {
    const good = (q: Spot): boolean => [0, RUN_UP / 2, RUN_UP].every((d) => this.on(q.p.s + d).p.solid) && free(q);
    for (let s = at; s > FIRST; s -= 8) {
      const q = this.on(s);
      const found = [0, 5, -5].map((lane) => ({ ...q, lane })).find(good);
      if (found) return found;
    }
    return this.on(Math.max(FIRST, at));
  }

  /** Near the end of the road there may be nothing free where they should come back. Then it is the nearest free place to that, or else the furthest one ahead of the tanker. */
  private anywhere(at: number, lead: number, side: number, good: (s: Spot) => boolean): Spot {
    const end = this.track.round ? this.haul.zone.s + BEYOND : this.track.length - LAST;
    const all = this.beside.filter((q) => this.along(at, q) < end);
    for (let s = end; s > lead; s -= 8) all.push(...this.edges(s, side).filter((q) => q.p.solid));
    const far = (q: Spot): number => Math.abs(this.along(at, q) - at);
    const best = all.filter(good).sort((a, b) => far(a) - far(b));
    return best[0] ?? this.edges(end, side)[0];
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
