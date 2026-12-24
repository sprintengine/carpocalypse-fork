import { clamp, fbm, lerp, noise, smoothstep } from '../noise';
import type { MapData, Net, P, Scatter, Way } from './map';

/**
 * A ski mountain, raced from the top to the lodge. Two roads, red and black, wind down it close together. They cross on
 * bridges at some places and meet at others. `v` is the distance down the mountain, from 0 at the first split to `L`.
 */
const L = 5200;
const [HALF_X, HALF_Z] = [500, 2860];
/** Where the start and the end of the road are, above and below the mountain. */
const [TOP, END] = [-120, L + 170];
/** How far each road is from the line between them, at most. */
const APART = 68;
const toZ = (v: number): number => v - 2600;
const toV = (z: number): number => z + 2600;

type Cross = [v: number, kind: 'meet' | 'bridge'];
const CROSS: Cross[] = [
  [520, 'meet'], [960, 'bridge'], [1330, 'meet'], [1750, 'bridge'], [2130, 'meet'], [2620, 'meet'], [3020, 'bridge'], [3400, 'meet'],
  [3860, 'bridge'], [4180, 'meet'], [4680, 'meet'],
];
/** The places where people have to choose. A drop lies between the roads just after each of them. Every second one is a lake. */
const SPLITS = [0, ...CROSS.filter((c) => c[1] === 'meet').map((c) => c[0])];
type Side = 'red' | 'black';
/** A shortcut leaves one road and joins one further down. Each has a risk of its own. */
interface Cut { from: Side; v0: number; to: Side; v1: number; bow: number; half: number; gap?: number; ledge?: [number, number]; rough?: boolean; pull: number }
const CUTS: Cut[] = [
  { from: 'black', v0: 160, to: 'black', v1: 480, bow: 0, half: 5, gap: 0.5, pull: 0.45 },
  { from: 'red', v0: 640, to: 'black', v1: 900, bow: 0, half: 4.2, ledge: [0.25, 0.5], pull: 0.45 },
  { from: 'black', v0: 1050, to: 'red', v1: 1290, bow: 0, half: 5, gap: 0.5, pull: 0.45 },
  { from: 'red', v0: 1540, to: 'black', v1: 1930, bow: -65, half: 5, rough: true, pull: 0.45 },
  { from: 'red', v0: 2200, to: 'red', v1: 2560, bow: 0, half: 4.2, ledge: [0.3, 0.7], pull: 0.45 },
  { from: 'black', v0: 2760, to: 'red', v1: 3150, bow: -80, half: 5, rough: true, pull: 0.45 },
  { from: 'red', v0: 3240, to: 'black', v1: 3560, bow: 0, half: 5, gap: 0.5, pull: 0.45 },
  { from: 'black', v0: 3700, to: 'red', v1: 4080, bow: 0, half: 4.2, ledge: [0.35, 0.62], pull: 0.45 },
  { from: 'black', v0: 4290, to: 'red', v1: 4600, bow: 0, half: 5, gap: 0.45, pull: 0.45 },
  { from: 'red', v0: 4760, to: 'black', v1: 5060, bow: 0, half: 4.2, ledge: [0.35, 0.7], pull: 0.45 },
];
/**
 * How many metres lie between two boost strips, from each place where the roads meet. A road that is slower there gets
 * more of them, so that neither is always the best choice. This was measured with races of bots.
 */
const STRIPS: Record<number, Partial<Record<Side, number>>> = {
  0: { red: 130 }, 520: { red: 125 }, 1330: { black: 190 }, 2130: { black: 140 }, 2620: { black: 130 }, 3400: { red: 280 }, 4180: { red: 150 },
  4680: { red: 200 },
};
/** The snow park is a third way round. */
const PARK = { v0: 1330, v1: 2130, bow: 330 };

