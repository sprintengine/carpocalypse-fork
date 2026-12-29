import type RAPIER from '@dimforge/rapier3d-compat';
import type { Gap, Ground, Ledge, MapData, Net, Side, Way } from './maps/map';
import { clamp, lerp, noise, smoothstep } from './noise';
import type { Route, Sample, World } from './track';

/** One bridge. */
export interface Deck {
  samples: Sample[];
  x: number;
  z: number;
  /** No part of it is further than this from its middle. */
  reach: number;
  /** On which side it has a rail, or true for both. */
  rails: boolean | Side;
  legs: boolean;
  /** It passes above itself, so the place on it that is nearest from above may be overhead. */
  coils: boolean;
  /** The legs that it stands on. */
  piers: { x: number; z: number; low: number; high: number }[];
}

/** How high the rail beside a fast bend is. */
export const GUARD = 1.4;
const STEP = 2;
/** How far from the middle of a road the ground is shaped. */
const REACH = 26;

const gapsOf = (w: Way): Gap[] => [...(w.gap ? [w.gap] : []), ...(w.gaps ?? [])];
/** How far the land is down in a gap. */
function deepAt(gaps: Gap[], d: number): number {
  const g = gaps.find((q) => d > q.d && d < q.d + q.length);
  return (g?.deep ?? 12) * (g?.climb ? Math.min(1, (g.d + g.length - d) / g.climb) : 1);
}
const decksOf = (w: Way): [number, number][] => [...(w.deck ? [w.deck] : []), ...(w.decks ?? [])];
const ledgesOf = (w: Way): Ledge[] => [...(w.ledge ? [{ from: w.ledge[0], to: w.ledge[1] }] : []), ...(w.ledges ?? [])];

/** Half of the width of a road at a distance along it. */
export function widthAt(way: Way, d: number): number {
  const list = way.widths;
  if (!list?.length) return way.half;
  const i = list.findIndex((q) => q[0] > d);
  if (i === 0) return list[0][1];
  if (i < 0) return list[list.length - 1][1];
  const [a, b] = [list[i - 1], list[i]];
  return lerp(a[1], b[1], (d - a[0]) / (b[0] - a[0]));
}

/** How much higher a tilted road gets for each metre to the right, at a distance along it. */
function tiltAt(rolls: [d: number, degrees: number][], d: number): number {
  const i = rolls.findIndex((q) => q[0] > d);
  const [a, b] = i < 0 ? [rolls[rolls.length - 1], rolls[rolls.length - 1]] : [rolls[Math.max(0, i - 1)], rolls[i]];
  const degrees = a === b ? a[1] : lerp(a[1], b[1], clamp((d - a[0]) / (b[0] - a[0]), 0, 1));
  return -Math.tan((degrees * Math.PI) / 180);
}

/** How much of each kind of ground there is at a distance along a way. The parts add up to 1. */
function mixAt(way: Way, names: string[], d: number, total: number): number[] {
  const index = (name: string): number => {
    const i = names.indexOf(name);
    if (i < 0) throw new Error(`${way.name} is made of ${name}, which the map does not have`);
    return i;
  };
  const base = way.ground === undefined ? 0 : index(way.ground);
  let mix = names.map((_, i): number => (i === base ? 1 : 0));
  for (const { ground, from, to, fade = 20 } of way.patches ?? []) {
    const k = index(ground);
    // A patch that reaches the end of the way does not fade there, so that it can go on in the next one.
    const w = (from <= 0 ? 1 : smoothstep(from - fade / 2, from + fade / 2, d)) * (to >= total ? 1 : 1 - smoothstep(to - fade / 2, to + fade / 2, d));
    mix = mix.map((m, i) => lerp(m, i === k ? 1 : 0, w));
  }
  return mix;
}

