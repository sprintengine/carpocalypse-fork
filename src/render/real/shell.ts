import * as THREE from 'three';
import type { VehicleKind } from '../../sim/vehicle';
import { geometryOf, modelOf, type ModelName, type Piece } from './load';
import { blueprint } from './soft/body';
import { METAL } from './soft/crash';
import { lay } from './soft/plan';

/** The shapes of one kind of vehicle, which all vehicles of that kind share. */
export interface Shell {
  plan: Plan;
  /** Where every point of the web of metal is when nothing is bent. */
  rest: Float32Array;
  body: THREE.BufferGeometry[];
  glass: THREE.BufferGeometry | null;
  wheel: THREE.BufferGeometry[];
  /** What the shapes of the suspension look like. The bike has none. */
  disc: THREE.BufferGeometry[];
  spring: THREE.BufferGeometry;
  rod: THREE.BufferGeometry;
}
export interface Hub { front: boolean; side: number; z: number; arms: number[]; rod: number; spring: number; own: number[]; home: [number, number, number]; r: number; wide: number }
interface Plan {
  nodes: { part: string; p: [number, number, number]; tag?: string }[];
  beams: { a: number; b: number }[];
  parts: Record<string, number[]>;
  wheels: Hub[];
}

export const MODEL: Record<VehicleKind, ModelName> = { buggy: 'car', jeep: 'jeep', truck: 'truck', tanker: 'tanker', bike: 'bike' };
/** Of these parts even the iron is painted, so that a vehicle shows its colour from afar. */
const PAINTED = /^(door|wing|flare|tank)/;
/** And these have no panel in the colour of the stripes. */
const PLAIN = /^(bonnet|roof)/;
const painted = (p: Piece): Piece => (PAINTED.test(p.name) || PLAIN.test(p.name) ? { ...p, mat: p.mat.map((m) => ((m === 1 && !PLAIN.test(p.name)) || (m === 15 && PLAIN.test(p.name)) ? 0 : m)) } : p);
const LOOSE = ['rider', 'glass', 'wheel', 'disc', 'spring', 'rod'];
const shells = new Map<VehicleKind, Shell>();

/** One shape for each distance. They share their points, and only have their own lists of triangles. */
export function steps(p: Pick<Piece, 'pos' | 'nor' | 'surf' | 'mat'>, lists: Uint32Array[], more: Record<string, THREE.BufferAttribute> = {}): THREE.BufferGeometry[] {
  const first = geometryOf({ ...p, idx: lists[0] });
  for (const [name, a] of Object.entries(more)) first.setAttribute(name, a);
  first.computeBoundingSphere();
  return lists.map((idx, i) => {
    if (!i) return first;
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(first.attributes)) g.setAttribute(name, a);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = first.boundingSphere;
    return g;
  });
}
const listsOf = (p: Piece): Uint32Array[] => [p.idx, ...p.lods];

/** Finds what hangs together: every corner gets the number of its lump. Corners in the same place count as one. */
export function lumps(p: Pick<Piece, 'n' | 'pos' | 'idx'>): Int32Array {
  const up = Int32Array.from({ length: p.n }, (_, i) => i);
  const find = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  const seen = new Map<number, number>();
  for (let i = 0; i < p.n; i++) {
    // Models are less than ten metres long, so three numbers of 17 bits hold a place to a fifth of a millimetre or better.
    const [x, y, z] = [0, 1, 2].map((k) => Math.round((p.pos[i * 3 + k] + 5) * 5000));
    const key = (x * 131072 + y) * 131072 + z;
    const same = seen.get(key);
    if (same === undefined) seen.set(key, i);
    else up[find(i)] = find(same);
  }
  for (let t = 0; t < p.idx.length; t += 3) {
    const a = find(p.idx[t]);
    up[find(p.idx[t + 1])] = a;
    up[find(p.idx[t + 2])] = a;
  }
  return up.map((_, i) => find(i));
}

