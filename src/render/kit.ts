import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { join, weld } from './weld';

/** `iron` is rough, rusty armour. `metal` is clean and bright. */
export type Finish = 'paint' | 'metal' | 'iron' | 'glass' | 'matte' | 'glow';
type Batch = 'paint' | 'matte' | 'glow';
/** Metal and glass are drawn together with the paint, and so is everything matte on a vehicle. That saves draw calls, and a number on every corner says which is which. */
const SHINE: Partial<Record<Finish, number>> = { matte: -1, iron: 0.7, metal: 1, glass: 2 };

export const FINISH: Record<Batch, THREE.Material> = {
  paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.08 }),
  matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05 }),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
};

/** Puts a coat of clear lacquer on all paint. It costs a second reflection, so phones do without it. */
export function lacquer(): void {
  FINISH.paint = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08, clearcoat: 1, clearcoatRoughness: 0.06 });
}

/** How far away small parts stay in the picture, in metres, and how round the round parts are: low, medium, high and ultra. */
const LEVELS = [{ near: 12, round: 0.6 }, { near: 20, round: 0.75 }, { near: 40, round: 1 }, { near: 90, round: 1.6 }];
let level = LEVELS[2];
/** Sets how detailed all vehicles are. Call it before the first one is built. */
export function detail(to: 0 | 1 | 2 | 3): void {
  level = LEVELS[to];
}
/** How many sides a round part of a vehicle gets, when `n` is right for the high setting. */
export const sides = (n: number): number => Math.max(5, Math.round(n * level.round));

export type XYZ = [number, number, number];
/** Anything with a smaller radius than this, in metres, is left out of the picture when it is far away. */
const SMALL = 0.11;
/** Distances in metres are kept in bytes, and this is the longest one that fits. */
export const FAR = 2.55;

/** Whom a shape belongs to: the vehicle, somebody who has bolted it on, or the driver. */
export type Owner = 'body' | 'gear' | 'crew';
/** Changes all shapes before they are merged. */
export type Skin = (shapes: { shape: THREE.BufferGeometry; of: Owner }[]) => THREE.BufferGeometry[];

/** Collects simple shapes and merges them into one mesh per finish, so that a whole vehicle costs a few draw calls. */
export class Kit {
  private readonly geos: Record<Batch, THREE.BufferGeometry[]> = { paint: [], matte: [], glow: [] };
  /** With `splits`, small parts go into a separate piece that hides when it is far away. */
  constructor(private readonly splits = false) {}

  /** Bolts, springs and other small things. They throw no shadow, and nobody sees them from far away. */
  private readonly small: Record<Batch, THREE.BufferGeometry[]> = { paint: [], matte: [], glow: [] };

  /** How many shapes there were when the driver came in. */
  private rest: Record<'geos' | 'small', Record<Batch, number>> | null = null;
  /** Whatever is added from now on belongs to the driver, who can leave. */
  crew(): void {
    this.rest = this.count();
  }
  /** How many shapes there were when the vehicle itself came in. */
  private bolted: Kit['rest'] = null;
  /** Whatever has been added so far is bolted on, and sits on what comes next. */
  gear(): this {
    this.bolted = this.count();
    return this;
  }
  private count(): NonNullable<Kit['rest']> {
    const count = (all: Kit['geos']): Record<Batch, number> => ({ paint: all.paint.length, matte: all.matte.length, glow: all.glow.length });
    return { geos: count(this.geos), small: count(this.small) };
  }

  private base: THREE.Matrix4 | null = null;
  /** Whatever `build` adds goes to another place, and has another size there. */
  placed(m: THREE.Matrix4, build: () => void): this {
    this.base = m;
    build();
    this.base = null;
    return this;
  }