/** Turns the points of a way into samples that are about two metres apart. */
function sample(way: Way, s0: number, s1: number, grip: (x: number, z: number) => number, grounds: Record<string, Ground> | undefined): Route {
  const pts = way.points;
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = acc[acc.length - 1];
  const count = Math.max(2, Math.round(total / STEP));
  const step = total / count;
  const samples: Sample[] = [];
  let j = 0;
  for (let i = 0; i <= count; i++) {
    const d = i * step;
    while (j < pts.length - 2 && acc[j + 1] < d) j++;
    const t = clamp((d - acc[j]) / (acc[j + 1] - acc[j] || 1), 0, 1);
    const [a, b] = [pts[j], pts[j + 1]];
    samples.push({
      x: lerp(a[0], b[0], t), z: lerp(a[1], b[1], t), y: lerp(a[2], b[2], t), tx: 0, tz: 0,
      d, s: lerp(s0, s1, i / count), half: widthAt(way, d), solid: true, vmax: 60,
    });
  }
  if (grounds) {
    const [names, kinds] = [Object.keys(grounds), Object.values(grounds)];
    for (const p of samples) {
      const mix = (p.mix = mixAt(way, names, p.d, total));
      p.grip = kinds.reduce((n, g, i) => n + mix[i] * g.grip, 0);
      p.top = kinds.reduce((n, g, i) => n + mix[i] * (g.top ?? 1), 0);
      // The ends stay level, so that the road goes on smoothly in the next way.
      const level = smoothstep(0, 10, Math.min(p.d, total - p.d));
      kinds.forEach(({ bumps }, i) => {
        if (bumps) p.y += mix[i] * level * bumps.rise * (0.5 - 0.5 * Math.cos((p.d / bumps.every) * Math.PI * 2));
      });
    }
  }
  samples.forEach((p, i) => {
    const [a, b] = [samples[Math.max(0, i - 1)], samples[Math.min(count, i + 1)]];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    p.tx = (b.x - a.x) / l;
    p.tz = (b.z - a.z) / l;
  });
  for (const k of way.kickers ?? []) {
    for (const p of samples) {
      const before = k.d - p.d;
      if (before >= 0 && before < k.ramp) p.y += k.rise * (1 - before / k.ramp) ** 1.6;
      // Behind the lip the snow slopes away, so that a slow vehicle rolls down it instead of dropping.
      else if (before < 0 && -before < k.land) p.y += k.rise * 0.8 * (1 + before / k.land) ** 2;
    }
  }
  for (const { d, length, ramp, rise, slope } of gapsOf(way)) {
    for (const p of samples) {
      const before = d - p.d;
      if (before >= 0 && before < ramp) p.y += rise * (1 - before / ramp) ** 1.6;
      else if (before < 0 && -before < length) p.solid = false;
    }
    if (slope === undefined) continue;
    const lip = samples[samples.findIndex((p) => p.d > d) - 1];
    const land = samples.find((p) => p.d >= d + length)!;
    for (const p of samples) if (!p.solid && p.d > lip.d && p.d < land.d) p.y = lerp(lip.y - slope, land.y, (p.d - lip.d) / (land.d - lip.d));
  }
  for (const [from, to] of decksOf(way)) for (const p of samples) if (p.d >= from && p.d <= to) p.deck = true;
  for (const { from, to, side } of way.guards ?? []) for (const p of samples) if (p.d >= from && p.d <= to) p.guard = p.guard && p.guard !== side ? 'both' : side;
  if (way.rolls?.length) for (const p of samples) p.tilt = tiltAt(way.rolls, p.d);
  samples.forEach((p, i) => {
    const [a, b] = [samples[Math.max(0, i - 5)], samples[Math.min(count, i + 5)]];
    const right = Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz);
    const turn = Math.abs(right);
    // Where the road tilts into the bend, everybody's weight helps them round it.
    const lean = p.tilt ? Math.max(-6, -p.tilt * Math.sign(right) * 7) : 0;
    p.vmax = clamp(Math.sqrt((9.5 * grip(p.x, p.z) * (p.grip ?? 1) + lean) / (turn / (b.d - a.d) + 1e-4)), 11, 60);
  });
  const posts = way.posts?.map(({ d, lane, r }) => ({ s: lerp(s0, s1, d / total), lane, r }));
  return { name: way.name, closed: false, samples, step, s0, s1, next: [], prev: [], posts, start: way.start };
}

/** The land, which the track owns and this file fills in. */
interface Land {
  world: World;
  heights: Float32Array;
  masks: Float32Array;
  across: Float32Array;
  /** For each grid corner: how much of each kind of ground there is, from 0 to 255. It is empty on a map without `grounds`. */
  mix: Uint8Array;
}

