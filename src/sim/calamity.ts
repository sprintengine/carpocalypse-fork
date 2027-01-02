import type RAPIER from '@dimforge/rapier3d-compat';
import { rollAt, WHEEL, wheelTimes } from './bigwheel';
import { canyon } from './maps/canyon';
import { carnival } from './maps/carnival';
import { cauldron } from './maps/cauldron';
import { jungle } from './maps/jungle';
import type { MapData } from './maps/map';
import { killard } from './maps/killard';
import { killardloop } from './maps/killardloop';
import { runaway } from './maps/runaway';
import { snowpark } from './maps/snowpark';
import { stormcoast } from './maps/stormcoast';
import { clamp, lerp, rng, smoothstep } from './noise';
import { racing } from './out';
import { buildProps, type Prop } from './props';
import type { Race, Racer } from './race';
import { TRAIN } from './railway';
import type { Route, Sample, Track } from './track';
import { add, dot, fromUp, len, mul, norm, sub, v3, type V3 } from './vec';
import { G_WORLD, GRAVITY } from './vehicle';

/**
 * The one big thing that happens in a race. The leader sets it off near the end, and it comes down on the road just ahead
 * of them. Everything here can be moved to another road: a place is only a point beside or on it.
 */
export type Place =
  /** `from` is how far beside the road the boulder waits, to the right when it is positive. `run` is how far it then rolls along the road, towards those who come. `gone` is how far beyond the road it breaks up. */
  | { kind: 'boulder'; x: number; z: number; from: number; run: number; gone: number }
  /** The giant tree that stands nearest to here falls across the road. */
  | { kind: 'tree'; x: number; z: number }
  /** It comes down the slope and crosses every road there. */
  | { kind: 'avalanche'; x: number; z: number }
  /** The lump of lava lands here. */
  | { kind: 'ember'; x: number; z: number }
  /** The big wheel rolls down the road. Where it goes is in `bigwheel.ts`. */
  | { kind: 'wheel' }
  /** The train jumps the rails. All about it is in `railway.ts`. */
  | { kind: 'train' };

/** Each race on a map has its calamity at one of these places. A map that is not here has none. */
const PLACES = new Map<MapData, Place[]>([
  [canyon, [
    { kind: 'boulder', x: -278, z: 139, from: 56, run: 44, gone: 30 },
    { kind: 'boulder', x: 331, z: -34, from: 19, run: 60, gone: 34 },
    { kind: 'boulder', x: -178, z: 193, from: 60, run: 40, gone: 30 },
  ]],
  [jungle, [{ kind: 'tree', x: 14, z: 185 }, { kind: 'tree', x: 134, z: -177 }, { kind: 'tree', x: -160, z: 158 }]],
  [snowpark, [{ kind: 'avalanche', x: -31, z: 77 }, { kind: 'avalanche', x: 224, z: 165 }, { kind: 'avalanche', x: 304, z: 330 }]],
  // It comes off the cliffs onto the coast road, where that is wide enough to pass it and no ship, cave or bridge is in its way.
  [stormcoast, [
    { kind: 'boulder', x: 812, z: 139, from: -50, run: 40, gone: 26 },
    { kind: 'boulder', x: -55, z: -176, from: -56, run: 40, gone: 26 },
    { kind: 'boulder', x: 869, z: -31, from: -44, run: 40, gone: 26 },
  ]],
  // Boulders that the ice left in the clay: on the shore of the island, on the rocks across the sound, and on the way over the headland.
  [killard, [
    { kind: 'boulder', x: -287, z: 914, from: 40, run: 40, gone: 26 },
    { kind: 'boulder', x: -700, z: 724, from: -40, run: 40, gone: 26 },
    { kind: 'boulder', x: -30, z: -480, from: 40, run: 40, gone: 26 },
  ]],
  // Above the shingle at Mill Quarter, where the grass comes down to the shore, and in the field behind the farm.
  [killardloop, [
    { kind: 'boulder', x: -160, z: -694, from: 40, run: 40, gone: 26 },
    { kind: 'boulder', x: 432, z: -434, from: 40, run: 40, gone: 26 },
    { kind: 'boulder', x: -257, z: -203, from: -40, run: 40, gone: 26 },
  ]],
  [carnival, [{ kind: 'wheel' }]],
  [runaway, [{ kind: 'train' }]],
  [cauldron, [{ kind: 'ember', x: -104, z: 309 }, { kind: 'ember', x: 270, z: -246 }, { kind: 'ember', x: -207, z: -267 }]],
]);

/** As near as this to the middle of the road a boulder leaves the same room on both sides, in metres. */
const NEITHER = 2;
/** So many seconds before they meet it they make up their mind. */
const SURE = 0.9;
/** How much room bots leave beside one in a realistic car, which slides a little. */
const ROOMY = 3;

/** How hard somebody in a realistic car speeds up who drives on flat out, in m/s², and how much faster than the road says they take a bend. */
export const FLAT_OUT = [4.5, 1.2] as const;