/** The height of the mountain, which depends only on how far down it is. So roads that meet are always level. */
function slope(v: number): number {
  const t = clamp(v / L, 0, 1);
  return 28 + 470 * (1 - t * (1 - 0.16 * (1 - t)) ) + Math.sin(t * Math.PI) * Math.sin(v / 68) * 2.6 - clamp(v - L, 0, 60) * 0.03;
}

/** The line that both roads follow. */
function centre(v: number): number {
  const e = Math.min(1, Math.max(0, v) / 500, Math.max(0, L - v) / 400);
  return -70 + e * (250 * Math.sin((v / L) * 10 * Math.PI) + 70 * Math.sin((v / L) * 4.6 * Math.PI + 1));
}

const STOPS: number[] = [0, ...CROSS.map((c) => c[0]), L];
/** How far red is to the right of that line. Black is just as far to the left. */
const OFFSET = ((): ((v: number) => number) => {
  const raw = (v: number): number => {
    for (let i = 0; i < STOPS.length - 1; i++) {
      const t = (v - STOPS[i]) / (STOPS[i + 1] - STOPS[i]);
      if (t > 0 && t < 1) return (i % 2 ? -1 : 1) * APART * Math.sin(Math.PI * t) ** 0.7;
    }
    return 0;
  };
  const from = TOP - 100;
  const soft = Array.from({ length: END + 200 - from }, (_, i) => {
    let [sum, w] = [0, 0];
    for (let k = -50; k <= 50; k += 5) {
      const f = Math.exp(-((k / 24) ** 2));
      sum += raw(i + from + k) * f;
      w += f;
    }
    return sum / w;
  });
  // Smoothing moves the places where the roads meet a little, and this moves them back.
  const miss = STOPS.map((v) => soft[v - from]);
  const fixed = soft.map((o, i) => o - STOPS.reduce((n, v, j) => n + miss[j] * Math.exp(-(((i + from - v) / 45) ** 2)), 0));
  return (v) => {
    const i = clamp(v - from, 0, fixed.length - 2);
    return lerp(fixed[Math.floor(i)], fixed[Math.floor(i) + 1], i - Math.floor(i));
  };
})();

/** At a bridge one road goes up and the other goes down. They take turns. */
function lift(side: Side, v: number): number {
  let y = 0;
  CROSS.filter((c) => c[1] === 'bridge').forEach(([at], i) => {
    const far = Math.abs(v - at) / 105;
    if (far < 1) y += ((side === 'red') === (i % 2 === 0) ? 4.6 : -4.4) * (0.5 + 0.5 * Math.cos(far * Math.PI));
  });
  return y;
}

function at(side: Side, v: number): P {
  const a = (centre(v + 5) - centre(v - 5)) / 10;
  const n = Math.hypot(1, a);
  const o = (side === 'red' ? 1 : -1) * OFFSET(v);
  const w = v - (o * a) / n;
  return [centre(v) + o / n, toZ(w), slope(w) + lift(side, v)];
}

const flat = (a: P, b: P): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
const long = (p: P[]): number => p.reduce((n, q, i) => (i ? n + flat(p[i - 1], q) : 0), 0);

/** How much a way bends between two distances along it. */
function bend(pts: P[], d0: number, d1: number): number {
  let [d, sum] = [0, 0];
  for (let i = 1; i < pts.length - 1; i++) {
    d += flat(pts[i - 1], pts[i]);
    if (d < d0 || d > d1) continue;
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const [p, q] = [Math.atan2(b[0] - a[0], b[1] - a[1]), Math.atan2(c[0] - b[0], c[1] - b[1])];
    sum += Math.abs(Math.atan2(Math.sin(q - p), Math.cos(q - p)));
  }
  return sum;
}