/** Builds the roads of a one-way map, and the ground around them. */
export function buildNet(map: MapData, net: Net, land: Land): { routes: Route[]; decks: Deck[]; edges: Float32Array } {
  const grip = map.grip ?? ((): number => 1);
  const { ways, places } = net;
  const routes = ways.map((w) => {
    const s0 = places[w.from];
    // The way that closes the lap leads back to the place at 0.
    const s1 = places[w.to] + (net.loop && places[w.to] <= s0 ? net.finish : 0);
    if (!(s1 > s0)) throw new Error(`${w.name} does not lead forwards from a known place to another one`);
    if (net.loop && s1 - s0 > net.finish * 0.9) throw new Error(`${w.name} is a whole lap, so cut it into two ways`);
    return sample(w, s0, s1, grip, map.grounds);
  });
  const names = Object.keys(places);
  ways.forEach((w, i) => {
    routes[i].end = names.indexOf(w.to);
    ways.forEach((o, j) => {
      if (o.from === w.to) routes[i].next!.push(routes[j]);
      if (o.to === w.from) routes[i].prev!.push(routes[j]);
    });
  });
  // Bots brake in time for a bend, also when it is on the next road.
  const back = [...routes].sort((a, b) => b.s1 - a.s1);
  // On a lap the last road leads to the first one, so that takes a second pass.
  for (const r of net.loop ? [...back, ...back] : back) {
    const n = r.samples.length - 1;
    for (const o of r.next!) r.samples[n].vmax = Math.min(r.samples[n].vmax, o.samples[0].vmax);
    for (let i = n - 1; i >= 0; i--) {
      const [p, q] = [r.samples[i], r.samples[i + 1]];
      // Braking takes longer on ice, and longer still downhill.
      const hold = Math.max(1.5, 8 * grip(p.x, p.z) * (p.grip ?? 1) + 12 * clamp((q.y - p.y) / r.step, -0.35, 0));
      p.vmax = Math.min(p.vmax, Math.sqrt(q.vmax ** 2 + 2 * hold * r.step));
    }
  }
  const decks = routes.flatMap((r, i): Deck[] => {
    // The bridge rests on the ground for four metres at each end. Otherwise there is a slot that wheels fall into.
    const onto = (k: number): boolean => !!r.samples[k]?.solid && [-2, 0, 2].some((j) => r.samples[k + j]?.deck);
    // A gap cuts a bridge in two.
    const parts: Sample[][] = [];
    r.samples.forEach((p, k) => {
      if (!onto(k)) return;
      if (onto(k - 1)) parts[parts.length - 1].push(p);
      else parts.push([p]);
    });
    return parts.filter((samples) => samples.length > 1).map((samples) => {
      const mid = samples[samples.length >> 1];
      const reach = Math.max(...samples.map((p) => Math.hypot(p.x - mid.x, p.z - mid.z) + p.half)) + 5;
      return { samples, x: mid.x, z: mid.z, reach, rails: ways[i].rails ?? true, legs: ways[i].legs !== false, coils: samples.some((p, a) => samples.some((q, b) => b > a + 20 && Math.hypot(p.x - q.x, p.z - q.z) < p.half + q.half)), piers: [] };
    });
  });
  const edges = shape(map, ways, routes, land);
  const { halfX, halfZ, nz, cell } = land.world;
  for (const d of decks) {
    if (!d.legs) continue;
    for (let i = 3; i < d.samples.length - 3; i += 6) {
      for (const side of [-1, 1]) {
        const p = d.samples[i];
        const [x, z] = [p.x - p.tz * side * (p.half - 0.4), p.z + p.tx * side * (p.half - 0.4)];
        const k = Math.round((x + halfX) / cell) * (nz + 1) + Math.round((z + halfZ) / cell);
        // No leg stands on the road below, or goes through a bridge, which may be a lower part of its own.
        const blocked = decks.some((o) => Math.hypot(o.x - x, o.z - z) < o.reach && o.samples.some((q) => q.y < p.y - (o === d ? 4 : 0) && Math.hypot(q.x - x, q.z - z) < q.half + 1.5));
        if (edges[k] > 2.2 && !blocked) d.piers.push({ x, z, low: land.heights[k] - 1.5, high: p.y + side * (p.half - 0.4) * (p.tilt ?? 0) - 0.8 });
      }
    }
  }
  return { routes, decks, edges };
}

