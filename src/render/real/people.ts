import * as THREE from 'three';
import { BIKE_POSE, JOINTS, PARTS, PART_SIZE, type Part, type Pose } from '../../sim/ragdoll';
import { SPECS } from '../../sim/vehicle';
import type { Ill } from '../body';
import { markOf, type Livery } from '../vehicles/livery';
import { modelOf, type Piece } from './load';
import { coat, metal, state, type State } from './look';
import { join, lumps, steps } from './shell';
import { levels } from './vehicle';

const LEATHER = '#24272c';
const listsOf = (p: Piece): Uint32Array[] => [p.idx, ...p.lods];
const matrixOf = ({ p, q }: Pose[Part]): THREE.Matrix4 => new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion(q.x, q.y, q.z, q.w), new THREE.Vector3(1, 1, 1));

/** The same piece somewhere else. */
function moved(p: Piece, m: THREE.Matrix4): Piece {
  const [pos, nor] = [new Float32Array(p.pos.length), new Float32Array(p.nor.length)];
  const turn = new THREE.Matrix3().getNormalMatrix(m);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.n; i++) {
    v.fromArray(p.pos, i * 3).applyMatrix4(m).toArray(pos, i * 3);
    v.fromArray(p.nor, i * 3).applyMatrix3(turn).normalize().toArray(nor, i * 3);
  }
  return { ...p, pos, nor };
}

let cut: Record<Part, Piece> | null = null;
/** The rider in ten parts, each seen from its own middle. Every plate and strap goes with the part that it sits on. */
function parts(): Record<Part, Piece> {
  if (cut) return cut;
  const p = modelOf('bike').rider;
  const lump = lumps(p);
  const { wheelR, wheelY } = SPECS.bike;
  const home = Object.fromEntries(PARTS.map((part) => [part, matrixOf(BIKE_POSE[part]).premultiply(new THREE.Matrix4().makeTranslation(0, wheelR - wheelY, 0)).invert()])) as Record<Part, THREE.Matrix4>;
  const boxes = new Map<number, THREE.Box3>();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.n; i++) {
    if (!boxes.has(lump[i])) boxes.set(lump[i], new THREE.Box3());
    boxes.get(lump[i])!.expandByPoint(v.fromArray(p.pos, i * 3));
  }
  const owner = new Map<number, Part>();
  for (const [l, box] of boxes) {
    let near = Infinity;
    for (const part of PARTS) {
      box.getCenter(v).applyMatrix4(home[part]);
      const s = PART_SIZE[part];
      const d = Math.hypot(v.x, Math.max(0, Math.abs(v.y) - s.l / 2), v.z) - s.r * 0.6;
      if (d < near) {
        near = d;
        owner.set(l, part);
      }
    }
  }
  return (cut = Object.fromEntries(PARTS.map((part) => {
    const to = new Map<number, number>();
    const lists = listsOf(p).map((list) => Uint32Array.from([...list].filter((i) => owner.get(lump[i]) === part).map((i) => {
      if (!to.has(i)) to.set(i, to.size);
      return to.get(i)!;
    })));
    const n = to.size;
    const own: Piece = { name: part, n, pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), surf: new Float32Array(n * 2), mat: new Float32Array(n), uv: null, idx: lists[0], lods: lists.slice(1) };
    for (const [from, i] of to) {
      own.pos.set(p.pos.subarray(from * 3, from * 3 + 3), i * 3);
      own.nor.set(p.nor.subarray(from * 3, from * 3 + 3), i * 3);
      own.surf.set(p.surf.subarray(from * 2, from * 2 + 2), i * 2);
      own.mat[i] = p.mat[from];
    }
    return [part, moved(own, home[part])];
  })) as Record<Part, Piece>);
}

const shapes = new Map<string, THREE.BufferGeometry[]>();
const shape = (key: string, make: () => Piece): THREE.BufferGeometry[] => {
  let s = shapes.get(key);
  if (!s) {
    const p = make();
    shapes.set(key, (s = steps(p, listsOf(p))));
  }
  return s;
};
const dressed = (look: Livery, ill: Ill, own: State): THREE.Material => metal(coat(LEATHER, markOf(look), ill), own, false);

/** Somebody who sits still, in one piece. `whole` is false for a driver, whose lower legs nobody can see. */
export function seated(pose: Pose, name: string, look: Livery, ill: Ill, whole = true): { lod: THREE.LOD; meshes: THREE.Mesh[] } {
  return levels(shape(name, () => join(PARTS.filter((part) => whole || !part.startsWith('shin')).map((part) => moved(parts()[part], matrixOf(pose[part]))))), dressed(look, ill, state(0.1)));
}

const FLESH = new THREE.MeshStandardMaterial({ color: '#4a0505', roughness: 0.22 });
const BONE = new THREE.MeshStandardMaterial({ color: '#cfc2a4', roughness: 0.6 });
let raw: [flesh: THREE.BufferGeometry, bone: THREE.BufferGeometry] | null = null;
function stump(r: number, way: number): THREE.Group {
  if (!raw) {
    const ball = new THREE.IcosahedronGeometry(1, 2);
    const p = ball.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 0.82 + 0.3 * Math.abs(Math.sin(p.getX(i) * 6 + p.getY(i) * 9 + p.getZ(i) * 7));
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    ball.computeVertexNormals();
    raw = [ball, new THREE.CylinderGeometry(1, 0.8, 1, 10)];
  }
  const [a, b] = [new THREE.Mesh(raw[0], FLESH), new THREE.Mesh(raw[1], BONE)];
  a.scale.set(r, r * 0.6, r);
  b.scale.set(r * 0.28, 0.09, r * 0.28);
  b.position.y = way * 0.03;
  const g = new THREE.Group().add(a, b);
  g.visible = false;
  return g;
}

/** The ten parts of somebody who has been thrown out, each on its own. */
export interface Limbs {
  parts: Record<Part, THREE.Group>;
  /** How bloody each of them is. */
  blood: Record<Part, THREE.IUniform<number>>;
  /** What shows on both sides where a part has come off. */
  stumps: Partial<Record<Part, [on: THREE.Group, off: THREE.Group]>>;
}
export function limbs(look: Livery, ill: Ill): Limbs {
  const out: Limbs = { parts: {} as Limbs['parts'], blood: {} as Limbs['blood'], stumps: {} };
  for (const part of PARTS) {
    const own = state(0.12);
    out.blood[part] = own.uBlood;
    const g = new THREE.Group().add(levels(shape(`part-${part}`, () => parts()[part]), dressed(look, ill, own)).lod);
    out.parts[part] = g;
  }
  for (const { part, parent, from } of JOINTS) {
    const r = PART_SIZE[part].r * 0.95;
    const [on, off] = [stump(r, 1), stump(r, -1)];
    on.position.set(from.x, from.y, from.z);
    off.position.y = -PART_SIZE[part].l / 2;
    out.parts[parent].add(on);
    out.parts[part].add(off);
    out.stumps[part] = [on, off];
  }
  return out;
}