/** Ramps along a way, each moved a little to where the road behind it is straightest. */
function kickers(pts: P[], every: number, first: number, rise: number, clear: number, blocked: (p: P) => boolean): Way['kickers'] {
  const total = long(pts);
  const out: NonNullable<Way['kickers']> = [];
  for (let want = first; want < total - clear; want += every) {
    let [best, least] = [-1, 0.75];
    for (let d = Math.max(45, want - every * 0.3); d <= Math.min(total - clear, want + every * 0.3); d += 6) {
      let [k, run] = [1, 0];
      while (k < pts.length - 1 && run < d) run += flat(pts[k - 1], pts[k++]);
      const b = bend(pts, d - 25, d + 65);
      if (b < least && !blocked(pts[k])) [best, least] = [d, b];
    }
    if (best > 0 && (!out.length || best - out[out.length - 1].d > 70)) out.push({ d: best, rise, ramp: 17, land: 24 });
  }
  return out;
}

/** The rows of the mountain, one for each metre of `v`: where each road is there. */
interface Rows { red: Float32Array; black: Float32Array; park: Float32Array }

function build(): { net: Net; rows: Rows } {
  const places: Record<string, number> = { top: 0, m0: -TOP };
  const ways: Way[] = [];
  const road: Record<Side, P[]> = { red: [], black: [] };
  for (const side of ['red', 'black'] as const) for (let v = 0; v <= L; v += 4) road[side].push(at(side, v));
  const pace = (long(road.red) + long(road.black)) / 2 / L;
  const place = (v: number): number => -TOP + v * pace;
  const meet = (v: number): string => `m${STOPS.indexOf(v)}`;
  STOPS.forEach((v) => (places[meet(v)] = place(v)));
  CUTS.forEach((c, i) => {
    places[`a${i}`] = place(c.v0);
    places[`b${i}`] = place(c.v1);
  });
  const finish = places[meet(L)];
  places.end = finish + END - L;
  const straight = (a: number, b: number): P[] => Array.from({ length: Math.round((b - a) / 5) + 1 }, (_, i) => a + i * 5).map((v) => [centre(v), toZ(v), slope(v)]);
  ways.push({ name: 'start', mark: 'none', from: 'top', to: 'm0', half: 11, points: straight(TOP, 0) });

  const bridges = CROSS.filter((c) => c[1] === 'bridge').map((c) => at('red', c[0]));
  const nodes: P[] = [...STOPS.map((v) => at('red', v)), ...CUTS.flatMap((c) => [at(c.from, c.v0), at(c.to, c.v1)])];
  // A ramp needs room before the next split, bridge or crossing.
  const blocked = (p: P): boolean => bridges.some((b) => flat(b, p) < 120) || nodes.some((n) => flat(n, p) < 45);

  // The shortcuts leave their road gently, and join the other one in the same way.
  const cuts = CUTS.map((c): P[] => {
    const [p, q] = [at(c.from, c.v0), at(c.to, c.v1)];
    const [p2, q2] = [at(c.from, c.v0 + 4), at(c.to, c.v1 - 4)];
    const far = flat(p, q);
    const out = (a: P, b: P): [number, number] => [(b[0] - a[0]) / flat(a, b), (b[1] - a[1]) / flat(a, b)];
    const [u, w] = [out(p, p2), out(q2, q)];
    const n = Math.round(far / 4);
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const [h0, h1, h2, h3] = [2 * t ** 3 - 3 * t * t + 1, t ** 3 - 2 * t * t + t, 3 * t * t - 2 * t ** 3, t ** 3 - t * t];
      const side = Math.sin(Math.PI * t) ** 2 * c.bow;
      const x = h0 * p[0] + h1 * u[0] * far * 0.8 + h2 * q[0] + h3 * w[0] * far * 0.8 - ((q[1] - p[1]) / far) * side;
      const z = h0 * p[1] + h1 * u[1] * far * 0.8 + h2 * q[1] + h3 * w[1] * far * 0.8 + ((q[0] - p[0]) / far) * side;
      // Where it crosses a road, it is as high as that road.
      let y = slope(toV(z));
      for (const s of ['red', 'black'] as const) {
        const near = road[s].reduce((a, b) => (Math.hypot(b[0] - x, b[1] - z) < Math.hypot(a[0] - x, a[1] - z) ? b : a));
        y = lerp(near[2], y, smoothstep(9, 42, Math.hypot(near[0] - x, near[1] - z)));
      }
      return [x, z, y];
    });
  });

  for (const side of ['red', 'black'] as const) {
    const stops: [number, string][] = CROSS.filter((c) => c[1] === 'meet').map(([v]) => [v, meet(v)]);
    CUTS.forEach((c, i) => {
      if (c.from === side) stops.push([c.v0, `a${i}`]);
      if (c.to === side) stops.push([c.v1, `b${i}`]);
    });
    stops.push([0, 'm0'], [L, meet(L)]);
    stops.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < stops.length - 1; i++) {
      const [[v0, from], [v1, to]] = [stops[i], stops[i + 1]];
      const n = Math.max(4, Math.round((v1 - v0) / 3));
      const points = Array.from({ length: n + 1 }, (_, k) => at(side, v0 + ((v1 - v0) * k) / n));
      const way: Way = { name: `${side} ${from}`, mark: side, from, to, half: 9, points };
      const total = long(points);
      // The bridge goes on until the lower road and its banks are clear of it.
      const over = CROSS.find(([v, kind]) => kind === 'bridge' && v > v0 && v < v1 && lift(side, v) > 0);
      if (over) {
        const other = road[side === 'red' ? 'black' : 'red'];
        let d = 0;
        points.forEach((p, k) => {
          if (k) d += flat(points[k - 1], p);
          if (flat(p, at(side, over[0])) > 80 || !other.some((q) => flat(p, q) < 23)) return;
          way.deck = [way.deck?.[0] ?? d, d];
        });
      }
      const crossed = (p: P): boolean => blocked(p) || cuts.some((c) => c.some((q) => flat(q, p) < 34));
      const part = SPLITS.reduce((n, v) => (v <= v0 ? v : n), 0);
      // Black has the ramps.
      if (side === 'black') way.kickers = kickers(points, 230, 110, 2, 75, crossed);
      const every = STRIPS[part][side];
      way.strips = [];
      for (let d = 70; every && d < total - 45; d += every) {
        // Nobody should be flung off a ramp by a boost.
        const near = way.kickers?.some((q) => d > q.d - 55 && d < q.d + 45) || (way.deck && d > way.deck[0] - 10 && d < way.deck[1] + 10);
        if (!near) way.strips.push({ d, lane: way.strips.length % 2 ? 4 : -4, top: 1.3 });
      }
      ways.push(way);
    }
  }
  CUTS.forEach((c, i) => {
    const total = long(cuts[i]);
    const way: Way = { name: `cut ${i}`, mark: 'cut', from: `a${i}`, to: `b${i}`, half: c.half, points: cuts[i], pull: c.pull };
    if (c.gap) {
      way.gap = { d: total * c.gap, length: 20, ramp: 18, rise: 2.6 };
      way.strips = [{ d: total * c.gap - 46, lane: 0, top: 1.12 }];
    }
    if (c.ledge) way.ledge = [total * c.ledge[0], total * c.ledge[1]];
    if (c.rough) {
      // Waves of packed snow, one after the other.
      let d = 0;
      way.points = cuts[i].map((p, k) => {
        if (k) d += flat(cuts[i][k - 1], p);
        const on = smoothstep(0.42, 0.46, d / total) * (1 - smoothstep(0.62, 0.66, d / total));
        return [p[0], p[1], p[2] + on * 0.55 * (1 - Math.cos((d / 13) * Math.PI * 2))];
      });
    }
    ways.push(way);
  });
  {
    const { v0, v1, bow } = PARK;
    const points = Array.from({ length: 271 }, (_, i): P => {
      const t = i / 270;
      const v = lerp(v0, v1, t);
      return [lerp(centre(v0), centre(v1), t) + bow * Math.sin(Math.PI * t) ** 0.85, toZ(v), slope(v)];
    });
    const total = long(points);
    const way: Way = { name: 'park', mark: 'park', from: meet(v0), to: meet(v1), half: 11, points };
    way.kickers = kickers(points, 108, 95, 2.9, 70, blocked);
    way.strips = way.kickers!.filter((_, i) => i % 3 === 0).map((k, i) => ({ d: k.d - 34, lane: i % 2 ? 3.5 : -3.5, top: 1.2 }));
    if (total > 0) ways.push(way);
  }
  ways.push({ name: 'finish', mark: 'none', from: meet(L), to: 'end', half: 14, points: straight(L, END) });

  const rows: Rows = { red: new Float32Array(L + 1).fill(NaN), black: new Float32Array(L + 1).fill(NaN), park: new Float32Array(L + 1).fill(NaN) };
  for (const w of ways) {
    if (w.mark !== 'red' && w.mark !== 'black' && w.mark !== 'park') continue;
    for (let i = 1; i < w.points.length; i++) {
      const [a, b] = [w.points[i - 1], w.points[i]];
      for (let v = Math.ceil(toV(a[1])); v <= toV(b[1]); v++) if (v >= 0 && v <= L) rows[w.mark][v] = lerp(a[0], b[0], (v - toV(a[1])) / (toV(b[1]) - toV(a[1]) || 1));
    }
  }
  return { net: { ways, places, finish }, rows };
}