/** Hangs every corner on the four nearest points of its own piece. */
function bind(p: Piece, plan: Plan, rest: Float32Array, I: Float32Array, W: Float32Array, at: number): void {
  const own = (plan.parts[p.name === 'glass' ? 'chassis' : p.name] ?? plan.parts.chassis).filter((i) => plan.nodes[i].tag !== 'mount');
  const [far, who] = [new Float64Array(5), new Int32Array(5)];
  for (let i = 0; i < p.n; i++) {
    const [x, y, z] = [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]];
    far.fill(1e9);
    who.fill(own[0]);
    for (const q of own) {
      const d = (rest[q * 3] - x) ** 2 + (rest[q * 3 + 1] - y) ** 2 + (rest[q * 3 + 2] - z) ** 2;
      if (d >= far[4]) continue;
      let k = 4;
      for (; k && d < far[k - 1]; k--) {
        far[k] = far[k - 1];
        who[k] = who[k - 1];
      }
      far[k] = d;
      who[k] = q;
    }
    const end = 1 / (Math.sqrt(far[4]) + 0.0301);
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const w = Math.max(0, 1 / (Math.sqrt(far[k]) + 0.03) - end) ** 2 + 1e-6;
      sum += w;
      I[(at + i) * 4 + k] = who[k];
      W[(at + i) * 4 + k] = w;
    }
    for (let k = 0; k < 4; k++) W[(at + i) * 4 + k] /= sum;
  }
  // Spikes, mirrors, lamps and bolts are hard: each one moves as a whole.
  const lump = lumps(p);
  const sets = new Map<number, number[]>();
  for (let i = 0; i < p.n; i++) {
    const l = sets.get(lump[i]);
    if (l) l.push(i);
    else sets.set(lump[i], [i]);
  }
  for (const v of sets.values()) {
    const [lo, hi] = [[9, 9, 9], [-9, -9, -9]];
    for (const i of v) for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p.pos[i * 3 + k]);
      hi[k] = Math.max(hi[k], p.pos[i * 3 + k]);
    }
    if (Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) > 0.42) continue;
    let [best, near] = [v[0], 9];
    for (const i of v) {
      const d = Math.hypot(...[0, 1, 2].map((k) => p.pos[i * 3 + k] - (lo[k] + hi[k]) / 2));
      if (d < near) [near, best] = [d, i];
    }
    const [who4, w4] = [I.slice((at + best) * 4, (at + best) * 4 + 4), W.slice((at + best) * 4, (at + best) * 4 + 4)];
    for (const i of v) {
      I.set(who4, (at + i) * 4);
      W.set(w4, (at + i) * 4);
    }
  }
}

/** Makes one long list out of the points of many parts. */
export function join(parts: Piece[]): Piece {
  const n = parts.reduce((a, p) => a + p.n, 0);
  const all: Piece = { name: 'all', n, pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), surf: new Float32Array(n * 2), mat: new Float32Array(n), uv: null, idx: new Uint32Array(), lods: [] };
  const many = Math.max(...parts.map((p) => p.lods.length + 1));
  let at = 0;
  const lists = Array.from({ length: many }, (_, k) => new Uint32Array(parts.reduce((a, p) => a + (listsOf(p)[k] ?? listsOf(p).at(-1)!).length, 0)));
  const ends = lists.map(() => 0);
  for (const p of parts) {
    all.pos.set(p.pos, at * 3);
    all.nor.set(p.nor, at * 3);
    all.surf.set(p.surf, at * 2);
    all.mat.set(p.mat, at);
    lists.forEach((list, k) => {
      for (const i of listsOf(p)[k] ?? listsOf(p).at(-1)!) list[ends[k]++] = i + at;
    });
    at += p.n;
  }
  [all.idx, ...all.lods] = lists;
  return all;
}

export function shellOf(kind: VehicleKind): Shell {
  const old = shells.get(kind);
  if (old) return old;
  const files = modelOf(MODEL[kind]);
  const common = modelOf('car');
  const plan = (kind === 'buggy' ? blueprint() : lay(METAL[kind])) as unknown as Plan;
  const rest = Float32Array.from(plan.nodes.flatMap((q) => q.p));
  const skin = (parts: Piece[]): THREE.BufferGeometry[] => {
    const all = join(parts);
    const [I, W] = [new Float32Array(all.n * 4), new Float32Array(all.n * 4)];
    let at = 0;
    for (const p of parts) {
      bind(p, plan, rest, I, W, at);
      at += p.n;
    }
    return steps(all, listsOf(all), { aI: new THREE.BufferAttribute(I, 4), aW: new THREE.BufferAttribute(W, 4) });
  };
  const wheel = kind === 'bike' ? files.wheel : common.wheel;
  const s: Shell = {
    plan, rest,
    body: skin(Object.values(files).filter((p) => !LOOSE.includes(p.name)).map(painted)),
    glass: files.glass ? skin([files.glass])[0] : null,
    wheel: steps(wheel, listsOf(wheel)),
    disc: steps(common.disc, listsOf(common.disc)),
    spring: steps(common.spring, [common.spring.lods[0]])[0],
    rod: steps(common.rod, [common.rod.idx])[0],
  };
  shells.set(kind, s);
  return s;
}