/** Lays the roads into the land. */
function shape(map: MapData, ways: Way[], routes: Route[], { world, heights, masks, across, mix }: Land): Float32Array {
  const { halfX, halfZ, nx, nz, cell } = world;
  const n = heights.length;
  // For every grid corner, the two nearest roads: how far from their edge it is, and how high they are there.
  const [e1, y1, bank1, e2, y2] = Array.from({ length: 5 }, () => new Float32Array(n));
  const [r1, r2] = [new Int16Array(n).fill(-1), new Int16Array(n).fill(-1)];
  /** Which sample of each of those roads is the nearest one. */
  const [i1, i2] = [new Int32Array(n), new Int32Array(n)];
  const kinds = mix.length / n;
  e1.fill(24);
  e2.fill(24);
  /** The ground may not be higher than this, before the roads are laid. */
  const cap = new Float32Array(n).fill(1e6);
  /** The same, after the roads are laid. It keeps the space under a bridge free. */
  const under = new Float32Array(n).fill(1e6);
  const each = (p: Sample, reach: number, f: (k: number, dx: number, dz: number) => void): void => {
    for (let ix = Math.max(0, Math.ceil((p.x - reach + halfX) / cell)); ix <= Math.min(nx, Math.floor((p.x + reach + halfX) / cell)); ix++) {
      for (let iz = Math.max(0, Math.ceil((p.z - reach + halfZ) / cell)); iz <= Math.min(nz, Math.floor((p.z + reach + halfZ) / cell)); iz++) {
        f(ix * (nz + 1) + iz, ix * cell - halfX - p.x, iz * cell - halfZ - p.z);
      }
    }
  };
  routes.forEach((route, r) => {
    const { samples } = route;
    const [ledges, gaps] = [ledgesOf(ways[r]), gapsOf(ways[r])];
    const sharp = gaps.filter((g) => g.sharp);
    const end = samples[samples.length - 1].d;
    samples.forEach((p, i) => {
      const [before, after] = [samples[i - 1], samples[i + 1]];
      const free = (q: Sample | undefined): boolean => !!q && (!q.solid || !!q.deck);
      if (p.deck) {
        each(p, p.half + 3, (k, dx, dz) => {
          if (Math.abs(dx * p.tx + dz * p.tz) < 1.5) under[k] = Math.min(under[k], p.y - (ways[r].snug && Math.hypot(dx, dz) > p.half ? 0.3 : 1.4) + (p.tilt ? p.tilt * (dz * p.tx - dx * p.tz) : 0));
        });
        return;
      }
      const thin = ledges.find((l) => p.d >= l.from && p.d <= l.to);
      // The ground in this gap is laid as a road is.
      const slope = !p.solid && gaps.some((g) => g.slope !== undefined && p.d > g.d && p.d < g.d + g.length);
      if ((!p.solid && !slope) || thin) {
        const deep = p.solid ? thin!.deep ?? 13 : deepAt(gaps, p.d);
        const only = p.solid ? { left: -1, right: 1, both: 0 }[thin!.side ?? 'both'] : 0;
        each(p, REACH, (k, dx, dz) => {
          if (only && (dx * -p.tz + dz * p.tx) * only < 0) return;
          const e = Math.hypot(dx, dz) - p.half;
          const drop = p.solid ? smoothstep(0.5, 5, e) * (1 - smoothstep(13, 20, e)) * deep : (1 - smoothstep(3, 15, e)) * deep;
          if (drop > 0) cap[k] = Math.min(cap[k], p.y - drop);
        });
      }
      if (!p.solid && !slope) return;
      // How far it is from here to the edge of a sharp gap, forwards and backwards.
      const [ahead, behind] = [Math.min(...sharp.map((g) => (g.d >= p.d ? g.d - p.d : 99))), Math.min(...sharp.map((g) => (g.d + g.length <= p.d ? p.d - g.d - g.length : 99)))];
      const same = (q: Sample | undefined): q is Sample => !!q && q.solid === p.solid && !q.deck;
      const rise = same(after) ? (after.y - p.y) / route.step : same(before) ? (p.y - before.y) / route.step : 0;
      each(p, REACH, (k, dx, dz) => {
        // Most corners have a nearer place on this road already, which is quicker to see without a root.
        const reach = (r1[k] === r ? e1[k] : e2[k]) + p.half;
        if (dx * dx + dz * dz > reach * reach * 1.0001) return;
        const along = dx * p.tx + dz * p.tz;
        // The road stops dead at a gap and at a bridge.
        if (along > ahead + 0.9 || along < -behind - 0.9) return;
        if (!slope && ((free(after) && along > 0.9) || (free(before) && along < -0.9))) return;
        // So does the end of a road, where the next one takes over.
        if ((!after && along > 1.5) || (!before && along < -1.5)) return;
        const e = Math.hypot(dx, dz) - p.half;
        // Past the end of a road its slope goes on. A level end would be a step in the road that comes next.
        const past = along > end - p.d || along < -p.d ? 14 : 1.5;
        const side = dx * -p.tz + dz * p.tx;
        const y = p.y + clamp(along, -past, past) * rise + (p.tilt ? p.tilt * clamp(side, -p.half - 1, p.half + 1) : 0);
        const wide = thin ? 1.6 : ways[r].bank ?? 5.5;
        if (r1[k] === r) {
          if (e < e1[k]) [e1[k], y1[k], bank1[k], across[k], i1[k]] = [e, y, wide, Math.min(30, Math.abs(side)), i];
        } else if (e < e1[k]) {
          [e2[k], y2[k], r2[k], i2[k]] = [e1[k], y1[k], r1[k], i1[k]];
          [e1[k], y1[k], bank1[k], r1[k], across[k], i1[k]] = [e, y, wide, r, Math.min(30, Math.abs(side)), i];
        } else if (e < e2[k]) {
          [e2[k], y2[k], r2[k], i2[k]] = [e, y, r, i];
        }
      });
    });
  });
  for (let ix = 0; ix <= nx; ix++) {
    for (let iz = 0; iz <= nz; iz++) {
      const k = ix * (nz + 1) + iz;
      const [x, z] = [ix * cell - halfX, iz * cell - halfZ];
      let y = Math.min(map.land(x, z, Infinity), cap[k]);
      let road = 0;
      if (r1[k] >= 0) {
        const w1 = 1 / (Math.max(0, e1[k]) + 0.6) ** 4;
        const w2 = r2[k] >= 0 ? 1 / (Math.max(0, e2[k]) + 0.6) ** 4 : 0;
        const roadY = (y1[k] * w1 + y2[k] * w2) / (w1 + w2) + noise(x * 0.22, z * 0.22) * 0.05;
        if (!ways[r1[k]].worn) y = lerp(y, roadY, 1 - smoothstep(0.5, bank1[k], e1[k]));
        road = 1 - smoothstep(-1, 1.4, e1[k]);
        for (let g = 0; g < kinds; g++) {
          const [a, b] = [routes[r1[k]].samples[i1[k]].mix![g], w2 ? routes[r2[k]].samples[i2[k]].mix![g] : 0];
          mix[k * kinds + g] = Math.round((255 * (a * w1 + b * w2)) / (w1 + w2));
        }
      }
      y = Math.min(y, under[k]);
      heights[k] = y;
      const [mud, green, wet] = map.ground({ x, z, y, road, river: Infinity, s: -1, branch: [] });
      masks[k * 4] = road;
      masks[k * 4 + 1] = mud;
      masks[k * 4 + 2] = clamp(green, 0, 1);
      masks[k * 4 + 3] = wet;
    }
  }
  return e1;
}