const { net, rows } = build();

/** How deep the drop between the roads is here, in metres, and whether it is a lake. */
function drop(x: number, v: number): { deep: number; lake: boolean } {
  for (let i = 0; i < SPLITS.length; i++) {
    const far = v - SPLITS[i];
    if (far < 0 || far > 150) continue;
    const row = Math.floor(v);
    const all = [rows.red[row], rows.black[row], rows.park[row]].filter((q) => !Number.isNaN(q)).sort((a, b) => a - b);
    for (let k = 1; k < all.length; k++) {
      if (x <= all[k - 1] || x >= all[k]) continue;
      const edge = Math.min(x - all[k - 1], all[k] - x) - 12 + noise(x * 0.11, v * 0.11) * 1.5;
      return { deep: 13 * smoothstep(0, 5, edge) * (1 - smoothstep(118, 146, far)), lake: i % 2 === 1 };
    }
  }
  return { deep: 0, lake: false };
}

function land(x: number, z: number): number {
  const v = toV(z);
  let y = slope(v);
  const off = Math.abs(x - centre(v));
  // Small hills everywhere, and higher ground at both sides of the mountain.
  y += fbm(x * 0.013 + 7, z * 0.013, 3) * lerp(7, 22, smoothstep(90, 330, off)) + noise(x * 0.08, z * 0.08) * 0.5;
  const rim = Math.min(HALF_X - Math.abs(x), z + HALF_Z, HALF_Z - z) + fbm(x * 0.02, z * 0.02) * 26;
  y += (1 - smoothstep(6, 74, rim)) * 46;
  const { deep, lake } = drop(x, v);
  if (deep > 0) y = lerp(y, slope(v) - deep + (lake ? 0 : fbm(x * 0.06, z * 0.06) * 3), smoothstep(0, 2, deep));
  return y;
}

