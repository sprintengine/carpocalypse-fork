import { clamp, fbm, lerp, noise, smoothstep } from './noise';

/**
 * The canyon circuit. Everything here is plain data and maths with no browser code, so a server can run it too.
 * X runs from left to right, Z runs towards the viewer, and Y is up. Units are metres.
 */
export const WORLD = { halfX: 400, halfZ: 290, cell: 2 };
export const WATER_Y = 2;
const NX = (WORLD.halfX * 2) / WORLD.cell;
const NZ = (WORLD.halfZ * 2) / WORLD.cell;
export const GRID = { nx: NX, nz: NZ };

type P = [x: number, z: number, y: number];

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
  /** The fastest speed that a bot should carry here. */
  vmax: number;
}

export interface Route {
  name: string;
  closed: boolean;
  samples: Sample[];
  step: number;
  s0: number;
  s1: number;
}

interface Jump {
  at: P;
  gap: number;
  ramp: number;
  rise: number;
  landRise: number;
  land: number;
}

const MAIN: P[] = [
  [-156, 195, 8], [0, 214, 8], [143, 208, 9], [260, 169, 13], [318, 91, 21], [325, 0, 32], [305, -91, 41],
  [247, -169, 47], [143, -201, 47], [40, -195, 43], [-65, -195, 35], [-169, -182, 28], [-260, -130, 22],
  [-305, -40, 15], [-299, 50, 8], [-284, 128, 1.3], [-234, 182, 6],
];
const RIVER_JUMP: P[] = [
  [-100, 203, 8], [-40, 186, 9], [2, 140, 10], [34, 90, 9], [84, 66, 7], [130, 54, 4], [172, 52, 1.3], [226, 78, 8],
  [292, 128, 17],
];
const CLIFF_DROP: P[] = [
  [115, -200, 46], [45, -174, 45], [-12, -156, 44], [-70, -144, 32], [-140, -132, 27], [-200, -138, 25],
  [-250, -137, 22.6],
];

export const RIVER: [number, number][] = [
  [195, -123], [213, -52], [197, 26], [143, 84], [65, 113], [-26, 110], [-117, 91], [-208, 110], [-284, 130],
  [-430, 137],
];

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
      else if (after >= 0 && after < jump.land) p.y += jump.landRise * (1 - after / jump.land);
    }
    // Inside the gap, `y` is the highest that the ground may be, so that no ledge sticks out under the jump.
    const landing = samples.find((p) => p.solid && p.d > lip)!.y;
    for (const p of samples) if (!p.solid) p.y = landing - 3.5;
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

/** Rises from 0 to 1 in three rocky steps, which gives the canyon walls their layers. */
function terrace(t: number): number {
  const steps = 3;
  const v = clamp(t, 0, 1) * steps;
  const i = Math.min(steps - 1, Math.floor(v));
  return (i + smoothstep(0.45, 1, v - i)) / steps;
}

export class Track {
  readonly main: Route;
  readonly branches: Route[];
  readonly length: number;
  /** Heights at the grid corners, indexed by ix * (nz + 1) + iz, which is the order that Rapier wants. */
  /** The middle of the river, from the waterfall to the far edge. */
  readonly river = sampleCurve(RIVER.map(([x, z]) => [x, z, 0] as P), false, 3);
  readonly heights = new Float32Array((NX + 1) * (NZ + 1));
  /** For each grid corner: how much road, mud, grass and wet bank there is, from 0 to 1. */
  readonly masks = new Float32Array((NX + 1) * (NZ + 1) * 4);
  /** How far each grid corner is to the side of the nearest road, for drawing the worn wheel tracks. */
  readonly across = new Float32Array((NX + 1) * (NZ + 1)).fill(30);
  /** Where the start line is along the lap. */
  readonly startS = 34;