/** What can hit somebody: everything that is nearer than `r` to the line from `a` to `b`. */
export interface Body { a: V3; b: V3; r: number }

/** How one calamity goes, as a plain function of the seconds since it began. So everybody who knows when it began sees the same. */
interface Plan {
  /** Where it is, or null when there is nothing to hit. */
  at: (t: number) => Body | null;
  /** Where on the lap the leader should be, and when, to be caught by it. An avalanche reaches one road after another. */
  meets: (route: Route) => { s: number; t: number };
  /** From when to when the road is closed for bots, and how much room they leave. Without it they drive round the thing. */
  shut?: (route: Route) => { from: number; to: number; room: number };
  /** When it is all over. */
  end: number;
}
export type Boulder = Plan & { kind: 'boulder'; r: number; /** When it breaks up. */ breaks: number };
export type Tree = Plan & { kind: 'tree'; prop: Prop; hit: number; /** The way that it falls. */ way: V3; angle: (t: number) => number; sunk: (t: number) => number };
export type Avalanche = Plan & { kind: 'avalanche'; way: V3; wide: number; /** How far it has come, and the height of the snow below it. */ from: V3; far: (t: number) => number; long: number };
export type Ember = Plan & { kind: 'ember'; from: V3; to: V3; r: number; leaves: number; hit: number; cools: number };
/** The big wheel. `at` gives the line through it at the height of a car, which is much shorter than the wheel is high. */
export type Wheel = Plan & { kind: 'wheel'; /** When it gets to the road. */ joins: number };

/** The train of the map. It begins with the last lap, and the train jumps the rails the next time that it gets to the first crossing. `railway.ts` decides whom it hits. */
export type Derailing = Plan & { kind: 'train' };

/** Bots stay so many metres behind the big wheel if they would only get past it on the last metres before it leaves the road. */
const NEAR = { gap: 14, end: 30 };
/** Something counts as fast from this speed on, in metres per second. Whoever drives slower into a tree that lies there only stops. */
const FAST = 8;
/** How fast the big wheel pushes aside whoever only touches it. */
const BRUSH = 4;
/** How long after somebody is put back on the road nothing may hit them there. */
const CLEAR = 2.5;
const RIGHT = (p: Sample): V3 => v3(-p.tz, 0, p.tx);
const ONWARDS = (p: Sample): V3 => v3(p.tx, 0, p.tz);
/** A list of values, one for each step of the race, as a smooth function of time. */
const over = (list: number[]) => (t: number): number => {
  const i = clamp(t * 60, 0, list.length - 1);
  return lerp(list[Math.floor(i)], list[Math.ceil(i)], i % 1);
};

/** The piece of road that is nearest to a place. */
function roadAt(track: Track, x: number, z: number): { route: Route; p: Sample } {
  let [route, p, least] = [track.main, track.main.samples[0], Infinity];
  for (const r of track.routes) for (const q of r.samples) {
    const d = q.solid ? Math.hypot(q.x - x, q.z - z) : Infinity;
    if (d < least) [route, p, least] = [r, q, d];
  }
  return { route, p };
}
const further = (track: Track, route: Route, s: number, d: number): Sample => (track.net ? track.ahead(route, s, d, []) : track.sampleAt(route, s + d));

function boulder(track: Track, at: Place & { kind: 'boulder' }): Boulder {
  const { route, p } = roadAt(track, at.x, at.z);
  const r = 6.2;
  const side = Math.sign(at.from);
  // It comes down slantwise, rolls along the road and leaves it on the other side.
  const slant = Math.min(34, Math.abs(at.from) * 0.5);
  const beside = (d: number, lane: number): V3 => {
    const q = further(track, route, p.s, d);
    return add(v3(q.x, 0, q.z), mul(RIGHT(q), lane));
  };
  const path = [add(beside(0, at.from), mul(ONWARDS(p), slant)), beside(0, side * (p.half - 3))];
  for (let d = 12; d < at.run; d += 12) path.push(beside(-d, -side * (2.6 + Math.sin(d * 0.12) * 1.6)));
  path.push(beside(-at.run - 10, -side * (p.half - 1)), beside(-at.run - 14 - at.gone * 0.4, -side * (p.half + at.gone)));
  // Rounds off the corners.
  let line = path;
  for (let k = 0; k < 3; k++) line = [line[0], ...line.slice(1).flatMap((b, i) => [add(mul(line[i], 0.7), mul(b, 0.3)), add(mul(line[i], 0.3), mul(b, 0.7))]), line[line.length - 1]];
  const [xs, ys, zs]: number[][] = [[], [], []];
  const STARTS = 1.1;
  let [i, on, speed, fall] = [0, 0, 0, 0];
  const pos = { ...line[0], y: track.heightAt(line[0].x, line[0].z) + r * 0.9 };
  const catches = Math.min(24, at.run);
  let [met, last, t] = [0, 0, 0];
  for (; t < 14 && i < line.length - 1; t += 1 / 60) {
    if (t > STARTS) {
      // It has to get over the edge first, and then it does not stop any more.
      speed = Math.min(20, speed + (speed < 6 ? 6 : 11) / 60);
      let step = speed / 60;
      while (i < line.length - 1) {
        const l = len(sub(line[i + 1], line[i])) - on;
        if (step < l) {
          on += step;
          break;
        }
        step -= l;
        i++;
        on = 0;
      }
      const to = line[Math.min(i + 1, line.length - 1)];
      const flat = add(line[i], mul(norm(sub(to, line[i])), on));
      [pos.x, pos.z] = [flat.x, flat.z];
      fall -= (GRAVITY * 1.5) / 60;
      const floor = track.heightAt(pos.x, pos.z) + r * 0.93;
      const old = pos.y;
      pos.y += fall / 60;
      if (pos.y < floor) {
        pos.y = floor;
        const rise = (floor - old) * 60;
        fall = fall < -7 ? -fall * 0.16 : clamp(rise, -12, 6);
      }
    } else pos.x += Math.sin(t * 46) * 0.012 * smoothstep(0, 0.5, t);
    xs.push(pos.x);
    ys.push(pos.y);
    zs.push(pos.z);
    // This is where it meets the leader: a little way along the road, once it is down.
    const near = beside(-catches, 0);
    if (!met && t > STARTS && len(sub(v3(pos.x, 0, pos.z), near)) < 9) [met, last] = [t, p.s - catches];
  }
  const [x, y, z] = [xs, ys, zs].map(over);
  return {
    kind: 'boulder', r, breaks: t, end: t + 3,
    at: (now) => {
      if (now > t) return null;
      const a = v3(x(now), y(now), z(now));
      return { a, b: a, r };
    },
    meets: () => ({ s: last, t: met }),
  };
}