/** The snow gets thinner on the way down, then turns to slush, and is gone at the bottom. Everything changes gradually. */
export const snowAt = (z: number): number => 1 - smoothstep(3350, 4350, toV(z));
export const iceAt = (z: number): number => smoothstep(1650, 2150, toV(z)) * (1 - smoothstep(3050, 3500, toV(z)));
const mudAt = (z: number): number => smoothstep(3500, 4350, toV(z));

function scatter({ track, r, roadDist, slope: steep, add, put }: Scatter): void {
  for (let i = 0; i < 15000; i++) {
    const x = (r() * 2 - 1) * (HALF_X - 10);
    const z = (r() * 2 - 1) * (HALF_Z - 10);
    const [pick, size] = [r(), r()];
    const v = toV(z);
    if (roadDist(x, z) < 6 || steep(x, z) > 0.7 || drop(x, v).deep > 0.5) continue;
    // Trees grow in groups, and there are more of them further down.
    const wood = smoothstep(-0.25, 0.25, fbm(x * 0.011 + 90, z * 0.011)) * lerp(0.35, 0.8, smoothstep(200, 2400, v));
    if (pick < wood * 0.55) add(v > 4250 && size > 0.6 ? 'tree' : v + (r() - 0.5) * 900 < 3700 ? 'snowpine' : 'pine', x, z, 0.9 + size * 0.8);
    else if (pick > 0.95) add('rock', x, z, 0.8 + size * size * 2.6, 0.3);
    else if (v > 4100 && pick > 0.82) add('bush', x, z, 0.6 + size * 0.7);
  }
  // Posts show which road this is, and where its edges are.
  for (const w of track.routes) {
    const mark = net.ways[track.routes.indexOf(w)].mark;
    const kind = mark === 'none' ? 'post-orange' : `post-${mark}`;
    const every = Math.round((mark === 'cut' ? 12 : 16) / w.step);
    w.samples.forEach((p, i) => {
      if (i % every || p.deck || !p.solid) return;
      for (const side of [-1, 1]) {
        const out = (p.half + 0.7) * side;
        const [x, z] = [p.x - p.tz * out, p.z + p.tx * out];
        if (roadDist(x, z) > 0.3) put(kind, x, z, Math.atan2(p.tx, p.tz));
      }
    });
    // Snowmen stand at the edge of the road, where somebody who wants to hit one can.
    if (mark === 'none' || mark === 'cut') continue;
    for (let i = 30; i < w.samples.length - 20; i += 38) {
      const p = w.samples[i];
      const out = (p.half - 1.2) * (r() < 0.5 ? -1 : 1);
      const [x, z] = [p.x - p.tz * out, p.z + p.tx * out];
      if (r() < 0.55 && !p.deck && snowAt(z) > 0.5) put('snowman', x, z, Math.atan2(-p.tx, -p.tz), 0.9 + r() * 0.3);
    }
  }
}

