import * as THREE from 'three';
import { quality } from '../surface';
import { geometryOf, type Piece } from './load';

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

/** From these distances on a vehicle has fewer and fewer triangles, in metres. */
const FAR = [0, 9, 24, 62];
export const farther = (): number[] => FAR.map((d) => d * (quality.fine ? 1 : 0.5));
/** The same thing in a few shapes, of which only the one for its distance is drawn. */
export function levels(shapes: THREE.BufferGeometry[], material: THREE.Material, shadow = true, far = farther()): { lod: THREE.LOD; meshes: THREE.Mesh[] } {
  const lod = new THREE.LOD();
  const meshes = shapes.map((g, i) => {
    const m = new THREE.Mesh(g, material);
    m.castShadow = m.receiveShadow = shadow;
    lod.addLevel(m, far[i], 0.08);
    return m;
  });
  return { lod, meshes };
}