/** How high up the trunk begins that can hit somebody, and where the tree ends, as parts of its size. */
const TRUNK = { low: 5, high: 50, thick: 1.75 };
function tree(track: Track, at: Place & { kind: 'tree' }): Tree {
  const prop = buildProps(track).filter((q) => q.kind === 'giant').reduce((a, b) => (Math.hypot(b.x - at.x, b.z - at.z) < Math.hypot(a.x - at.x, a.z - at.z) ? b : a));
  const { route, p } = roadAt(track, prop.x, prop.z);
  const lane = (prop.z - p.z) * p.tx - (prop.x - p.x) * p.tz;
  const way = mul(RIGHT(p), -Math.sign(lane));
  const foot = v3(prop.x, prop.y, prop.z);
  const r = TRUNK.thick * prop.scale;
  // It comes to rest on the road, so that nobody fits under it. The bank gives way.
  let rest = Math.PI * 0.6;
  for (let d = Math.abs(lane) - p.half * 0.5; d < Math.abs(lane) + p.half + 2; d += 1.5) {
    const y = track.floorAt(foot.x + way.x * d, p.y + 1, foot.z + way.z * d) + r * 0.6 - foot.y;
    rest = Math.min(rest, Math.PI / 2 - Math.atan2(y, d));
  }
  // It leans slowly, with the roots cracking one after another, and then nothing holds it any more.
  const list: number[] = [];
  let [angle, turn, hit] = [0, 0, 0];
  const SLOW = 1.9;
  for (let t = 0; t < 12 && (!hit || t < hit + 1); t += 1 / 60) {
    if (t < SLOW) angle = 0.13 * smoothstep(0, 1, t / SLOW) + 0.012 * Math.sin(t * 21) * smoothstep(0, 0.3, t) * (1 - t / SLOW);
    else {
      turn += (Math.sin(angle) * 2) / 60;
      angle += turn / 60;
      if (angle > rest) {
        hit ||= t;
        angle = rest;
        turn = turn > 0.2 ? -turn * 0.12 : 0;
      }
    }
    list.push(angle);
  }
  const lies = hit + 2.3;
  const angleAt = over(list);
  const sunk = (t: number): number => 6.5 * prop.scale * smoothstep(0, 1, (t - lies) / 2.4) ** 1.2;
  // From then on it is so deep in the mud that everybody can drive over it.
  const gone = lies + 1;
  const s = p.s;
  return {
    kind: 'tree', prop, hit, way, angle: angleAt, sunk, end: lies + 2.6,
    at: (t) => {
      if (t < 0 || t > gone) return null;
      const a = angleAt(t);
      const up = add(mul(way, Math.sin(a)), v3(0, Math.cos(a), 0));
      const low = add(foot, v3(0, -sunk(t), 0));
      return { a: add(low, mul(up, TRUNK.low * prop.scale)), b: add(low, mul(up, TRUNK.high * prop.scale)), r };
    },
    meets: () => ({ s: further(track, route, s, -24).s, t: hit }),
    shut: () => ({ from: hit, to: gone, room: r + 5 }),
  };
}