export const snowpark: MapData = {
  name: 'Snow Park',
  line: 'One way down. Pick a side before the mountain does.',
  half: [HALF_X, HALF_Z],
  net,
  main: { points: [], half: 9 },
  branches: [],
  river: [],
  startS: 62,
  land,
  grip: (_, z) => {
    const v = toV(z);
    const snow = lerp(0.8, 0.58, smoothstep(1650, 2150, v));
    return lerp(lerp(snow, 0.72, smoothstep(3050, 3500, v)), 0.98, smoothstep(3700, 4400, v));
  },
  ground: ({ x, z, road }) => {
    const v = toV(z);
    const { deep, lake } = drop(x, v);
    const green = smoothstep(3900, 4500, v + fbm(x * 0.02, z * 0.02) * 500);
    return [road * mudAt(z) * 0.75, green, lake && deep > 11 ? 1 : 0];
  },
  surface: (_, x, z) => (mudAt(z) > 0.45 ? 'mud' : iceAt(z) > 0.5 && noise(x * 0.05, z * 0.05) > -0.4 ? 'ice' : 'snow'),
  strips: [],
  scatter,
  shapes: {
    ...Object.fromEntries(['post-red', 'post-black', 'post-park', 'post-cut', 'post-orange', 'snowman'].map((k) => [k, { solid: 'breaks' as const }])),
    snowpine: { solid: 'trunk', radius: 0.36, half: 2.6, lift: 2.4 },
  },
};