  add(geo: THREE.BufferGeometry, colour: THREE.ColorRepresentation, finish: Finish = 'matte', m?: THREE.Matrix4, edges?: Uint8Array): this {
    // A shape without normals gets flat sides, and those cannot share corners.
    const flat = geo.index && !geo.attributes.normal ? geo.toNonIndexed() : geo;
    // A clone of a cylinder or a ring would first make another one of the usual size.
    const g = new THREE.BufferGeometry().setIndex(flat.index);
    for (const name of ['position', 'normal']) if (flat.attributes[name]) g.setAttribute(name, flat.attributes[name].clone());
    if (!g.attributes.normal) g.computeVertexNormals();
    if (m) g.applyMatrix4(m);
    if (this.base) g.applyMatrix4(this.base);
    const batch: Batch = finish === 'glow' || (finish === 'matte' && !this.splits) ? finish : 'paint';
    if (edges && batch === 'paint') g.setAttribute('aEdge', new THREE.BufferAttribute(edges, 4, true));
    // The rest is the same for every corner of the shape, so it does not have to be compared.
    const shape = weld(g);
    const n = shape.attributes.position.count;
    const { r, g: green, b } = new THREE.Color(colour);
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] = r;
      arr[i + 1] = green;
      arr[i + 2] = b;
    }
    shape.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    if (batch === 'paint') {
      shape.setAttribute('aShine', new THREE.BufferAttribute(new Float32Array(n).fill(SHINE[finish] ?? 0), 1));
      if (!edges) shape.setAttribute('aEdge', new THREE.BufferAttribute(new Uint8Array(n * 4).fill(255), 4, true));
    }
    if (this.splits) shape.computeBoundingSphere();
    (this.splits && batch !== 'glow' && shape.boundingSphere!.radius < SMALL ? this.small : this.geos)[batch].push(shape);
    return this;
  }

  box(size: XYZ, at: XYZ, colour: THREE.ColorRepresentation, finish: Finish = 'matte', rot: XYZ = [0, 0, 0], round = 0.05): this {
    const r = Math.min(round, Math.min(...size) * 0.45);
    // Nobody can see the round edges of a thin strip, and they cost a lot of triangles.
    if (r < 0.022) return this.plate(size, at, colour, finish, rot);
    return this.add(new RoundedBoxGeometry(...size, 2, r), colour, finish, mat(at, rot));
  }

  /** A box with sharp edges, where the paint has worn off and rivets show. */
  plate(size: XYZ, at: XYZ, colour: THREE.ColorRepresentation, finish: Finish = 'paint', rot: XYZ = [0, 0, 0], on?: THREE.Matrix4): this {
    const g = new THREE.BoxGeometry(...size).toNonIndexed();
    const { uv } = g.attributes;
    const [w, h, d] = size;
    const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    const edges = new Uint8Array(uv.count * 4);
    for (let i = 0; i < uv.count; i++) {
      const [a, b] = faces[Math.floor(i / 6)];
      edges.set(bytes(uv.getX(i) * a, (1 - uv.getX(i)) * a, uv.getY(i) * b, (1 - uv.getY(i)) * b), i * 4);
    }
    return this.add(g, colour, finish, on ? on.clone().multiply(mat(at, rot)) : mat(at, rot), edges);
  }

  /** A flat sheet between four corners. They go anticlockwise when you look at its front. `joined` is for the sides d-a and b-c. */
  sheet(a: XYZ, b: XYZ, c: XYZ, d: XYZ, colour: THREE.ColorRepresentation, finish: Finish = 'paint', lined = false, joined = [false, false]): this {
    const v = [a, b, c, d].map((p) => new THREE.Vector3(...p));
    const wide = (v[0].distanceTo(v[1]) + v[2].distanceTo(v[3])) / 2;
    const tall = (v[1].distanceTo(v[2]) + v[3].distanceTo(v[0])) / 2;
    // Where a sheet carries on into the next one there is no edge to wear off.
    const [l, r] = joined.map((j) => (j ? FAR : 0));
    const at = [bytes(l, wide + r, 0, tall), bytes(wide + l, r, 0, tall), bytes(wide + l, r, tall, 0), bytes(l, wide + r, tall, 0)];
    const order = [0, 1, 2, 0, 2, 3];
    const g = new THREE.BufferGeometry().setFromPoints(order.map((i) => v[i]));
    this.add(g, colour, finish, undefined, Uint8Array.from(order.flatMap((i) => at[i])));
    if (lined) this.add(new THREE.BufferGeometry().setFromPoints([0, 2, 1, 0, 3, 2].map((i) => v[i])), '#1b1a1a');
    return this;
  }

  /**
   * Bodywork of flat sheets, the same on both sides. Every row goes round the left side from the bottom edge up to the
   * middle, and the rows follow each other from the tail to the nose. `colours` has one entry for each strip along the
   * body, and null leaves a strip open. `seams` are the rows where one sheet ends and another begins.
   */
  hull(rows: XYZ[][], colours: (string | null)[], seams: number[] = [], finish: Finish = 'paint'): this {
    const whole = (i: number): boolean => i > 0 && i < rows.length - 1 && !seams.includes(i);
    for (let i = 0; i + 1 < rows.length; i++) {
      colours.forEach((c, j) => {
        if (c === null) return;
        const q = [rows[i + 1][j], rows[i][j], rows[i][j + 1], rows[i + 1][j + 1]];
        const [a, b, d, e] = q;
        this.sheet(a, b, d, e, c, finish, true, [whole(i + 1), whole(i)]);
        const [ma, mb, md, me] = q.map(([x, y, z]): XYZ => [-x, y, z]);
        this.sheet(mb, ma, me, md, c, finish, true, [whole(i), whole(i + 1)]);
      });
    }
    return this;
  }

  cyl(r: number, l: number, at: XYZ, colour: THREE.ColorRepresentation, finish: Finish = 'matte', rot: XYZ = [0, 0, 0], seg = 14, r2 = r): this {
    return this.add(new THREE.CylinderGeometry(r2, r, l, this.splits ? sides(seg) : seg), colour, finish, mat(at, rot));
  }

  ball(r: number, at: XYZ, colour: THREE.ColorRepresentation, finish: Finish = 'matte', scale: XYZ = [1, 1, 1]): this {
    return this.add(new THREE.SphereGeometry(r, 12, 8).scale(...scale), colour, finish, mat(at));
  }

  /** A bent pipe through some points. */
  tube(pts: XYZ[], r: number, colour: THREE.ColorRepresentation, finish: Finish = 'matte', bend = 0.12): this {
    const path = new THREE.CurvePath<THREE.Vector3>();
    const v = pts.map((p) => new THREE.Vector3(...p));
    let from = v[0];
    for (let i = 1; i < v.length; i++) {
      if (i === v.length - 1) {
        path.add(new THREE.LineCurve3(from, v[i]));
        break;
      }
      const inn = v[i].clone().add(v[i - 1].clone().sub(v[i]).setLength(bend));
      const out = v[i].clone().add(v[i + 1].clone().sub(v[i]).setLength(bend));
      path.add(new THREE.LineCurve3(from, inn));
      path.add(new THREE.QuadraticBezierCurve3(inn, v[i], out));
      from = out;
    }
    return this.add(new THREE.TubeGeometry(path as unknown as THREE.Curve<THREE.Vector3>, (pts.length - 1) * 7, r, this.splits ? sides(7) : 7), colour, finish);
  }

  /** A side view (z forward, y up) pulled out sideways to the given width, with soft edges. */
  profile(pts: [number, number][], width: number, colour: THREE.ColorRepresentation, finish: Finish = 'paint', x = 0, bevel = 0.05): this {
    const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.01, width - bevel * 2), bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, bevelOffset: -bevel,
    });
    g.translate(0, 0, -(width - bevel * 2) / 2);
    g.rotateY(-Math.PI / 2);
    return this.add(g, colour, finish, mat([x, 0, 0]));
  }

  /** With a `skin`, every shape can bend with the metal of a vehicle. */
  build(shadow = true, skin?: Skin): THREE.Group {
    const group = new THREE.Group();
    if (skin) {
      const batches = (['geos', 'small'] as const).flatMap((name) => (Object.keys(this[name]) as Batch[]).map((f) => ({ name, f })));
      const done = skin(batches.flatMap(({ name, f }) => this[name][f].map((shape, i) => ({ shape, of: this.rest && i >= this.rest[name][f] ? 'crew' : this.bolted && i < this.bolted[name][f] ? 'gear' : 'body' }))));
      for (const { name, f } of batches) this[name][f] = done.splice(0, this[name][f].length);
    }
    const put = (to: THREE.Object3D, name: 'geos' | 'small', shade: boolean): void => {
      const all = this[name];
      for (const f of Object.keys(all) as Batch[]) {
        if (!all[f].length) continue;
        const mesh = new THREE.Mesh(join(all[f]), FINISH[f]);
        const { rest } = this;
        if (rest && rest[name][f] < all[f].length) mesh.userData.empty = all[f].slice(0, rest[name][f]).reduce((n, g) => n + g.index!.count, 0);
        mesh.castShadow = shade && f !== 'glow';
        mesh.receiveShadow = f !== 'glow';
        to.add(mesh);
      }
    };
    put(group, 'geos', shadow);
    const near = new THREE.Group();
    put(near, 'small', false);
    if (near.children.length) group.add(new THREE.LOD().addLevel(near, 0).addLevel(new THREE.Object3D(), level.near, 0.08));
    return group;
  }
}