function avalanche(track: Track, at: Place & { kind: 'avalanche' }): Avalanche {
  const { p } = roadAt(track, at.x, at.z);
  const [mid, along] = [v3(at.x, 0, at.z), ONWARDS(p)];
  let way = RIGHT(p);
  const high = (d: number): number => track.heightAt(mid.x + way.x * d, mid.z + way.z * d);
  if (high(45) + high(60) > high(-45) + high(-60)) way = mul(way, -1);
  // Every road that it crosses, and how far down the slope that is.
  const roads = new Map<Route, { q: Sample; d: number }>();
  for (const r of track.routes) {
    for (const q of r.samples) {
      const to = sub(v3(q.x, 0, q.z), mid);
      const old = roads.get(r);
      if (Math.abs(dot(to, way)) > 62 || Math.abs(q.s - p.s) > 200 || Math.abs(dot(to, along)) > 3) continue;
      if (!old || Math.abs(dot(to, along)) < Math.abs(dot(sub(v3(old.q.x, 0, old.q.z), mid), along))) roads.set(r, { q, d: dot(to, way) });
    }
  }
  const all = [...roads.values()].map((e) => e.d);
  const wide = 20;
  const from = Math.min(...all) - p.half - 34;
  const long = Math.max(...all) + p.half + 26 - from;
  const start = add(mid, mul(way, from));
  const list: number[] = [];
  let [far, speed] = [0, 0];
  const STARTS = 2.4;
  for (let t = 0; far < long; t += 1 / 60) {
    if (t > STARTS) speed = Math.min(25, speed + 14 / 60);
    far += speed / 60;
    list.push(far);
  }
  const farAt = over(list);
  const stops = list.length / 60;
  const r = 7;
  const reaches = (d: number): number => list.findIndex((f) => f > d - from) / 60;
  const roadOf = (route: Route): { q: Sample; d: number } => roads.get(route) ?? [...roads.values()].reduce((a, b) => (a.d < b.d ? a : b));
  const height = (q: V3): V3 => v3(q.x, track.heightAt(q.x, q.z) + 2.5, q.z);
  return {
    kind: 'avalanche', way, wide, from: start, far: farAt, long, end: stops + 2.5,
    at: (t) => {
      if (t < STARTS || t > stops) return null;
      const m = add(start, mul(way, farAt(t)));
      return { a: height(add(m, mul(along, -wide + r))), b: height(add(m, mul(along, wide - r))), r: r * smoothstep(STARTS, STARTS + 0.6, t) };
    },
    meets: (route) => {
      const { q, d } = roadOf(route);
      return { s: q.s, t: reaches(d) };
    },
    shut: (route) => {
      const { q, d } = roadOf(route);
      return { from: reaches(d - q.half - r), to: reaches(d + q.half + r), room: wide + 5 };
    },
  };
}

function ember(track: Track, at: Place & { kind: 'ember' }): Ember {
  const { route, p } = roadAt(track, at.x, at.z);
  const r = 3;
  const to = v3(p.x, track.floorAt(p.x, p.y + 1, p.z) + r * 0.6, p.z);
  // It rises out of the lava ahead of whoever comes, so that they see it all the way.
  const inside = norm(v3(-p.x, 0, -p.z));
  const from = add(add(v3(p.x, 0, p.z), mul(inside, 95)), mul(ONWARDS(p), 62));
  from.y = track.lavaAt(from.x, from.z) - 4;
  const [leaves, flies] = [1.1, 3.5];
  const hit = leaves + flies;
  const cools = hit + 2.6;
  const up = (to.y - from.y + (GRAVITY * flies * flies) / 2) / flies;
  return {
    kind: 'ember', from, to, r, leaves, hit, cools, end: cools + 2.5,
    at: (t) => {
      if (t < leaves || t > cools) return null;
      const f = Math.min(flies, t - leaves);
      const a = t < hit ? v3(lerp(from.x, to.x, f / flies), from.y + up * f - (GRAVITY * f * f) / 2, lerp(from.z, to.z, f / flies)) : to;
      // The blow reaches further than the lump itself.
      return { a, b: a, r: t > hit && t < hit + 0.25 ? 7.5 : r };
    },
    meets: () => ({ s: further(track, route, p.s, -7).s, t: hit }),
    shut: () => ({ from: hit, to: hit + 0.3, room: 9 }),
  };
}

/** Whoever leads gets to the road this long after the wheel, so that it rolls ahead of them. */
const LATE = 3.6;
/** How far it reaches forwards and backwards at a height above the ground. */
const reachAt = (high: number): number => Math.sqrt(Math.max(0, WHEEL.r ** 2 - (WHEEL.r - high) ** 2));
function wheel(track: Track): Wheel {
  const { joins, ends } = wheelTimes();
  return {
    kind: 'wheel', joins, end: ends,
    at: (t) => {
      const p = rollAt(t);
      if (!p || p.sunk) return null;
      const high = 1.6;
      const [mid, half] = [v3(p.x, track.heightAt(p.x, p.z) + high, p.z), v3(Math.cos(p.way) * reachAt(high), 0, Math.sin(p.way) * reachAt(high))];
      return { a: sub(mid, half), b: add(mid, half), r: WHEEL.wide / 2 };
    },
    meets: () => ({ s: WHEEL.joins, t: joins + LATE }),
  };
}

