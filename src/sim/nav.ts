import type { Arena, Block, Kind } from './arena';
import { BOX, shut, slotsOf, waysAt, type Slot } from './cranes';
import { clamp } from './noise';
import { buildCliffs, underCliff } from './cliffs';
import type { Track } from './track';

/** The size of one square, in metres. A bridge is three or four of them wide. */
const CELL = 2.5;
const KINDS: Kind[] = ['open', 'lava', 'wall', 'bridge', 'cave', 'flood', 'gap', 'ramp', 'ice'];
/** Places that lead from one shore to the other. */
const ACROSS: Kind[] = ['bridge', 'cave', 'flood', 'gap'];
/** How wide a shore can be, in metres. */
const SHORE = 12.5;
/** How many fields for places other than the bases are kept, and how many where the ways change, because then there are several times as many. Each takes about 130 kB. */
const KEPT = { usual: 140, changing: 40 };
/** The places that fields lead to are this far apart. */
const NEAR = 10;

/** Whether a place is under or on a block, or less than a metre beside it. */
function inside(b: Block, x: number, z: number): boolean {
  const [s, c] = [Math.sin(b.yaw), Math.cos(b.yaw)];
  const [dx, dz] = [x - b.x, z - b.z];
  return Math.abs(dx * c - dz * s) < b.size[0] + 1 && Math.abs(dx * s + dz * c) < b.size[2] + 1;
}

export type Field = Float32Array;

/**
 * Both halves of an arena are the same after half a turn, so whatever is as good in two directions has to be decided the
 * same way round in both. This is -1 on one half and 1 on the other. Without it, one team gets the worse ways.
 */
const half = (x: number, z: number): 1 | -1 => (x < 0 || (x === 0 && z < 0) ? -1 : 1);

/** Which way to go on an arena. It knows the ground and nothing that changes with time, so all races on the arena share it. */
export class Nav {
  private readonly w: number;
  private readonly h: number;
  private readonly kinds: Uint8Array;
  /** How far each square is from lava and from walls, in metres. */
  private readonly room: Float32Array;
  private readonly cost: Float32Array;
  /** The number of the crossing that a square belongs to, or -1. */
  private readonly gate: Int8Array;
  private readonly fixed = new Map<string, Field>();
  private readonly kept = new Map<string, Field>();
  /** The ways to places that somebody has asked to keep for good. */
  private readonly learnt = new Map<string, Field>();
  /** Ramps, vents and steep slopes, which bots leave to people. */
  private readonly rough: Uint8Array;
  /** Squares that can be reached from a base: 1 where somebody can stand, and 2 where a flag can lie as well, clear of a shore that slopes into the lava. */
  private readonly sound: Uint8Array;

  /** Half of the size of the land, along X and Z. */
  readonly reach: [x: number, z: number];