/** Whether a bridge has one of its rails on parts of it between a sample and the one before it. */
export const guarded = (samples: Sample[], i: number, side: Side): boolean => [samples[i - 1], samples[i]].every(({ guard }) => guard === side || guard === 'both');

/** How high such a rail is at a sample. It rises from the road over some metres, so that nobody drives into its end. */
export function guardAt(samples: Sample[], i: number, side: Side): number {
  let n = 0;
  while (n < 4 && i - n > 0 && guarded(samples, i - n, side)) n++;
  return (GUARD * n) / 4;
}

/** A bridge is a row of solid planks that share their ends, with a low rail on both sides unless the map wants none. */
export function addDeckColliders(R: typeof RAPIER, world: RAPIER.World, decks: Deck[], groups: number): void {
  for (const { samples, piers, rails } of decks) {
    for (const p of piers) world.createCollider(R.ColliderDesc.cylinder((p.high - p.low) / 2, 0.55).setTranslation(p.x, (p.low + p.high) / 2, p.z).setCollisionGroups(groups));
    for (let i = 1; i < samples.length; i++) {
      // Across the road between two distances from its middle, given half of its width, and from `low` to `high` above it.
      const slab = (from: (w: number) => number, to: (w: number) => number, low: number, high: number, start = high): void => {
        const pts = [samples[i - 1], samples[i]].flatMap((p, end) => [from, to].flatMap((f) => [low, end ? high : start].flatMap((up) => {
          const side = f(p.half + 0.6);
          return [p.x - p.tz * side, p.y + up + side * (p.tilt ?? 0), p.z + p.tx * side];
        })));
        const hull = R.ColliderDesc.convexHull(new Float32Array(pts));
        if (hull) world.createCollider(hull.setFriction(0.5).setCollisionGroups(groups));
      };
      slab((w) => -w, (w) => w, -0.9, 0);
      if (guarded(samples, i, 'left')) slab((w) => -w, (w) => -w + 0.4, 0, guardAt(samples, i, 'left'), guardAt(samples, i - 1, 'left'));
      if (guarded(samples, i, 'right')) slab((w) => w - 0.4, (w) => w, 0, guardAt(samples, i, 'right'), guardAt(samples, i - 1, 'right'));
      if (!rails) continue;
      if (rails !== 'right') slab((w) => -w, (w) => -w + 0.4, 0, 0.9);
      if (rails !== 'left') slab((w) => w - 0.4, (w) => w, 0, 0.9);
    }
  }
}
