import { clamp, lerp, smoothstep } from '../../noise';
import { curve } from '../../track';
import type { Gap, MapData, P, Patch, Side, Way } from '../map';
import { ridges, type Ridge } from './rocks';
import { cover, HALF, HOME, HOUSES, land, offPad, PAD, PALMS, STATION, WALL, WOOD } from './survey';

/** What both races on the headland share: how a line that was drawn on the map becomes a road, and everything that stands beside it. */
export type XZ = [number, number];
/** The line was drawn by hand on a map with one point for each real metre. This is where its corner lies, and how much smaller the game is. */
export const [LEFT, TOP, SIZE] = [-2532.7, 1980.25, 0.68182];
export const g = ([x, y]: XZ): XZ => [(x + LEFT) * SIZE, (y - TOP) * SIZE];
const LOW = 3.9;
/** A place on the concrete of the radar station, in metres from its middle, as one on the drawing. */
export const pad = (x: number, z: number): XZ => [(PAD.x + x) / SIZE - LEFT, (PAD.z + z) / SIZE + TOP];

/** Where roads meet: the place on the drawing, and the height, if it is not that of the land. */
export type Nodes = Record<string, [at: XZ, y?: number]>;

interface Jump { at: XZ; rise: number; ramp?: number; land?: number }
/** A hole to leap over. With a `drop` the other side is so much lower, and falls on from there. */
interface Hole { at: XZ; long: number; rise: number; ramp?: number; drop?: number; fall?: number; deep?: number }
export interface Plan extends Partial<Pick<Way, 'half' | 'mark' | 'colour' | 'ground' | 'bank' | 'pull' | 'rails' | 'widths'>> {
  name: string; from: string; to: string;
  /** Where the road is how wide to each side. */
  wide?: [at: XZ, half: number][];
  /** The points between both ends, on the drawing. */
  line: XZ[];
  start?: Side;
  /** How far the land is smoothed along the road, in metres. */
  soft?: number;
  /** How steep it may be. */
  steep?: number;
  /** The height at some parts of its length, from 0 to 1, in place of the land. */
  set?: [number, number][];
  /** The road ends on a ramp that is so much higher. */
  lip?: { rise: number; long: number };
  jumps?: Jump[]; holes?: Hole[]; boosts?: { at: XZ; lane?: number; top?: number }[]; patches?: { ground: string; from: XZ; to: XZ; fade?: number }[];
}
const table = (t: [number, number][], f: number): number => {
  const i = t.findIndex((q) => q[0] > f);
  if (i <= 0) return t[i < 0 ? t.length - 1 : 0][1];
  const [a, b] = [t[i - 1], t[i]];
  return lerp(a[1], b[1], smoothstep(0, 1, (f - a[0]) / (b[0] - a[0])));
};
const length = (p: P[]): number => p.reduce((n, q, i) => (i ? n + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);

/** Takes the kinks out of a line that was drawn by hand. Both ends stay where they are. */
function round(line: XZ[]): XZ[] {
  for (let n = 0; n < 2; n++) line = line.map(([x, z], i) => {
    const reach = Math.min(i, line.length - 1 - i, 400);
    let [a, b, much] = [0, 0, 0];
    for (let k = -reach; k <= reach; k++) {
      const [u, v] = line[i + k];
      const e = Math.exp(-((u - x) ** 2 + (v - z) ** 2) / 90);
      if (e < 0.01) continue;
      [a, b, much] = [a + u * e, b + v * e, much + e];
    }
    return [a / much, b / much];
  });
  return line;
}
/** The height along a road that is nowhere steeper than `steep`. Both of its ends stay as high as they are. */
function gentle(y: number[], far: number[], steep: number): number[] {
  const sweep = (by: (a: number, b: number) => number, sign: number): number[] => {
    const out = [...y];
    for (let i = 1; i < out.length; i++) out[i] = by(out[i], out[i - 1] + sign * steep * (far[i] - far[i - 1]));
    for (let i = out.length - 2; i >= 0; i--) out[i] = by(out[i], out[i + 1] + sign * steep * (far[i + 1] - far[i]));
    return out;
  };
  const [lo, hi, all] = [sweep(Math.min, 1), sweep(Math.max, -1), far[far.length - 1]];
  const [ya, yb] = [y[0], y[y.length - 1]];
  return y.map((_, i) => {
    const [a, b] = [steep * far[i], steep * (all - far[i])];
    return clamp((lo[i] + hi[i]) / 2, Math.max(ya - a, yb - b), Math.min(ya + a, yb + b));
  });
}
/** Makes the roads between some places. */
export function drawn(nodes: Nodes): (plan: Plan) => Way {
  const nodeY = new Map<string, number>();
  function high(n: string): number {
    const known = nodeY.get(n);
    if (known !== undefined) return known;
    const [at, y] = nodes[n];
    const [x, z] = g(at);
    let [sum, count] = [0, 0];
    for (let a = -24; a <= 24; a += 6) for (let b = -24; b <= 24; b += 6) { sum += Math.max(LOW, land(x + a, z + b)); count++; }
    nodeY.set(n, y ?? sum / count);
    return nodeY.get(n)!;
  }
  function road({ name, from, to, line, start, steep = 0.24, soft = 16, set, lip, jumps = [], holes = [], boosts = [], patches = [], wide, ...rest }: Plan): Way {
    const xz = round(curve([nodes[from][0], ...line, nodes[to][0]].map((p): P => [...g(p), 0])).map(([x, z]): XZ => [x, z]));
    const far = [0];
    xz.forEach((p, i) => { if (i) far.push(far[i - 1] + Math.hypot(p[0] - xz[i - 1][0], p[1] - xz[i - 1][1])); });
    const all = far[far.length - 1];
    const [ya, yb] = [high(from), high(to)];
    const raw = gentle(xz.map(([x, z], i) => (i === 0 ? ya : i === xz.length - 1 ? yb : set ? table(set, far[i] / all) : Math.max(LOW, land(x, z)))), far, steep);
    const points = xz.map(([x, z], i): P => {
      let [sum, much] = [0, 0];
      for (let k = -3 * soft; k <= 3 * soft; k += 2) {
        const d = far[i] + k;
        const e = Math.exp(-(k * k) / (2 * soft * soft));
        sum += e * (d < 8 ? ya : d > all - 8 ? yb : raw[clamp(Math.round((d / all) * (raw.length - 1)), 0, raw.length - 1)]);
        much += e;
      }
      return [x, z, lerp(yb, lerp(ya, sum / much, smoothstep(4, 46, far[i])), smoothstep(4, 46, all - far[i]))];
    });
    if (lip) points.forEach((p, i) => { p[2] += lip.rise * Math.max(0, 1 - (all - far[i]) / lip.long) ** 1.6; });
    /** How far along the road the place is that is nearest to one on the drawing. */
    const d = (at: XZ): number => {
      const [x, z] = g(at);
      let best = 0;
      xz.forEach((p, i) => { if (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(xz[best][0] - x, xz[best][1] - z)) best = i; });
      return Math.round(far[best]);
    };
    // The road is level before a leap, and lands level or on a slope.
    for (const h of holes) {
      const [lip, edge] = [d(h.at), d(h.at) + h.long];
      const top = points[far.findIndex((f) => f >= lip - 12)][2];
      points.forEach((p, i) => {
        const f = far[i];
        const want = f <= lip ? top : top - (h.drop ?? 0) * Math.min(1, (f - lip) / h.long) - Math.max(0, f - edge) * (h.drop ? h.fall ?? 0.22 : 0);
        p[2] = lerp(p[2], want, smoothstep(lip - 62, lip - 26, f) * (1 - smoothstep(Math.min(edge + 22, all - 30), Math.min(edge + 66, all - 3), f)));
      });
    }
    return {
      name, mark: 'none', half: 6.5, bank: 4, ...rest, ...(wide && { widths: wide.map(([at, half]): [number, number] => [d(at), half]) }), from, to, points, start,
      // Everything is thrown much higher than a real bump in a field would do it.
      kickers: jumps.map((j) => ({ d: d(j.at), rise: j.rise * (j.rise > 1.7 ? 1.45 : 1.25), ramp: (j.ramp ?? 16) + 5, land: (j.land ?? 20) + 10 })),
      gaps: holes.map((h): Gap => ({ d: d(h.at), length: h.long, ramp: h.ramp ?? 18, rise: h.rise, deep: h.deep ?? 7 })),
      strips: boosts.map((b) => ({ d: d(b.at), lane: b.lane ?? 0, top: b.top ?? 1.2 })),
      patches: patches.map((p): Patch => ({ ground: p.ground, from: d(p.from), to: d(p.to), fade: p.fade ?? 12 })),
    };
  }
  return road;
}

/** A solid block that stands at a place, from some metres below the ground up to `high` metres above it. */
function block(x: number, z: number, yaw: number, wide: number, long: number, y: number, high: number): Float32Array {
  const out: number[] = [];
  for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) for (const u of [-3, high]) out.push(x + a * wide * Math.cos(yaw) + b * long * Math.sin(yaw), y + u, z - a * wide * Math.sin(yaw) + b * long * Math.cos(yaw));
  return Float32Array.from(out);
}
const stones = new WeakMap<readonly Way[], Ridge[]>();
/** The ridges of rock on the shore, with room for every road. */
export function shoreRocks(ways: readonly Way[]): Ridge[] {
  const known = stones.get(ways);
  if (known) return known;
  const near = new Map<string, [number, number, number][]>();
  for (const w of ways) for (const [x, z] of w.points) {
    const key = `${Math.floor(x / 24)},${Math.floor(z / 24)}`;
    (near.get(key) ?? near.set(key, []).get(key)!).push([x, z, w.half + 1]);
  }
  const all = ridges((x, z) => {
    let best = 40;
    const [u, v] = [Math.floor(x / 24), Math.floor(z / 24)];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [px, pz, half] of near.get(`${u + a},${v + b}`) ?? []) best = Math.min(best, Math.hypot(px - x, pz - z) - half);
    return best;
  });
  stones.set(ways, all);
  return all;
}
/** The radar station, and every house that somebody can reach who leaves the road. */
export function solids(ways: readonly Way[]): Float32Array[] {
  const out = Object.values(STATION).map(({ x, z, yaw, size: [w, h, l] }) => block(PAD.x + x, PAD.z + z, yaw, w, l, PAD.y, h));
  out.push(block(HOME.x, HOME.z, 0, HOME.half[0] * 2, HOME.half[1] * 2, land(HOME.x, HOME.z), 5));
  for (const [from, to] of WALL.runs) for (let z = from; z < to; z += 6) { const end = Math.min(to, z + 6); out.push(block(WALL.x, (z + end) / 2, 0, 0.5, end - z, land(WALL.x, (z + end) / 2), WALL.high)); }
  for (const [x, z] of PALMS) out.push(block(x, z, 0, 0.5, 0.5, land(x, z), 3));
  for (const { x, z, yaw, wide, long } of HOUSES) {
    let near = Infinity;
    for (const w of ways) for (const [a, b] of w.points) near = Math.min(near, Math.hypot(a - x, b - z) - w.half);
    const size = Math.hypot(wide, long) / 2;
    if (near < size + 30 && near > size + 1 && offPad(x, z) >= 16) out.push(block(x, z, yaw, wide, long, land(x, z), 5));
  }
  // Rocks that lie in the sea or far from the road are only drawn.
  for (const q of shoreRocks(ways)) if (ways.some((w) => w.points.some(([a, b]) => Math.hypot(a - q.x, b - q.z) < 26))) out.push(block(q.x, q.z, q.yaw, q.wide * 0.8, q.long * 0.86, q.y, q.high * 0.72));
  return out;
}