  constructor(track: Track, private readonly arena: Arena) {
    const { halfX, halfZ } = track.world;
    this.reach = [halfX, halfZ];
    this.w = Math.ceil((halfX * 2) / CELL);
    this.h = Math.ceil((halfZ * 2) / CELL);
    const n = this.w * this.h;
    const cliffs = buildCliffs(track);
    this.kinds = new Uint8Array(n);
    this.room = new Float32Array(n);
    this.cost = new Float32Array(n);
    this.rough = new Uint8Array(n);
    this.gate = new Int8Array(n).fill(-1);
    for (let c = 0; c < n; c++) {
      const [x, z] = this.middle(c);
      const there = arena.kind(x, z);
      // An iron ramp on open ground is not on anybody's way, and hard to get out of from the side.
      let kind = there === 'open' && arena.blocks.some((b) => b.look === 'ramp' && inside(b, x, z)) ? 'wall' : there;
      if (kind === 'open' && cliffs.some((q) => underCliff(q, x, z, 1))) kind = 'wall';
      // A pool that lies beside a jump is not a part of it.
      if (kind === 'gap' && !arena.crossings.some((q) => q.jump && Math.hypot(q.x - x, q.z - z) < 24)) kind = 'lava';
      // There is room enough to go round thin ice, so bots never drive on it.
      if (kind === 'flood' && arena.holes) kind = 'lava';
      this.kinds[c] = KINDS.indexOf(kind);
      this.room[c] = kind === 'lava' || kind === 'wall' ? 0 : 99;
      if (kind === 'ice') this.gate[c] = arena.crossings.findIndex((q) => !q.jump && !q.downhill);
      if (arena.gate && kind === 'open') this.gate[c] = arena.gate(x, z);
      if (!ACROSS.includes(kind)) continue;
      // The end of a long way across can be closer to a jump than to its own middle.
      const far = arena.crossings.map((q) => (!!q.jump === (kind === 'gap') ? Math.hypot(q.x - x, q.z - z) : Infinity));
      this.gate[c] = far.indexOf(Math.min(...far));
    }
    const steepAt = (x: number, z: number): number => Math.hypot(track.heightAt(x + 2, z) - track.heightAt(x - 2, z), track.heightAt(x, z + 2) - track.heightAt(x, z - 2)) / 4;
    // A shore that falls away towards the lava is as good as lava, but not where a way across begins.
    const nearest = (c: number, is: (k: Kind) => boolean): number => {
      const [x, z] = this.middle(c);
      let least = Infinity;
      for (let u = -SHORE; u <= SHORE; u += CELL) for (let v = -SHORE; v <= SHORE; v += CELL) if (Math.hypot(u, v) < Math.min(least, SHORE) && is(this.kindAt(x + u, z + v))) least = Math.hypot(u, v);
      return least;
    };
    const shore: number[] = [];
    for (let c = 0; c < n; c++) {
      if (KINDS[this.kinds[c]] !== 'open' || steepAt(...this.middle(c)) < 0.3) continue;
      if (nearest(c, (k) => k === 'lava' || k === 'gap') < nearest(c, (k) => k === 'ramp' || (k !== 'gap' && ACROSS.includes(k)))) shore.push(c);
    }
    for (const c of shore) {
      this.kinds[c] = KINDS.indexOf('lava');
      this.room[c] = 0;
    }
    this.spread();
    for (let c = 0; c < n; c++) {
      if (!this.room[c]) continue;
      const [x, z] = this.middle(c);
      const steep = steepAt(x, z);
      const room = this.room[c];
      const kind = KINDS[this.kinds[c]];
      const bumpy = (kind === 'ramp' || kind === 'gap' ? 0 : clamp((steep - 0.25) * 10, 0, 4))
        + (arena.vents.some((v) => Math.hypot(v.x - x, v.z - z) < v.radius + 2) ? 6 : 0)
        + (arena.ramps.some((q) => {
          const [dx, dz] = [x - q.x, z - q.z];
          const along = dx * Math.cos(q.yaw) - dz * Math.sin(q.yaw);
          return along > -1 && along < q.long + 8 && Math.abs(dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw)) < q.half + 3;
        }) ? 4 : 0);
      this.rough[c] = bumpy > 2 ? 1 : 0;
      this.cost[c] = 1 + bumpy + (room < 2.6 ? 9 : room < 4 ? 3 : room < 6 ? 1.2 : room < 10 ? 0.4 : 0) + (kind === 'gap' ? 3 : 0);
    }
    this.sound = new Uint8Array(n);
    const from = this.field(arena.bases[0].x, arena.bases[0].z);
    for (let c = 0; c < n; c++) {
      const kind = KINDS[this.kinds[c]];
      if (from[c] === Infinity || this.room[c] <= 3 || ['gap', 'ramp', 'flood'].includes(kind)) continue;
      this.sound[c] = kind === 'open' && (this.room[c] < 7 || this.rough[c]) ? 1 : 2;
    }
  }

  private middle(c: number): [number, number] {
    return [((c % this.w) + 0.5 - this.w / 2) * CELL, (Math.floor(c / this.w) + 0.5 - this.h / 2) * CELL];
  }

  /** The square that a place lies in. On the line between two of them it is the one further from the middle of the arena along X, and its twin on the other half. */
  private cell(x: number, z: number): number {
    const s = half(x, z);
    const i = clamp(Math.floor((x * s) / CELL + this.w / 2), 0, this.w - 1);
    const c = clamp(Math.floor((z * s) / CELL + this.h / 2), 0, this.h - 1) * this.w + i;
    return s > 0 ? c : this.w * this.h - 1 - c;
  }

  /** Works out how far every square is from the nearest one that is closed, in two sweeps. */
  private spread(): void {
    const { w, h, room } = this;
    for (const way of [1, -1]) {
      for (let k = 0; k < w * h; k++) {
        const c = way > 0 ? k : w * h - 1 - k;
        const [i, j] = [c % w, Math.floor(c / w)];
        for (const [a, b, far] of [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.41], [1, -1, 1.41]]) {
          const [u, v] = [i + a * way, j + b * way];
          if (u >= 0 && v >= 0 && u < w && v < h) room[c] = Math.min(room[c], room[v * w + u] + far * CELL);
        }
      }
    }
  }

  kindAt(x: number, z: number): Kind {
    return KINDS[this.kinds[this.cell(x, z)]];
  }

  /** The number of the crossing that a place belongs to, or -1. */
  gateAt(x: number, z: number): number {
    return this.gate[this.cell(x, z)];
  }

  /** How far a place is from lava and from walls, in metres. */
  roomAt(x: number, z: number): number {
    return this.room[this.cell(x, z)];
  }

  costAt(way: Field, x: number, z: number): number {
    return way[this.cell(x, z)];
  }

  /** The nearest place that can be reached and where somebody can stand, or where a flag can lie. */
  nearest(x: number, z: number, flag = false): [number, number] {
    const at = this.cell(x, z);
    const want = flag ? 2 : 1;
    if (this.sound[at] >= want) return [x, z];
    let [best, least] = [at, Infinity];
    const [i, j] = [at % this.w, Math.floor(at / this.w)];
    const s = half(x, z);
    for (let r = 1; r < Math.max(this.w, this.h) && r * CELL < least + CELL; r++) {
      for (let b = -r; b <= r; b++) {
        for (let a = -r; a <= r; a += Math.abs(b) === r ? 1 : 2 * r) {
          const [u, v] = [i + a * s, j + b * s];
          if (u < 0 || v < 0 || u >= this.w || v >= this.h || this.sound[v * this.w + u] < want) continue;
          const [p, q] = this.middle(v * this.w + u);
          const far = Math.hypot(p - x, q - z);
          if (far < least) [best, least] = [v * this.w + u, far];
        }
      }
    }
    return this.middle(best);
  }

  /** The way home for a team, over one crossing or over any of them (-1). `dry` leaves out the paths that flood. */
  home(team: number, only: number, dry: boolean): Field {
    const key = `${team},${only},${dry}`;
    let way = this.fixed.get(key);
    if (!way) this.fixed.set(key, (way = this.field(this.arena.bases[team].x, this.arena.bases[team].z, only, dry)));
    return way;
  }

  private about(x: number, z: number, dry: boolean): { key: string; make: () => Field } {
    const s = half(x, z);
    const [p, q] = this.nearest(s * Math.round((s * x) / NEAR) * NEAR, s * Math.round((s * z) / NEAR) * NEAR);
    // Where nothing floods, there is only one way.
    dry &&= this.arena.floods.length > 0;
    return { key: `${this.cell(p, q)},${dry}`, make: () => this.field(p, q, -1, dry) };
  }

  /** Keeps the way to a place for good. Only a few places are worth that, because it takes memory. It is false when the way was known already. */
  learn(x: number, z: number, dry: boolean): boolean {
    const { key, make } = this.about(x, z, dry);
    if (this.learnt.has(key)) return false;
    this.learnt.set(key, this.kept.get(key) ?? make());
    return true;
  }

  /** The way to about this place. */
  to(x: number, z: number, dry: boolean): Field {
    const { key, make } = this.about(x, z, dry);
    const known = this.learnt.get(key);
    if (known) return known;
    const way = this.kept.get(key) ?? make();
    // The ones that nobody has asked for in a long time go first.
    this.kept.delete(key);
    this.kept.set(key, way);
    if (this.kept.size > (this.arena.cranes ? KEPT.changing : KEPT.usual)) this.kept.delete(this.kept.keys().next().value!);
    return way;
  }

  /** What it costs to get to a place from every square, in squares of open ground. It runs a few times a second and looks at every square, so it makes no small lists on the way. */
  private field(x: number, z: number, only = -1, dry = false): Field {
    const { w, h, cost, gate, kinds } = this;
    const flood = KINDS.indexOf('flood');
    const out = new Float32Array(w * h).fill(Infinity);
    const lists: number[][] = [];
    const start = this.cell(x, z);
    out[start] = 0;
    lists[0] = [start];
    for (let b = 0; b < lists.length; b++) {
      const list = lists[b];
      if (!list) continue;
      for (const c of list) {
        // It has been reached in a cheaper way since.
        if (Math.floor(out[c] * 2) < b) continue;
        const i = c % w;
        const j = Math.floor(c / w);
        for (let q = -1; q <= 1; q++) {
          for (let p = -1; p <= 1; p++) {
            const u = i + p;
            const v = j + q;
            if ((!p && !q) || u < 0 || v < 0 || u >= w || v >= h) continue;
            const e = v * w + u;
            if (!cost[e] || (only >= 0 && gate[e] >= 0 && gate[e] !== only) || (dry && kinds[e] === flood)) continue;
            // Nobody cuts the corner of a wall.
            if (p && q && (!cost[j * w + u] || !cost[v * w + i])) continue;
            // It counts as exactly as the numbers are kept, or the order of the squares would show in the result.
            const far = Math.fround(out[c] + cost[e] * (p && q ? 1.414 : 1));
            if (far >= out[e]) continue;
            out[e] = far;
            (lists[Math.floor(far * 2)] ??= []).push(e);
          }
        }
      }
    }
    return out;
  }

  /** The way from here down a field, as places about `CELL` apart. */
  path(way: Field, x: number, z: number, metres: number): [number, number][] {
    const { w, h } = this;
    let c = this.cell(x, z);
    if (way[c] === Infinity) {
      const [i, j] = [c % w, Math.floor(c / w)];
      let least = Infinity;
      const s = half(x, z);
      for (let q = -4; q <= 4; q++) {
        for (let p = -4; p <= 4; p++) {
          const [u, v] = [i + p * s, j + q * s];
          if (u < 0 || v < 0 || u >= w || v >= h || way[v * w + u] === Infinity || Math.hypot(p, q) >= least) continue;
          least = Math.hypot(p, q);
          c = v * w + u;
        }
      }
      if (least === Infinity) return [];
    }
    const out = [this.middle(c)];
    for (let far = 0; far < metres;) {
      const [i, j] = [c % w, Math.floor(c / w)];
      let [best, drop, long] = [c, 0, 0];
      const s = c * 2 < w * h ? 1 : -1;
      for (let b = -1; b <= 1; b++) {
        for (let a = -1; a <= 1; a++) {
          const [p, q] = [a * s, b * s];
          const [u, v] = [i + p, j + q];
          if (u < 0 || v < 0 || u >= w || v >= h) continue;
          const e = v * w + u;
          if (p && q && (!this.cost[j * w + u] || !this.cost[v * w + i])) continue;
          const l = p && q ? 1.414 : 1;
          if ((way[c] - way[e]) / l > drop) [best, drop, long] = [e, (way[c] - way[e]) / l, l];
        }
      }
      if (best === c) break;
      c = best;
      far += long * CELL;
      out.push(this.middle(c));
    }
    return out;
  }

  /** Whether somebody can stand here and drive to the rest of the arena. */
  good(x: number, z: number): boolean {
    return this.sound[this.cell(x, z)] > 0;
  }

  roughAt(x: number, z: number): boolean {
    return !!this.rough[this.cell(x, z)];
  }

  /** Whether the straight line between two places keeps at least `room` metres away from lava and walls, and off rough ground if they want that. */
  clear(x: number, z: number, u: number, v: number, room: number, smooth = false): boolean {
    const n = Math.ceil(Math.hypot(u - x, v - z) / 2);
    for (let i = 1; i <= n; i++) {
      const c = this.cell(x + ((u - x) * i) / n, z + ((v - z) * i) / n);
      if (this.room[c] < room || KINDS[this.kinds[c]] === 'gap' || (smooth && this.rough[c])) return false;
    }
    return true;
  }
}

