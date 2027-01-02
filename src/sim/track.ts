import { dig, floorOf, type Chasm, type Cut } from './chasm';
import { blend, SURFACES, type Hold } from './surfaces';
import { buildNet, type Deck } from './course';
import type { Ground, Jump, MapData, Net, P, Puddle, Side, Surface } from './maps/map';
import { nearestOf } from './nearest';
import { clamp, lerp, noise, smoothstep } from './noise';
import { poolAt, type Pool, poolsOf, SHALLOW } from './pools';
import { pooled } from './soft';

/**
 * A circuit, built from the data of its map. This is all maths with no browser code, so a server can run it too.
 * X runs from left to right, Z runs towards the viewer, and Y is up. Units are metres.
 */
/** How high the bed of a river lies. */
const BED = 0.5;
export const WATER_Y = 2;
/** The distance between two corners of the ground. */
const CELL = 2;

/** Whoever falls off a bridge may go on so many metres of the race further on or further back. */
const FALL = 130;
/** Nobody lands on the last samples of a road before it climbs onto a bridge, because they would come to that from the side. */
const RUNUP = 14;
/** Of two roads side by side, the one that is longer in one half and shorter in the other can be up to so many metres of the race ahead there. */
const ABREAST = 130;
/** Two parts of one bridge at the same place are different coils when one is so many metres higher. */
const COIL = 4;

/** The size of the land, which lies around the middle of the world. */
export interface World {
  halfX: number;
  halfZ: number;
  cell: number;
  /** How many squares of ground there are each way. */
  nx: number;
  nz: number;
}

export interface Sample {
  x: number;
  y: number;
  z: number;
  /** Unit tangent on the ground plane. */
  tx: number;
  tz: number;
  /** Distance along this route. */
  d: number;
  /** Position along the main lap, 0 to track length. Branches are mapped onto the stretch that they replace. */
  s: number;
  half: number;
  /** False in the gap of a jump, where there is no road. */
  solid: boolean;
  /** In the gap of a jump: the ground slopes to the landing here, so `y` is its height. */
  climb?: boolean;
  /** The fastest speed that a bot should carry here. */
  vmax: number;
  /** The road is a bridge here, so the ground is somewhere below it. */
  deck?: boolean;
  /** How much higher a tilted road gets for each metre to the right. */
  tilt?: number;
  /** The side on which a bridge has a rail here, or both, although it has none elsewhere. */
  guard?: Side | 'both';
  /** On a map with `grounds`: how much of each there is, and the grip and the top speed that follow from it. */
  mix?: number[];
  grip?: number;
  top?: number;
}

export interface Route {
  name: string;
  closed: boolean;
  samples: Sample[];
  step: number;
  s0: number;
  s1: number;
  /** On a map with ways: the roads that leave from its end, the roads that lead to its start, and the number of the place at its end. */
  next?: Route[];
  prev?: Route[];
  end?: number;
  /** What stands in this road. */
  posts?: Post[];
  /** On which side of the main road it lies, when it is a second road from the start. */
  start?: Side;
}

/** Something in the road that everybody has to go round, as a position on the lap, a place across the road and a radius. */
export interface Post { s: number; lane: number; r: number }

function catmull(a: number, b: number, c: number, d: number, t: number): number {
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
}

function sampleCurve(pts: P[], closed: boolean, step: number): { x: number; y: number; z: number }[] {
  const dense: { x: number; y: number; z: number }[] = [];
  const n = pts.length;
  const at = (i: number): P => {
    if (closed) return pts[(i + n) % n];
    if (i < 0) return [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1], pts[0][2]];
    if (i >= n) return [2 * pts[n - 1][0] - pts[n - 2][0], 2 * pts[n - 1][1] - pts[n - 2][1], pts[n - 1][2]];
    return pts[i];
  };
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 60; k++) {
      const t = k / 60;
      dense.push({
        x: catmull(a[0], b[0], c[0], d[0], t),
        z: catmull(a[1], b[1], c[1], d[1], t),
        // Heights use a plain smooth blend: a spline would dip below the points on either side.
        y: lerp(b[2], c[2], t),
      });
    }
  }
  const last = closed ? pts[0] : pts[n - 1];
  dense.push({ x: last[0], z: last[1], y: last[2] });
  let total = 0;
  const acc = [0];
  for (let i = 1; i < dense.length; i++) {
    total += Math.hypot(dense[i].x - dense[i - 1].x, dense[i].z - dense[i - 1].z);
    acc.push(total);
  }
  const count = Math.round(total / step);
  const out: { x: number; y: number; z: number }[] = [];
  let j = 0;
  for (let i = 0; i < (closed ? count : count + 1); i++) {
    const d = (i / count) * total;
    while (j < acc.length - 2 && acc[j + 1] < d) j++;
    const t = clamp((d - acc[j]) / (acc[j + 1] - acc[j] || 1), 0, 1);
    out.push({
      x: lerp(dense[j].x, dense[j + 1].x, t),
      y: lerp(dense[j].y, dense[j + 1].y, t),
      z: lerp(dense[j].z, dense[j + 1].z, t),
    });
  }
  // Round off the corners in the height profile.
  for (let pass = 0; pass < 6; pass++) {
    const ys = out.map((p) => p.y);
    for (let i = 0; i < out.length; i++) {
      if (!closed && (i === 0 || i === out.length - 1)) continue;
      out[i].y = (ys[(i - 1 + ys.length) % ys.length] + 2 * ys[i] + ys[(i + 1) % ys.length]) / 4;
    }
  }
  return out;
}