export function mat(at: XYZ, rot: XYZ = [0, 0, 0]): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1),
  );
}

const without = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** The same shape without the driver, who is at the end of it. The two share their memory, also on the graphics card. */
export function emptied(whole: THREE.BufferGeometry, count: number): THREE.BufferGeometry {
  let g = without.get(whole);
  if (!g) {
    without.set(whole, (g = new THREE.BufferGeometry()));
    for (const [name, a] of Object.entries(whole.attributes)) g.setAttribute(name, a);
    g.setIndex(whole.index);
    whole.computeBoundingSphere();
    g.boundingSphere = whole.boundingSphere;
    g.setDrawRange(0, count);
    const same = g;
    whole.addEventListener('dispose', () => same.dispose());
  }
  return g;
}

const bytes = (...metres: number[]): number[] => metres.map((d) => Math.round((Math.min(d, FAR) / FAR) * 255));

/** Takes the shapes of something that is no longer shown out of the memory of the graphics card. */
export function free(gone: THREE.Object3D): void {
  gone.traverse((o) => {
    (o as THREE.Mesh).geometry?.dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
    if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
    // The pictures that were painted for this thing alone. Most others are shared by all the maps.
    for (const t of (o.userData.own ?? []) as THREE.Texture[]) t.dispose();
  });
}