  constructor() {
    this.main = buildRoute('main', MAIN, true, 10);
    this.length = this.main.samples.length * this.main.step;
    for (const p of this.main.samples) {
      // Rolling bumps on the low road, and three jumps along the plateau and the forest.
      const wave = (a: number, b: number, amp: number, len: number): void => {
        if (p.s > a && p.s < b) p.y += amp * (0.5 - 0.5 * Math.cos(((p.s - a) / len) * Math.PI * 2));
      };
      wave(230, 326, 1.15, 24);
      wave(884, 920, 2.6, 36);
      wave(1120, 1156, 2.3, 36);
      wave(1236, 1290, 0.9, 18);
    }
    this.branches = [
      buildRoute('river-jump', RIVER_JUMP, false, 8, {
        at: [4, 136, 0], gap: 36, ramp: 26, rise: 5.2, landRise: 3, land: 34,
      }),
      buildRoute('cliff-drop', CLIFF_DROP, false, 10, {
        at: [-16, -155, 0], gap: 26, ramp: 14, rise: 1.2, landRise: 4, land: 36,
      }),
    ];
    for (const b of this.branches) {
      const first = b.samples[0];
      const last = b.samples[b.samples.length - 1];
      b.s0 = this.main.samples[nearestIndex(this.main.samples, first.x, first.z)].s;
      b.s1 = this.main.samples[nearestIndex(this.main.samples, last.x, last.z)].s;
      for (const p of b.samples) p.s = lerp(b.s0, b.s1, p.d / last.d);
    }
    this.buildTerrain();
  }