/** For so long after it jumped the rails, people have enough to look at. */
const SETTLES = 12;
/** The train is there all the time, and only leaves the rails. When it does follows from when somebody began the last lap. */
function train(race: Race): Derailing {
  const from = (): number => race.calamity?.since ?? race.time;
  const { times, rail } = race.railway!;
  return {
    kind: 'train',
    at: (t) => {
      const jumps = times.jumps(from());
      if (t < jumps - from()) return null;
      const c = times.cars(Math.max(jumps, from() + t), jumps)[0];
      const [half, y] = [TRAIN.long / 2 - TRAIN.wide / 2, c.y + TRAIN.high / 2];
      return { a: v3(c.x - c.tx * half, y, c.z - c.tz * half), b: v3(c.x + c.tx * half, y, c.z + c.tz * half), r: TRAIN.wide / 2 };
    },
    meets: () => ({ s: rail.crossings[0].s, t: times.jumps(from()) - from() }),
    get end() {
      return times.jumps(from()) - from() + SETTLES;
    },
  };
}

const BUILD = { boulder, tree, avalanche, ember, wheel, train: (_: Track, __: Place, race: Race) => train(race) };

/** The point of a body that is nearest to a place. */
function nearest({ a, b }: Body, p: V3): V3 {
  const line = sub(b, a);
  const l = dot(line, line);
  return l ? add(a, mul(line, clamp(dot(sub(p, a), line) / l, 0, 1))) : a;
}

/** So many seconds before the train jumps the rails, nothing else big may begin. */
const EARLY = 12;

export class Calamity {
  readonly plan: Boulder | Tree | Avalanche | Ember | Wheel | Derailing;
  /** When it began, in the time of the race. With friends the server says it. */
  since: number | null = null;
  /** Everybody that this computer has seen being hit. */
  readonly hits = new Set<number>();
  private readonly salt: number;
  /** On which side each bot passes a boulder. They decide once, because whoever changes their mind meets it in the middle. */
  private readonly sides: Record<number, number> = {};
  private block: RAPIER.Collider | null = null;
  /** The tree still stands at its old place. */
  private stands = true;

  private constructor(private readonly R: typeof RAPIER, private readonly race: Race, places: Place[], seed: number) {
    // It has random numbers of its own, so that the bots of a race stay as they are.
    const r = rng(seed ^ 0x2b7e15);
    const place = places[Math.floor(r() * places.length)];
    this.plan = (BUILD[place.kind] as (track: Track, at: Place, race: Race) => Calamity['plan'])(race.track, place, race);
    this.salt = Math.floor(r() * 1000);
  }

  static of(R: typeof RAPIER, race: Race, seed: number): Calamity | null {
    const places = PLACES.get(race.track.map);
    return places ? new Calamity(R, race, places, seed) : null;
  }

  /** How long ago it began. It is negative before that. */
  get age(): number {
    return this.since === null ? -1 : this.race.time - this.since;
  }

  /** How far somebody still has to race to a place on the last lap, or on the way down. */
  private left(r: Racer, s: number): number {
    const { track, laps } = this.race;
    const d = s - track.startS;
    return (track.round ? ((d + track.length) % track.length) + (laps - 1) * track.length : d) - r.progress;
  }

  /** Whether it is still to come, and somebody who leads is not far from it any more. */
  looms(lead: Racer): boolean {
    // The train takes its time after the last lap has begun, and until shortly before it comes nothing is in the way.
    const { railway, time } = this.race;
    if (railway && (railway.jumps === null || time < railway.jumps - EARLY)) return false;
    if (this.since !== null) return this.age < this.plan.end;
    const left = this.left(lead, this.plan.meets(lead.route).s);
    return left > 0 && left < 500;
  }

  /** How long somebody who drives on flat out needs to a place, in seconds. */
  private eta(r: Racer, s: number): number {
    const { track } = this.race;
    const { spec, speed } = r.vehicle;
    const [gain, bends] = this.race.real ? FLAT_OUT : [3, 1.08];
    let [v, time] = [Math.max(5, speed), r.wait];
    for (let d = 0; d < 420; d += 4) {
      const on = r.route === track.main || r.s + d > r.route.s1 ? track.main : r.route;
      const p = track.net ? track.ahead(r.route, r.s, d, r.branchPick) : track.sampleAt(on, r.s + d);
      if (track.apart(p.s, s) <= 0) return time;
      v = Math.min(Math.sqrt(v * v + 2 * gain * 4), Math.max(v * 0.97, spec.vmax), p.vmax * bends * (this.race.real ? Math.sqrt(track.landGrip(p.x, p.z, true) / track.landGrip(p.x, p.z)) : 1));
      time += 4 / v;
    }
    return Infinity;
  }