/** The same arena with a container in each of these places. */
function closed(arena: Arena, slots: Slot[]): Arena {
  const blocks = slots.map((s): Block => ({ x: s.x, z: s.z, y: 0, yaw: s.turned ? Math.PI / 2 : 0, size: [BOX.long, BOX.high, BOX.wide], look: 'box' }));
  return { ...arena, kind: (x, z) => (blocks.some((b) => inside(b, x, z)) ? 'wall' : arena.kind(x, z)) };
}

/** All the ways over an arena. Where cranes move containers, they change with the time. */
export class Ways {
  /** One for each number that `waysAt` gives, or a single one. */
  readonly list: readonly Nav[];
  /** With every place closed that is ever closed. Whatever is open here is always open. */
  readonly sure: Nav;

  constructor(track: Track, private readonly arena: Arena) {
    const { cranes } = arena;
    this.sure = new Nav(track, cranes ? closed(arena, slotsOf(cranes)) : arena);
    this.list = cranes ? Array.from({ length: cranes.steps * 2 }, (_, i) => new Nav(track, closed(arena, shut(cranes, i)))) : [this.sure];
  }

  at(time: number): Nav {
    const { cranes } = this.arena;
    return cranes ? this.list[waysAt(cranes, time)] : this.sure;
  }
}

const cache = new WeakMap<Arena, Ways>();
export function waysOf(track: Track): Ways {
  const arena = track.map.arena!;
  let ways = cache.get(arena);
  if (!ways) cache.set(arena, (ways = new Ways(track, arena)));
  return ways;
}
/** The ways that are always there. */
export const navOf = (track: Track): Nav => waysOf(track).sure;