  private buildTerrain(): void {
    const routes = [this.main, ...this.branches];
    // Buckets of road samples, so that each grid corner looks only at the road near it.
    const B = 32;
    const buckets = new Map<string, { r: number; p: Sample }[]>();
    routes.forEach((route, r) => {
      for (const p of route.samples) {
        const key = `${Math.floor(p.x / B)},${Math.floor(p.z / B)}`;
        let list = buckets.get(key);
        if (!list) buckets.set(key, (list = []));
        list.push({ r, p });
      }
    });
    for (let ix = 0; ix <= NX; ix++) {
      for (let iz = 0; iz <= NZ; iz++) {
        const x = ix * WORLD.cell - WORLD.halfX;
        const z = iz * WORLD.cell - WORLD.halfZ;
        const k = ix * (NZ + 1) + iz;
        let river = Infinity;
        for (const p of this.river) river = Math.min(river, (p.x - x) ** 2 + (p.z - z) ** 2);
        river = Math.sqrt(river) + noise(x * 0.07, z * 0.07) * 2.5;
        let y = naturalHeight(x, z, river);
        const riverT = smoothstep(9, 23, river);
        y = lerp(0.5 + noise(x * 0.15, z * 0.15) * 0.3, y, riverT);

        const near: ({ d: number; p: Sample } | null)[] = routes.map(() => null);
        const bx = Math.floor(x / B);
        const bz = Math.floor(z / B);
        for (let i = bx - 1; i <= bx + 1; i++) {
          for (let j = bz - 1; j <= bz + 1; j++) {
            for (const e of buckets.get(`${i},${j}`) ?? []) {
              const d = Math.hypot(e.p.x - x, e.p.z - z);
              const cur = near[e.r];
              if (!cur || d < cur.d) near[e.r] = { d, p: e.p };
            }
          }
        }
        for (const e of near) {
          if (e && !e.p.solid) y = lerp(Math.min(y, e.p.y), y, smoothstep(e.p.half + 2, e.p.half + 9, e.d));
        }
        const close = near.reduce((a, b) => (b && b.p.solid && (!a || b.d < a.d) ? b : a), null);
        if (close) this.across[k] = clamp(Math.abs((x - close.p.x) * -close.p.tz + (z - close.p.z) * close.p.tx), 0, 30);
        let sumW = 0;
        let sumY = 0;
        let edge = Infinity;
        for (const e of near) {
          if (!e || !e.p.solid) continue;
          // The height between two samples follows the slope of the road.
          const along = (x - e.p.x) * e.p.tx + (z - e.p.z) * e.p.tz;
          if (Math.abs(along) > 1.6 && e.d < 12 && this.isEnd(e.p)) continue;
          const w = 1 / (e.d ** 4 + 1);
          sumW += w;
          sumY += w * e.p.y;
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
        const mud = road * smoothstep(1185, 1215, s) * (1 - smoothstep(1420, 1450, s)) * (near[1] ? 0 : 1);
        const forest = smoothstep(-120, -215, x) * smoothstep(-235, -190, z);
        const bank = (1 - smoothstep(14, 44, river)) * 0.85;
        const patches = smoothstep(0.12, 0.4, fbm(x * 0.018 + 40, z * 0.018, 3));
        this.masks[k * 4] = road;
        this.masks[k * 4 + 1] = mud;
        this.masks[k * 4 + 2] = clamp(Math.max(forest, bank, patches * 0.7), 0, 1);
        this.masks[k * 4 + 3] = 1 - smoothstep(2.2, 4.2, y);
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
    const fx = clamp((x + WORLD.halfX) / WORLD.cell, 0, NX - 1e-4);
    const fz = clamp((z + WORLD.halfZ) / WORLD.cell, 0, NZ - 1e-4);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const k = ix * (NZ + 1) + iz;
    const u = fx - ix;
    const v = fz - iz;
    return lerp(lerp(get(k), get(k + 1), v), lerp(get(k + NZ + 1), get(k + NZ + 2), v), u);
  }

  heightAt(x: number, z: number): number {
    return this.bilinear(x, z, (k) => this.heights[k]);
  }

  /** channel: 0 road, 1 mud, 2 grass, 3 wet. */
  maskAt(x: number, z: number, channel: 0 | 1 | 2 | 3): number {
    return this.bilinear(x, z, (k) => this.masks[k * 4 + channel]);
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

/** The land before the road is cut through it: canyon floor, plateau, cliff walls and mesas. */
function naturalHeight(x: number, z: number, river: number): number {
  const w = fbm(x * 0.012, z * 0.012, 3) * 34;
  let y = 8 + fbm(x * 0.02, z * 0.02, 3) * 7 + noise(x * 0.09, z * 0.09) * 0.7;

  // The northern plateau. It is high in the east, and it steps down towards the forest in the west.
  const top = lerp(21, lerp(29, 47, smoothstep(-52, -22, x + w * 0.15)), smoothstep(-240, -90, x));
  const plateau = terrace((-128 - z + w * 0.35) / 22);
  y = lerp(y, top + fbm(x * 0.03, z * 0.03) * 3, plateau);

  // The wall above the cliff road.
  const east = terrace((x + w * 0.2 - 317 + smoothstep(50, 125, z) * 26) / 26);
  y = lerp(y, Math.max(y, lerp(64, 34, smoothstep(0, 220, z))), east);

  // The big mesa in the middle, with a tower on top.
  const mesa = Math.hypot(x + 20, (z + 38) * 1.25) + w * 0.7;
  y = Math.max(y, lerp(y, 34, terrace((92 - mesa) / 34)));
  y = Math.max(y, lerp(y, 58, terrace((30 - mesa) / 14)));

  // Smaller buttes.
  for (const [bx, bz, r, h] of [[-190, 20, 34, 27], [120, -70, 26, 30], [-60, 150, 13, 17], [120, 150, 28, 22], [215, 100, 20, 24]]) {
    const d = Math.hypot(x - bx, z - bz) + w * 0.35;
    y = Math.max(y, lerp(y, h, terrace((r - d) / (r * 0.5))));
  }

  // Walls around the edge of the world.
  const rim = Math.min(x + 400, 290 - z, z + 290, 400 - x) + w * 0.4;
  y = lerp(y, Math.max(y, 42 + fbm(x * 0.02, z * 0.02) * 30), terrace((44 - rim) / 32) * smoothstep(8, 26, river));
  return y;
}