  /** The leader is just far enough away to be caught. */
  private due(): boolean {
    // The train has a timetable, and does not wait for anybody.
    if (this.plan.kind === 'train') return this.race.racers.some((r) => racing(r) && r.progress >= (this.race.laps - 1) * this.race.track.length);
    const lead = this.race.standings.find((r) => racing(r) && this.left(r, this.plan.meets(r.route).s) > 0);
    // The big wheel takes long to get to the road, and by then somebody else may lead who is faster or takes the short cut before it.
    if (this.plan.kind === 'wheel') return this.race.standings.slice(0, 3).some((r) => racing(r) && !r.ragdoll && this.nears(r));
    if (!lead || lead.ragdoll || lead.burn) return false;
    return this.nears(lead);
  }

  /** Whether somebody gets to the place just when it comes down there. */
  private nears(r: Racer): boolean {
    const { s, t } = this.plan.meets(r.route);
    const left = this.left(r, s);
    return left > 0 && left < 420 && this.eta(r, s) <= t;
  }

  /** Runs after every physics step. */
  step(dt: number): void {
    const { race, plan } = this;
    if (this.since === null) {
      // The message to the others has room for so many digits only, and everybody has to get the same train from it.
      if (race.judge && race.time > 0 && this.due()) this.since = Math.fround(race.time);
      return;
    }
    // The railway has moved its cars and hit people already.
    if (plan.kind === 'train') return;
    const t = this.age;
    const [was, now] = [plan.at(t - dt), plan.at(t)];
    this.close(now, t);
    if (!now || t < 0) return;
    if (plan.kind === 'wheel') return this.roll(now, was ?? now, dt);
    const lies = plan.kind === 'tree' && t > plan.hit + 0.2;
    // A boulder curves away from the road, so it meets a roof before it meets a wheel.
    const high = plan.kind === 'boulder' ? 1.2 : 0;
    for (const r of race.racers) {
      // The computer that drives a vehicle decides whether it is hit. The others hear about it with the next message, as with a crash.
      if (r.remote || r.burn || r.wait || !racing(r)) continue;
      const v = r.vehicle;
      if (Math.abs(v.pos.x - now.a.x) > 70 || Math.abs(v.pos.z - now.a.z) > 70) continue;
      const wide = v.spec.half.x + (lies || plan.kind === 'boulder' ? 0.35 : 0.1);
      const spots = [0, 1, -1].map((k) => add(add(v.pos, v3(0, high, 0)), mul(v.fwd, k * (v.spec.half.z - v.spec.half.x))));
      const spot = spots.find((q) => len(sub(q, nearest(now, q))) < now.r + wide);
      if (!spot) continue;
      const at = nearest(now, spot);
      const flow = was && !lies ? mul(sub(at, nearest(was, spot)), 1 / dt) : v3();
      const out = norm(sub(spot, at));
      const speed = dot(sub(v.body.linvel(), flow), mul(out, -1));
      if (lies && (r.ragdoll || speed < FAST)) continue;
      this.hit(r, flow, out, at);
    }
  }

  /** The big wheel is thin, so people can be right beside it. It wrecks whoever drives into it, and brushes aside whoever only touches it. */
  private roll(now: Body, was: Body, dt: number): void {
    const mid = mul(add(now.a, now.b), 0.5);
    const way = norm(v3(now.b.x - now.a.x, 0, now.b.z - now.a.z));
    const flow = mul(sub(now.a, was.a), 1 / dt);
    for (const r of this.race.racers) {
      if (r.remote || r.burn || r.wait || !racing(r)) continue;
      const { pos, fwd, body, spec } = r.vehicle;
      // Whoever jumps may meet it further up, where it is longer.
      const reach = reachAt(clamp(pos.y - mid.y + 1.6, 0.8, WHEEL.r));
      const spots = [0, 1, -1].map((k) => sub(add(pos, mul(fwd, k * (spec.half.z - spec.half.x))), mid)).map((q) => ({ along: dot(q, way), side: q.z * way.x - q.x * way.z }));
      const spot = spots.find((q) => Math.abs(q.along) < reach + spec.half.x && Math.abs(q.side) < now.r + spec.half.x);
      if (!spot || Math.abs(pos.y - mid.y) > WHEEL.r) continue;
      const to = Math.sign(spots[0].side) || 1;
      const out = v3(-way.z * to, 0, way.x * to);
      const vel = body.linvel();
      const rel = sub(vel, flow);
      // They meet its rim at one of its ends, or its flat side.
      const [ahead, aside] = [Math.abs(spot.side) < now.r + spec.half.x * 0.5 ? -dot(rel, way) * Math.sign(spot.along) : 0, -dot(rel, out)];
      if (!r.ragdoll && Math.max(ahead, aside) > FAST) this.hit(r, flow, out, add(mid, mul(way, clamp(spot.along, -reach, reach))));
      else body.setLinvel(add(vel, mul(out, Math.max(0, aside + BRUSH))), true);
    }
  }