/** A smooth road through some points, about two metres apart. Use it for the points of a `Way`. */
export const curve = (pts: P[], closed = false): P[] => sampleCurve(pts, closed, 2).map((p) => [p.x, p.z, p.y]);

/** The part of a road between two distances along it, for a map that cuts a road into ways. */
export function stretch(pts: P[], from: number, to: number): P[] {
  const out: P[] = [];
  let d = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const at = (q: number): P => [lerp(a[0], b[0], q), lerp(a[1], b[1], q), lerp(a[2], b[2], q)];
    if (!out.length && from <= d + l) out.push(at(clamp((from - d) / (l || 1), 0, 1)));
    if (out.length && to <= d + l) {
      out.push(at(clamp((to - d) / (l || 1), 0, 1)));
      return out;
    }
    if (out.length) out.push(b);
    d += l;
  }
  return out;
}

function buildRoute(name: string, pts: P[], closed: boolean, half: number, jump?: Jump): Route {
  const step = 2;
  const raw = sampleCurve(pts, closed, step);
  const n = raw.length;
  const samples: Sample[] = raw.map((p, i) => {
    const a = raw[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const b = raw[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return {
      x: p.x, y: p.y, z: p.z, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l,
      d: i * step, s: i * step, half, solid: true, vmax: 99,
    };
  });
  if (jump) {
    const lip = nearestIndex(samples, jump.at[0], jump.at[1]) * step;
    const lipY = samples[lip / step].y;
    for (const p of samples) {
      const before = lip - p.d;
      const after = p.d - lip - jump.gap;
      if (before >= 0 && before < jump.ramp) p.y = Math.max(p.y, lipY) + jump.rise * Math.pow(1 - before / jump.ramp, 1.7);
      else if (before < 0 && after < 0) p.solid = false;
      else if (after >= 0 && after < jump.land) p.y += jump.landRise * (1 - after / jump.land) ** 2;
    }
    // Inside the gap, `y` is the highest that the ground may be, so that no ledge sticks out under the jump.
    const landing = samples.find((p) => p.solid && p.d > lip)!.y;
    for (const p of samples) if (!p.solid) {
      const left = lip + jump.gap - p.d;
      const [climb, top] = [jump.climb ?? 0, jump.slope === undefined ? null : lipY + jump.rise - jump.slope];
      p.climb = left < climb || top !== null;
      if (left < climb) p.y = lerp(landing, BED, left / climb);
      else p.y = top === null ? landing - 3.5 : lerp(climb ? BED : landing, top, (left - climb) / (jump.gap - climb));
    }
  }
  // The speed that each bend allows, then a backward pass so that bots brake in time.
  for (let i = 0; i < n; i++) {
    const a = samples[closed ? (i - 5 + n) % n : Math.max(0, i - 5)];
    const b = samples[closed ? (i + 5) % n : Math.min(n - 1, i + 5)];
    const turn = Math.abs(Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz));
    samples[i].vmax = clamp(Math.sqrt(9.5 / (turn / 20 + 1e-4)), 11, 60);
  }
  for (let k = 0; k < (closed ? 2 * n : n); k++) {
    const i = (2 * n - 1 - k) % n;
    if (!closed && i === n - 1) continue;
    const next = samples[(i + 1) % n];
    samples[i].vmax = Math.min(samples[i].vmax, Math.sqrt(next.vmax * next.vmax + 2 * 7 * step));
  }
  return { name, closed, samples, step, s0: 0, s1: n * step };
}

function nearestIndex(samples: Sample[], x: number, z: number): number {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const d = (samples[i].x - x) ** 2 + (samples[i].z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

/** Over these metres beyond the edge of a road the ground turns into the wild land beside it, on a map that has some. */
const WILD = { from: 1, to: 5 };

/** How well a good tyre holds on a ground. Where nobody has said so, slippery ground is less bad for it than for the tyres of before. */
/** How well the ground holds and how fast it lets people go, at each corner of the grid. */
type Held = [grips: Float32Array, tops: Float32Array];
const truth = (g: Ground): number => (g.on ? SURFACES[g.on].grip : g.grip < 1 ? 0.3 + 0.7 * g.grip : g.grip);

export class Track {
  readonly main: Route;
  readonly branches: Route[];
  length: number;
  /** The middle of the river, from its source to the far edge. It is empty on a map without one. */
  readonly river: { x: number; y: number; z: number }[];
  /** Heights at the grid corners, indexed by ix * (nz + 1) + iz, which is the order that Rapier wants. */
  readonly heights: Float32Array;
  /** For each grid corner: how much road, mud, grass and wet bank there is, from 0 to 1. */
  readonly masks: Float32Array;
  /** How far each grid corner is to the side of the nearest road, for drawing the worn wheel tracks. */
  readonly across: Float32Array;
  /** The names of the kinds of ground, and how much of each there is at each grid corner, from 0 to 255. */
  readonly grounds: string[];
  /** One of these that every road is made of for now. Only the drift yard has that. */
  everywhere: string | null = null;
  readonly mix: Uint8Array;
  /** For the cars of before, and for those by their parts. Races of both kinds can share this track. */
  private plain: Held | null = null;
  private exact: Held | null = null;
  /** After somebody has changed what the grounds of this map are like. */
  relay(): void {
    this.exact = null;
  }
  /** Where the start line is along the lap. */
  readonly startS: number;
  readonly world: World;
  /** The roads of a map that is made of ways, or undefined for one with a main road and branches. */
  readonly net: Net | undefined;
  /** True when people race laps, and false when they race from a start to a finish. */
  readonly round: boolean;
  /** The main road and all the others. */
  readonly routes: Route[];
  /** The roads on which people start, from left to right. Most maps for a race have two. */
  readonly starts: Route[];
  readonly decks: Deck[] = [];
  /** On a map with ways: how far each grid corner is from the edge of the nearest road, up to 24 metres. */
  private readonly edges: Float32Array | null = null;

  /** The cliff where the road ends, on a map that goes one way. */
  readonly chasm: Chasm | null = null;
  /** How high the land was before somebody dug that, for every corner that is different. */
  private readonly filled: ReadonlyMap<number, number> = new Map();
  /** Does something as if the cliff was not there. Trees and rocks get their places like this, so that the cliff moves none of them. */
  before<T>(work: () => T): T {
    // Whoever places the trees asks where the rocks are, which are placed like this as well.
    if (this.whole || !this.chasm) return work();
    this.whole = true;
    this.swap();
    const now = [...this.filled.keys()].map((k) => this.heights[k]);
    for (const [k, y] of this.filled) this.heights[k] = y;
    try {
      return work();
    } finally {
      this.whole = false;
      this.swap();
      let i = 0;
      for (const k of this.filled.keys()) this.heights[k] = now[i++];
    }
  }

  constructor(readonly map: MapData) {
    this.startS = map.startS;
    this.net = map.net;
    this.round = !map.net || !!map.net.loop;
    const [halfX, halfZ] = map.half;
    this.world = { halfX, halfZ, cell: CELL, nx: (halfX * 2) / CELL, nz: (halfZ * 2) / CELL };
    const corners = (this.world.nx + 1) * (this.world.nz + 1);
    this.heights = new Float32Array(corners);
    this.masks = new Float32Array(corners * 4);
    this.across = new Float32Array(corners).fill(30);
    this.grounds = map.net && map.grounds ? Object.keys(map.grounds) : [];
    this.mix = new Uint8Array(corners * this.grounds.length);
    this.river = map.river.length ? sampleCurve(map.river.map(([x, z]) => [x, z, 0] as P), false, 3) : [];
    if (map.net) {
      const { routes, decks, edges } = buildNet(map, map.net, this);
      this.routes = routes;
      [this.main, ...this.branches] = routes;
      this.decks = decks;
      this.edges = edges;
      this.starts = this.startRoads();
      this.length = map.net.loop ? map.net.finish : Math.max(...routes.map((r) => r.s1));
      if (map.grounds) this.plain = this.hold(Object.values(map.grounds), false);
      if (map.cliff !== undefined) {
        ({ chasm: this.chasm, changed: this.filled, cut: this.cut } = dig(this, map.cliff));
        this.swap();
      }
      return;
    }
    this.main = buildRoute('main', map.main.points, true, map.main.half);
    this.length = this.main.samples.length * this.main.step;
    if (map.bumps) for (const p of this.main.samples) p.y += map.bumps(p.s);
    this.branches = map.branches.map((b) => ({ ...buildRoute(b.name, b.points, false, b.half, b.jump), start: b.start }));
    for (const b of this.branches) {
      const first = b.samples[0];
      const last = b.samples[b.samples.length - 1];
      b.s0 = this.main.samples[nearestIndex(this.main.samples, first.x, first.z)].s;
      b.s1 = this.main.samples[nearestIndex(this.main.samples, last.x, last.z)].s;
      for (const p of b.samples) p.s = lerp(b.s0, b.s1, p.d / last.d);
    }
    this.routes = [this.main, ...this.branches];
    this.starts = this.startRoads();
    this.buildTerrain();
  }

  private startRoads(): Route[] {
    const on = (side: Side): Route[] => this.branches.filter((b) => b.start === side);
    return [...on('left'), this.main, ...on('right')];
  }

  /** How far people race, from the start line to the finish. */
  distance(laps: number): number {
    return this.net && !this.round ? this.net.finish - this.startS : laps * this.length;
  }

  /** The position on the lap, or on the way to the finish, of somebody who has raced this far. */
  placeOf(progress: number): number {
    const s = this.startS + progress;
    return this.round ? ((s % this.length) + this.length) % this.length : s;
  }

  /** How far position `b` is ahead of position `a`. On a lap it is the shorter way round. */
  apart(a: number, b: number): number {
    const d = b - a;
    if (!this.round) return d;
    return d > this.length / 2 ? d - this.length : d < -this.length / 2 ? d + this.length : d;
  }

  private lakes: Pool[] | null = null;
  /** The puddles in its bends. */
  get pools(): Pool[] {
    return (this.lakes ??= this.map.puddles ? poolsOf(this, this.map.puddles) : []);
  }
  /** What a single tyre is in here, such as a puddle or the grass beside the road, or null. Only a car by its parts feels those of a race map. */
  patchAt(x: number, y: number, z: number, real = false): Puddle | null {
    const { spot, beside, wet, puddles } = this.map;
    if (spot) return spot(x, z);
    if (!real || (!beside && !puddles) || this.deckOn(x, y, z)) return null;
    const road = this.maskAt(x, z, 0);
    if (wet && Math.max(this.maskAt(x, z, 1), road * 0.85) > 0.5 && pooled(x, z, this.bilinear(x, z, (k) => this.across[k]), wet)) return SHALLOW;
    return (puddles ? poolAt(this.pools, x, z) : null) ?? (beside && road < 0.5 ? beside : null);
  }
  /** The grip and the top speed at each grid corner. Away from every road they are those of plain dirt, or of `wild`. */
  private hold(kinds: Ground[], real: boolean): Held {
    const n = this.heights.length;
    const { wild } = this.map;
    const apart = wild ? (real ? SURFACES[wild.on].grip : wild.grip) : 1;
    const [grips, tops] = [new Float32Array(n).fill(apart), new Float32Array(n).fill(wild?.top ?? 1)];
    for (let k = 0; k < n; k++) {
      let [sum, grip, top] = [0, 0, 0];
      kinds.forEach((g, i) => {
        const w = this.mix[k * kinds.length + i];
        sum += w;
        grip += w * (real ? truth(g) : g.grip);
        top += w * (g.top ?? 1);
      });
      if (!sum) continue;
      // The ground of a road reaches some metres beyond its edge, but land that is wild begins right there.
      const out = wild ? clamp((this.edges![k] - WILD.from) / (WILD.to - WILD.from), 0, 1) : 0;
      grips[k] = lerp(grip / sum, real ? apart : Math.min(grip / sum, apart), out);
      tops[k] = lerp(top / sum, Math.min(top / sum, wild?.top ?? 1), out);
    }
    return [grips, tops];
  }

  /** How well the ground of a road holds there, for the cars of before or for one by its parts. */
  gripOf(p: Sample, real = false): number {
    if (!real || !p.mix || !this.map.grounds) return p.grip ?? 1;
    return Object.values(this.map.grounds).reduce((n, g, i) => n + p.mix![i] * truth(g), 0);
  }

  /** How well tyres hold here, and how fast people can go, compared with plain dirt. `real` is for a car by its parts. */
  tyresAt(x: number, y: number, z: number, real = false): { grip: number; top: number } {
    if (this.everywhere) {
      const ground = this.map.grounds![this.everywhere];
      const { top = 1 } = ground;
      const { wild } = this.map;
      const out = wild ? clamp((this.edgeAt(x, z) - WILD.from) / (WILD.to - WILD.from), 0, 1) : 0;
      return { grip: lerp(real ? truth(ground) : ground.grip, wild ? (real ? SURFACES[wild.on].grip : wild.grip) : 1, out), top: lerp(top, wild?.top ?? 1, out) };
    }
    if (!this.plain) return { grip: 1, top: 1 };
    const [grips, tops] = real ? (this.exact ??= this.hold(Object.values(this.map.grounds!), true)) : this.plain;
    const p = this.deckOn(x, y, z);
    if (p) return { grip: this.gripOf(p, real), top: p.top! };
    return { grip: this.bilinear(x, z, (k) => grips[k]), top: this.bilinear(x, z, (k) => tops[k]) };
  }

  /** The kind of ground that there is most of here, or null where there is none. */
  groundOn(x: number, y: number, z: number): Ground | null {
    const name = this.groundNamed(x, y, z);
    return name === null ? null : this.map.grounds![name];
  }

  /** What a car by its parts finds here, or null where that only follows from how well it holds. */
  holdOn(x: number, y: number, z: number): Hold | null {
    const { lies, wild } = this.map;
    if (lies) return blend(lies(x, z, this));
    if (wild && this.edgeAt(x, z) > (WILD.from + WILD.to) / 2 && !this.deckOn(x, y, z)) return SURFACES[wild.on];
    const on = this.groundOn(x, y, z)?.on;
    return on ? SURFACES[on] : null;
  }

  /** How well the land itself holds here, where the map says so for a whole area and not for each road. */
  landGrip(x: number, z: number, real = false): number {
    return real && this.map.lies ? blend(this.map.lies(x, z, this)).grip : this.map.grip?.(x, z) ?? 1;
  }

  /** The same, by its name on this map. */
  groundNamed(x: number, y: number, z: number): string | null {
    const n = this.grounds.length;
    if (!n) return null;
    if (this.everywhere) return this.everywhere;
    const { halfX, halfZ, nx, nz } = this.world;
    const k = clamp(Math.round((x + halfX) / CELL), 0, nx) * (nz + 1) + clamp(Math.round((z + halfZ) / CELL), 0, nz);
    const mix = this.deckOn(x, y, z)?.mix ?? this.mix.subarray(k * n, k * n + n);
    let best = 0;
    for (let i = 1; i < n; i++) if (mix[i] > mix[best]) best = i;
    return mix[best] > 0 ? this.grounds[best] : null;
  }

  /** How high the lava is here, or -Infinity where there is none. */
  lavaAt(x: number, z: number): number {
    return this.map.lava?.(x, z) ?? -Infinity;
  }

  private buildTerrain(): void {
    const { halfX, halfZ, nx: NX, nz: NZ } = this.world;
    const routes = [this.main, ...this.branches];
    // Buckets of road samples, so that each grid corner looks only at the road near it.
    const B = 32;
    const buckets = new Map<number, { r: number; p: Sample; rise: number }[]>();
    const keyOf = (i: number, j: number): number => i * 4096 + j;
    routes.forEach(({ samples, step, closed }, r) => {
      samples.forEach((p, i) => {
        // How steep the road is here. The slope ends at a lip and at a landing.
        const beside = (j: number): Sample => {
          const q = closed ? samples[(j + samples.length) % samples.length] : samples[j];
          return q && q.solid === p.solid && q.climb === p.climb ? q : p;
        };
        const [a, b] = [beside(i - 1), beside(i + 1)];
        const rise = (b.y - a.y) / (step * (Number(a !== p) + Number(b !== p)) || 1);
        const key = keyOf(Math.floor(p.x / B), Math.floor(p.z / B));
        let list = buckets.get(key);
        if (!list) buckets.set(key, (list = []));
        list.push({ r, p, rise });
      });
    });
    /** What is in a bucket and in the eight around it. */
    const around = new Map<number, { r: number; p: Sample; rise: number }[]>();
    const gather = (bx: number, bz: number): { r: number; p: Sample; rise: number }[] => {
      const all: { r: number; p: Sample; rise: number }[] = [];
      for (let i = bx - 1; i <= bx + 1; i++) for (let j = bz - 1; j <= bz + 1; j++) all.push(...(buckets.get(keyOf(i, j)) ?? []));
      around.set(keyOf(bx, bz), all);
      return all;
    };
    const stream = this.river.length ? nearestOf(this.river.map((p) => [p.x, p.z])) : null;
    const least = new Float64Array(routes.length);
    const nearest: ({ p: Sample; rise: number } | null)[] = routes.map(() => null);
    for (let ix = 0; ix <= NX; ix++) {
      for (let iz = 0; iz <= NZ; iz++) {
        const x = ix * CELL - halfX;
        const z = iz * CELL - halfZ;
        const k = ix * (NZ + 1) + iz;
        let river = Infinity;
        if (stream) {
          const p = this.river[stream(x, z)];
          river = (p.x - x) ** 2 + (p.z - z) ** 2;
        }
        river = Math.sqrt(river) + noise(x * 0.07, z * 0.07) * 2.5;
        let y = this.map.land(x, z, river);
        const riverT = smoothstep(9, 23, river);
        y = lerp(BED + noise(x * 0.15, z * 0.15) * 0.3, y, riverT);

        least.fill(Infinity);
        nearest.fill(null);
        const bx = Math.floor(x / B);
        const bz = Math.floor(z / B);
        for (const entry of around.get(keyOf(bx, bz)) ?? gather(bx, bz)) {
          const { r, p } = entry;
          const d = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d >= least[r]) continue;
          least[r] = d;
          nearest[r] = entry;
        }
        const near = nearest.map((n) => {
          if (!n) return null;
          const { p } = n;
          // The height between two samples follows the slope of the road.
          const along = (x - p.x) * p.tx + (z - p.z) * p.tz;
          return { d: Math.hypot(p.x - x, p.z - z), p, along, y: p.y + clamp(along, -1.6, 1.6) * n.rise };
        });
        for (const e of near) {
          if (e && !e.p.solid) y = lerp(e.p.climb ? e.y : Math.min(y, e.p.y), y, smoothstep(e.p.half + 2, e.p.half + 9, e.d));
        }
        const close = near.reduce((a, b) => (b && b.p.solid && (!a || b.d < a.d) ? b : a), null);
        if (close) this.across[k] = clamp(Math.abs((x - close.p.x) * -close.p.tz + (z - close.p.z) * close.p.tx), 0, 30);
        let sumW = 0;
        let sumY = 0;
        let edge = Infinity;
        for (const e of near) {
          if (!e || !e.p.solid) continue;
          if (Math.abs(e.along) > 1.6 && e.d < 12 && this.isEnd(e.p)) continue;
          const w = 1 / (e.d ** 4 + 1);
          sumW += w;
          sumY += w * e.y;
          edge = Math.min(edge, e.d - e.p.half);
        }
        let road = 0;
        if (sumW > 0) {
          const roadY = sumY / sumW + noise(x * 0.22, z * 0.22) * 0.09;
          const shoulder = 1 - smoothstep(0.5, 8, edge + noise(x * 0.12, z * 0.12) * 1.5);
          y = lerp(y, roadY, shoulder);
          road = 1 - smoothstep(-1.5, 1.8, edge);
        }
        this.heights[k] = y;
        const s = near[0]?.p.s ?? -1;
        const [mud, green, wet] = this.map.ground({ x, z, y, road, river, s, branch: near.slice(1).map((e) => !!e) });
        this.masks[k * 4] = road;
        this.masks[k * 4 + 1] = mud;
        this.masks[k * 4 + 2] = clamp(green, 0, 1);
        this.masks[k * 4 + 3] = wet;
      }
    }
  }

  /** True for the two samples either side of a jump gap, where the road stops dead. */
  private isEnd(p: Sample): boolean {
    for (const b of this.branches) {
      const i = b.samples.indexOf(p);
      if (i >= 0) return b.samples[i + 1]?.solid === false || b.samples[i - 1]?.solid === false;
    }
    return false;
  }

  private bilinear(x: number, z: number, get: (k: number) => number): number {
    const { halfX, halfZ, nx: NX, nz: NZ } = this.world;
    const fx = clamp((x + halfX) / CELL, 0, NX - 1e-4);
    const fz = clamp((z + halfZ) / CELL, 0, NZ - 1e-4);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const k = ix * (NZ + 1) + iz;
    const u = fx - ix;
    const v = fz - iz;
    return lerp(lerp(get(k), get(k + 1), v), lerp(get(k + NZ + 1), get(k + NZ + 2), v), u);
  }

  /** How high the land was before somebody dug the cliff. */
  onceAt(x: number, z: number): number {
    return this.bilinear(x, z, (k) => this.filled.get(k) ?? this.heights[k]);
  }

  /** The land of the map alone, without the cliff. */
  landAt(x: number, z: number): number {
    return this.bilinear(x, z, (k) => this.heights[k]);
  }

  heightAt(x: number, z: number): number {
    // The cliff goes on beyond the border of the map.
    const deep = this.chasm && !this.whole ? floorOf(this.chasm, x, z) : null;
    const { halfX, halfZ } = this.world;
    if (deep !== null && (Math.abs(x) > halfX || Math.abs(z) > halfZ)) return deep;
    const land = this.landAt(x, z);
    return deep !== null && deep <= this.chasm!.at.y ? Math.max(land, deep) : land;
  }
  private whole = false;
  /** What the last road has at this moment does not count, but this does: the road up to the edge, or all of it while nobody has dug the cliff. */
  private cut: Cut | null = null;
  private swap(): void {
    const { road, samples, s1 } = this.cut!;
    this.cut = { road, samples: road.samples, s1: road.s1 };
    Object.assign(road, { samples, s1 });
    this.length = Math.max(...this.routes.map((r) => r.s1));
  }

  /** Whether a place is over the cliff, where no water is, however deep it is. */
  drops(x: number, z: number): boolean {
    return !!this.chasm && floorOf(this.chasm, x, z) !== null;
  }

  /** channel: 0 road, 1 mud, 2 grass, 3 wet. */
  maskAt(x: number, z: number, channel: 0 | 1 | 2 | 3): number {
    if (channel === 1 && this.everywhere) return this.map.grounds![this.everywhere].sound === 'mud' ? 1 : 0;
    return this.bilinear(x, z, (k) => this.masks[k * 4 + channel]);
  }

  /** What the tyres roll on here. */
  surfaceAt(x: number, y: number, z: number): Surface {
    return this.groundOn(x, y, z)?.sound ?? this.map.surface(this, x, z);
  }

  /** The sample at lap position s, on the main road or on a branch. */
  sampleAt(route: Route, s: number): Sample {
    if (route.closed) {
      const n = route.samples.length;
      return route.samples[((Math.round(s / route.step) % n) + n) % n];
    }
    const t = clamp((s - route.s0) / (route.s1 - route.s0), 0, 1);
    return route.samples[Math.round(t * (route.samples.length - 1))];
  }

  edgeAt(x: number, z: number): number {
    return this.edges ? this.bilinear(x, z, (k) => this.edges![k]) : 0;
  }

  /** The height of the bridge that something at this height is on, or null when it is not on one. */
  deckAt(x: number, y: number, z: number): number | null {
    const p = this.deckOn(x, y, z);
    return p && p.y + Track.lean(p, x, z);
  }

  /** How much higher than its middle a tilted road is at a point near one of its samples. */
  private static lean(p: Sample, x: number, z: number): number {
    return p.tilt ? p.tilt * clamp((z - p.z) * p.tx - (x - p.x) * p.tz, -p.half - 0.6, p.half + 0.6) : 0;
  }

  /** The nearest sample of that bridge. Where bridges cross above each other, or one lies in coils, it is on the highest one that is not overhead. */
  private deckOn(x: number, y: number, z: number): Sample | null {
    let top: Sample | null = null;
    for (const d of this.decks) {
      if (Math.hypot(d.x - x, d.z - z) > d.reach) continue;
      let [best, bd] = [d.samples[0], Infinity];
      for (const p of d.samples) {
        const q = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (!d.coils) {
          if (q < bd) [best, bd] = [p, q];
          continue;
        }
        if (y <= p.y + Track.lean(p, x, z) - 2.5) continue;
        // Of two coils that lie over this place the higher one counts, also when the middle of the lower one is nearer.
        const over = q < (p.half + 1.5) ** 2;
        const higher = over && p.y > best.y + COIL;
        const lower = bd < (best.half + 1.5) ** 2 && p.y < best.y - COIL;
        if (higher || (q < bd && !lower)) [best, bd] = [p, q];
      }
      if (bd < (best.half + 1.5) ** 2 && y > best.y + Track.lean(best, x, z) - 2.5 && (!top || best.y > top.y)) top = best;
    }
    return top;
  }

  /** The height of whatever a vehicle at this height drives on: the bridge that it is on, or the ground. */
  floorAt(x: number, y: number, z: number): number {
    const p = this.deckOn(x, y, z);
    if (!p) return this.heightAt(x, z);
    const { samples } = this.decks.find((d) => d.samples.includes(p))!;
    const along = (x - p.x) * p.tx + (z - p.z) * p.tz;
    const q = samples[samples.indexOf(p) + (along < 0 ? -1 : 1)];
    const [own, t] = [p.y + Track.lean(p, x, z), q ? clamp(Math.abs(along) / Math.hypot(q.x - p.x, q.z - p.z), 0, 1) : 0];
    return q ? lerp(own, q.y + Track.lean(q, x, z), t) : own;
  }

  /** The height of the road at a point near one of its samples. */
  roadY(p: Sample, x: number, z: number): number {
    return p.deck ? p.y + Track.lean(p, x, z) : this.heightAt(x, z);
  }

  /** A position as near to a road as it can be. On a lap, the end of the last road is also the start of the first one. */
  private near(s: number, r: Route): number {
    return this.round ? s + this.length * Math.round(((r.s0 + r.s1) / 2 - s) / this.length) : s;
  }

  /** On a map with ways: the sample this many metres further on. `picks` says which road to take at the end of each one. */
  ahead(route: Route, s: number, metres: number, picks: number[]): Sample {
    let d = ((this.near(s, route) - route.s0) / (route.s1 - route.s0)) * this.lengthOf(route) + metres;
    while (d < 0 && route.prev?.length) d += this.lengthOf((route = route.prev[0]));
    while (d > this.lengthOf(route) && route.next?.length) {
      d -= this.lengthOf(route);
      route = route.next[picks[route.end!]] ?? route.next[0];
    }
    return route.samples[clamp(Math.round(d / route.step), 0, route.samples.length - 1)];
  }

  lengthOf(route: Route): number {
    return (route.samples.length - 1) * route.step;
  }

  /** The nearest sample of one road, looking only near position s. With `ground` it is one that lies on the ground. */
  private nearOn(r: Route, x: number, y: number, z: number, s: number, window: number, ground = false): { p: Sample; dist: number } | null {
    s = this.near(s, r);
    if (s < r.s0 - window || s > r.s1 + window) return null;
    const n = r.samples.length - 1;
    const scale = n / (r.s1 - r.s0);
    let best: Sample | null = null;
    let bd = Infinity;
    for (let i = Math.max(0, Math.floor((s - window - r.s0) * scale)); i <= Math.min(n, Math.ceil((s + window - r.s0) * scale)); i++) {
      const p = r.samples[i];
      if (ground && (p.deck || !p.solid || r.samples[i + RUNUP]?.deck)) continue;
      // Height counts for a lot, because roads cross above each other.
      const d = (p.x - x) ** 2 + (p.z - z) ** 2 + ((p.y - y) * 1.6) ** 2;
      if (d < bd) [best, bd] = [p, d];
    }
    return best && { p: best, dist: Math.hypot(best.x - x, best.z - z) };
  }

  /** The road beside `own` that somebody is on, when the lap counts it as further away than `locateOn` looks. The leg behind a hairpin leads the other way, so it is not one. Maps with `folds` have rules of their own for whoever leaves out a part of the road. */
  private abreast(x: number, y: number, z: number, s: number, own: Sample): { route: Route; p: Sample; dist: number } | null {
    let best: { route: Route; p: Sample; dist: number } | null = null;
    for (const r of this.routes) {
      const near = this.nearOn(r, x, y, z, s, ABREAST);
      if (!near || near.dist > near.p.half + 1 || Math.abs(near.p.y - y) > 5 || near.p.tx * own.tx + near.p.tz * own.tz < 0.7) continue;
      if (!best || near.dist < best.dist) best = { route: r, ...near };
    }
    return best;
  }

  /**
   * On a map with ways: the road that somebody is on. They stay on their own road, or go on to the one after it, until they
   * have clearly left it and are on another one.
   */
  locateOn(x: number, y: number, z: number, s: number, route: Route, want?: Route, window = 60): { route: Route; p: Sample; dist: number } {
    const pick = (list: Route[]): { route: Route; p: Sample; dist: number } | null => {
      let best: { route: Route; p: Sample; dist: number } | null = null;
      for (const r of list) {
        const near = this.nearOn(r, x, y, z, s, window);
        if (near && (!best || near.dist < best.dist - 0.01)) best = { route: r, ...near };
      }
      return best;
    };
    // Roads that leave from one place lie on top of each other at first, so a bot that wants one of them gets that one.
    const own = pick([route, ...(want ? [want] : route.next ?? []), ...(route.prev ?? [])]);
    const fell = this.net?.catches !== undefined && !!own?.p.deck && y < own.p.y + Track.lean(own.p, x, z) - 2.5;
    if (own && own.dist < own.p.half + 1 && !fell) return own;
    if (fell) {
      const below = this.below(x, y, z, s);
      if (below) return below;
    }
    const other = pick(this.routes.filter((r) => r !== route && this.near(s, r) > r.s0 - window && this.near(s, r) < r.s1 + window));
    if (!own) return other ?? { route, p: route.samples[0], dist: Infinity };
    // Whoever drives along below a bridge is not on it.
    const high = this.net?.catches !== undefined && other?.p.deck ? 3 : 5;
    if (other && other.dist < other.p.half + 1 && Math.abs(other.p.y - y) < high) return other;
    return (!this.map.folds && own.dist > own.p.half + 1 && this.abreast(x, y, z, s, own.p)) || own;
  }

  /** The road on the ground where somebody goes on who fell off a bridge, or null when none is near. */
  private below(x: number, y: number, z: number, s: number): { route: Route; p: Sample; dist: number } | null {
    let best: { route: Route; p: Sample; dist: number } | null = null;
    for (const r of this.routes) {
      const near = r.start ? null : this.nearOn(r, x, y, z, s, FALL, true);
      if (near && near.dist < near.p.half + this.net!.catches! && Math.abs(near.p.y - y) < 5 && (!best || near.dist < best.dist)) best = { route: r, ...near };
    }
    return best;
  }

  /** The nearest road sample within `window` metres of lap position s. */
  locate(x: number, y: number, z: number, s: number, window = 60): { route: Route; p: Sample; dist: number } {
    let best = this.main.samples[0];
    let route = this.main;
    let bd = Infinity;
    const test = (r: Route, p: Sample): void => {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2 + ((p.y - y) * 0.4) ** 2;
      if (d < bd) {
        bd = d;
        best = p;
        route = r;
      }
    };
    const n = this.main.samples.length;
    const c = Math.round(s / 2);
    for (let i = -window / 2; i <= window / 2; i++) test(this.main, this.main.samples[(((c + i) % n) + n) % n]);
    for (const b of this.branches) {
      if (s < b.s0 - window || s > b.s1 + window) continue;
      for (const p of b.samples) if (Math.abs(p.s - s) < window) test(b, p);
    }
    return { route, p: best, dist: Math.sqrt(bd) };
  }
}