/** Where two roads lead to the same place, it is as far along the race as the middle of both. A lap ends where it starts, and a road that leads one way ends so many metres `after` the line. */
export function joined(ways: Way[], starts: string[], after?: number): NonNullable<MapData['net']> {
  const places: Record<string, number> = Object.fromEntries(starts.map((n) => [n, 0]));
  let end = 0;
  for (const { to, start } of ways) {
    if (start) continue;
    const into = ways.filter((w) => w.to === to && !w.start);
    end = into.reduce((sum, w) => sum + places[w.from] + length(w.points), 0) / into.length;
    if (!starts.includes(to)) places[to] = end;
  }
  return { ways, places, finish: after === undefined ? end : Math.round(end - after), ...(after === undefined && { loop: true }) };
}

/** The land, the grounds and the plants. */
export const HEADLAND = {
  half: HALF, look: 'killard', drowns: true,
  grounds: {
    concrete: { grip: 1.08, colour: '#a19e94' }, ford: { grip: 0.96, colour: '#b9a982', dust: '#dff3fa' }, tar: { grip: 1.1, colour: '#4b4d52' }, grass: { grip: 0.86, colour: '#6f9a3e' }, humps: { grip: 0.86, colour: '#6f9a3e', bumps: { rise: 0.6, every: 17 } },
    shingle: { grip: 0.88, colour: '#a59a86' }, rock: { grip: 1.02, colour: '#6d6a66' }, bog: { grip: 0.72, top: 0.84, colour: '#5f6d33', sound: 'mud' },
    sand: { grip: 0.8, top: 0.92, colour: '#dcc48d' }, wetsand: { grip: 0.9, colour: '#a08d68' }, dirt: { grip: 0.95, colour: '#8c6a45' },
  },
  main: { points: [], half: 7.5 }, branches: [], river: [], land,
  ground: ({ x, z, road: on }) => { const [sand, rock] = cover(x, z); return [0, offPad(x, z) < 1 ? 0 : clamp(1 - (sand + rock) * 1.6, 0, 1) * (1 - on), 0]; },
  surface: () => 'dirt', strips: [],
  scatter: ({ r, add, roadDist }) => {
    // One tree next to the other, with room for the track and for nothing else.
    for (let x = WOOD.x[0]; x < WOOD.x[1]; x += 4.4) for (let z = WOOD.z[0]; z < WOOD.z[1]; z += 4.4) {
      const [a, b] = [x + (r() - 0.5) * 2.8, z + (r() - 0.5) * 2.8];
      const size = 0.85 + r() * 0.5;
      if (roadDist(a, b) > 1.8 && Math.abs(a - HOME.x) + Math.abs(b - HOME.z) > 17) add('tree', a, b, size, 0.1);
    }
    for (let i = 0; i < 26000; i++) {
      const [x, z, size] = [(r() * 2 - 1) * (HALF[0] - 20), (r() * 2 - 1) * (HALF[1] - 20), r()];
      const [sand, rock, rough] = cover(x, z);
      if (land(x, z) < 2.2 || roadDist(x, z) < 4 || offPad(x, z) < 6) continue;
      if (rock > 0.6) { if (i % 3 === 0) add('rock', x, z, 0.35 + size * size * 1.1, 0.2); }
      else if (rough > 0.6 && sand < 0.1 && i % 3) add('bush', x, z, 0.6 + size * 0.9, 0.1);
    }
  },
} satisfies Partial<MapData>;