  private hit(r: Racer, flow: V3, out: V3, at: V3): void {
    const { body, spec } = r.vehicle;
    const fresh = !r.ragdoll;
    if (!fresh && len(body.linvel()) > 12) return;
    const light = clamp((1400 / spec.mass) ** 0.35, 0.75, 1.35);
    const flat = norm(v3(out.x, 0, out.z));
    // Nobody is pushed into the ground by something that comes from above.
    const push = add(v3(flow.x * 0.8, 0, flow.z * 0.8), add(mul(flat, 7 * light), v3(0, (fresh ? 8 : 4) * light, 0)));
    // The race looks at how fast they came to see how far the rider flies.
    if (fresh) {
      this.hits.add(r.id);
      this.race.throwRider(r);
      this.race.events.push({ type: 'impact', id: r.id, at, force: 30, landing: false });
    }
    body.setLinvel(add(mul(body.linvel(), 0.2), push), true);
    if (fresh) body.setAngvel(v3(push.z * 0.25, (r.id % 2 ? 1 : -1) * 2.5, -push.x * 0.25), true);
  }

  /** A tree that lies on the road is solid until it has sunk into the mud. */
  private close(now: Body | null, t: number): void {
    const { plan, race } = this;
    if (plan.kind !== 'tree') return;
    if (this.stands && t >= plan.hit) {
      // Nothing is left where it stood. Somebody who comes back to the race later gets here with their first step.
      this.stands = false;
      const { x, z } = plan.prop;
      const old: RAPIER.Collider[] = [];
      race.world.forEachCollider((c) => {
        const at = c.translation();
        if (Math.hypot(at.x - x, at.z - z) < 0.01) old.push(c);
      });
      for (const c of old) race.world.removeCollider(c, true);
    }
    const lies = !!now && t > plan.hit + 0.15;
    if (lies && !this.block) {
      const line = sub(now.b, now.a);
      this.block = race.world.createCollider(this.R.ColliderDesc.capsule(len(line) / 2, now.r).setRotation(fromUp(norm(line))).setFriction(0.3).setCollisionGroups(G_WORLD));
    }
    if (lies) this.block!.setTranslation(mul(add(now.a, now.b), 0.5));
    else if (this.block) {
      race.world.removeCollider(this.block, true);
      this.block = null;
    }
  }

  /** Whether somebody who is put down here now, and has to wait for a while, will be left alone. */
  safe(at: V3, wait: number): boolean {
    if (this.since === null) return true;
    for (let t = this.age; t < this.age + wait + CLEAR; t += 0.1) {
      const body = this.plan.at(t);
      if (body && t > 0 && len(sub(at, nearest(body, at))) < body.r + 6) return false;
    }
    return true;
  }

  /** Whether a bot has seen it. Some look up in time, and the others only once it is down. */
  private sees(r: Racer): boolean {
    const n = (r.id * 7 + this.salt) % 10;
    // Everybody at the fair hears the big wheel creak, but a few of them do not think that it is meant for them.
    if (this.plan.kind === 'wheel') return this.age > (n < 7 ? 0.8 + n * 0.4 : this.plan.meets(r.route).t + 4);
    return this.age > (n < 3 ? 0.8 + n * 0.4 : this.plan.meets(r.route).t + 0.7);
  }

  /** The place across the road that a bot takes, instead of the one that it wants. */
  lane(r: Racer, lane: number): number {
    const { plan, race: { track } } = this;
    if (plan.kind === 'wheel') return this.aside(r, lane);
    if (this.since === null || r.finishedAt !== null || (plan.kind !== 'boulder' && plan.kind !== 'ember') || !this.sees(r)) return lane;
    const { pos, fwd, speed, spec } = r.vehicle;
    if (plan.kind === 'ember' && this.age < plan.hit) return lane;
    const now = plan.at(this.age);
    if (!now) return lane;
    const ahead = dot(sub(now.a, pos), fwd);
    if (ahead < -4 || ahead > 110) return lane;
    // They look at where it will be when they are beside it. It may come towards them, or roll across the road.
    let [{ a }, t] = [now, 0];
    for (; t < 3 && dot(sub(a, pos), fwd) + now.r / 2 > Math.max(5, speed) * t; t += 0.1) a = plan.at(this.age + t)?.a ?? a;
    const { p } = track.net ? track.locateOn(a.x, a.y, a.z, r.s, r.route) : track.locate(a.x, a.y, a.z, r.s, 120);
    const there = (a.z - p.z) * p.tx - (a.x - p.x) * p.tz;
    if (Math.abs(there) > p.half + now.r) return lane;
    const room = now.r + spec.wheelX + (this.race.real ? ROOMY : 1.6);
    // They pass a boulder where the road is wider, and a lump that lies there on the side where they are.
    const here = (pos.z - p.z) * p.tx - (pos.x - p.x) * p.tz;
    let side = (plan.kind === 'boulder' && Math.abs(there) >= NEITHER ? there > 0 : here < there) ? -1 : 1;
    // Further ahead than that they only guess where it will be.
    if (plan.kind === 'boulder' && t < SURE) side = this.sides[r.id] ??= side;
    return side * Math.max(side * lane, side * there + room);
  }

  /** They pass the big wheel on the side where the road has more room, and stay on that side while they are next to it. */
  private aside(r: Racer, lane: number): number {
    const now = rollAt(this.age);
    if (!now || now.sunk || r.finishedAt !== null || this.race.track.sampleAt(r.route, r.s).half < 7 || !this.sees(r)) return lane;
    const { pos, fwd, speed, spec } = r.vehicle;
    const ahead = (now.x - pos.x) * fwd.x + (now.z - pos.z) * fwd.z;
    if (ahead < -10 || ahead > 80) return lane;
    const { track } = this.race;
    // First they have to get past a bumper that is nearer than the wheel.
    if (r.route.posts?.some((q) => track.apart(r.s, q.s) > -4 && track.apart(r.s, q.s) < ahead - 12)) return lane;
    /** How far to the right of the middle of the road something is that many metres further on. */
    const across = (q: { x: number; z: number }, far: number): { lane: number; half: number } => {
      const { p } = track.locateOn(q.x, pos.y, q.z, (r.s + Math.max(0, far)) % track.length, r.route);
      return { lane: (q.z - p.z) * p.tx - (q.x - p.x) * p.tz, half: p.half };
    };
    // It sways, so what counts is where it will be all the while they are beside it.
    const closing = Math.max(5, speed - WHEEL.pace);
    const room = WHEEL.wide / 2 + spec.half.x + 1.3;
    const need = [room, room];
    for (let k = -1; k <= 1; k += 0.5) {
      const t = clamp((ahead + k * 10) / closing, 0, 9);
      const q = rollAt(this.age + t) ?? now;
      const { lane: there, half } = across(q, ahead + WHEEL.pace * t);
      // It is still on its way to the road, or has left it.
      if (Math.abs(there) > half + 3) return lane;
      need[0] = Math.max(need[0], room - there);
      need[1] = Math.max(need[1], room + there);
    }
    const right = ahead < 13 ? across(pos, 0).lane > across(now, ahead).lane : need[1] < need[0];
    return right ? Math.max(lane, need[1]) : Math.min(lane, -need[0]);
  }

  /** How fast they may go behind the big wheel. Where it is about to roll off the road it cuts across, so nobody passes it there. */
  private behind(r: Racer): number {
    const now = rollAt(this.age);
    if (!now || now.sunk || r.finishedAt !== null || !r.route.name.startsWith('main') || !this.sees(r)) return Infinity;
    const { pos, fwd, speed } = r.vehicle;
    const ahead = (now.x - pos.x) * fwd.x + (now.z - pos.z) * fwd.z;
    if (ahead < 4 || ahead > 60 || Math.hypot(now.x - pos.x, now.z - pos.z) > 70) return Infinity;
    const meets = r.s + (speed * ahead) / Math.max(4, speed - WHEEL.pace);
    if (r.s > WHEEL.leaves + NEAR.end || meets < WHEEL.leaves - NEAR.end) return Infinity;
    return WHEEL.pace + Math.max(-4, (ahead - NEAR.gap) * 0.5);
  }

  /** How fast they may go towards a narrow road that the big wheel rolls across on its way back. There is no room beside it, so they let it pass. */
  private before(r: Racer): number {
    const { track } = this.race;
    const now = rollAt(this.age);
    const { pos, speed } = r.vehicle;
    if (!now || now.sunk || r.finishedAt !== null || Math.hypot(now.x - pos.x, now.z - pos.z) > 110 || track.sampleAt(r.route, r.s).half >= 7 || !this.sees(r)) return Infinity;
    const v = Math.max(25, speed);
    let gap: number | null = null;
    for (let t = 0; t < 6; t += 0.2) {
      const q = rollAt(this.age + t);
      const { p } = track.locateOn(q?.x ?? 0, pos.y, q?.z ?? 0, r.s + v * t, r.route);
      const over = !!q && !q.sunk && Math.hypot(q.x - p.x, q.z - p.z) < p.half + 3;
      const far = track.apart(r.s, p.s);
      if (gap === null) { if (over && far > 4 && Math.abs(far - v * t) < NEAR.gap) gap = far; }
      else if (!over) return Math.max(3, (gap - NEAR.gap) / t);
    }
    return gap === null ? Infinity : 3;
  }

  /** The most speed that a bot should have now. */
  most(r: Racer): number {
    if (this.plan.kind === 'wheel' && this.since !== null) return Math.min(this.behind(r), this.before(r));
    if (this.since === null || !this.plan.shut || r.finishedAt !== null || !this.sees(r)) return Infinity;
    const { from, to, room } = this.plan.shut(r.route);
    const left = to - this.age;
    const gap = this.race.track.apart(r.s, this.plan.meets(r.route).s) - room;
    const v = Math.max(0, r.vehicle.speed);
    if (left <= 0 || gap < -room || gap > 160) return Infinity;
    // Whoever is about to get past it, or is under it already, goes on and hopes.
    if (gap < 0 || (this.age < from && v * (from - this.age) > gap + room * 2 + 25)) return v > FAST ? Infinity : 2;
    return Math.max(2, (gap / left) * 0.85);
  }
}
