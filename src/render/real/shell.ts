import * as THREE from 'three';
import type { VehicleKind } from '../../sim/vehicle';
import type { Skin } from '../kit';
import { blueprint } from './soft/body';
import { METAL } from './soft/crash';
import { lay } from './soft/plan';

/** The web of metal inside one kind of vehicle, which all vehicles of that kind share. */
export interface Shell {
  plan: Plan;
  /** Where every point of it is when nothing is bent. The road is at zero. */
  rest: Float32Array;
}
interface Plan {
  nodes: { part: string; p: [number, number, number]; tag?: string }[];
  parts: Record<string, number[]>;
  wheels: { home: [number, number, number]; z: number }[];
}
const shells = new Map<VehicleKind, Shell>();
export function shellOf(kind: VehicleKind): Shell {
  let s = shells.get(kind);
  if (!s) {
    const plan = (kind === 'buggy' ? blueprint() : lay(METAL[kind])) as unknown as Plan;
    shells.set(kind, (s = { plan, rest: Float32Array.from(plan.nodes.flatMap((q) => q.p)) }));
  }
  return s;
}

/** Edges that are longer than this are cut in two, in metres, because only corners can bend. */
const LONG: Record<VehicleKind, number> = { bike: 0.3, buggy: 0.32, jeep: 0.34, truck: 0.42, tanker: 0.45 };
/** Whatever is smaller than this is hard, and moves as a whole. */
const HARD = 0.42;
/** The same for what is bolted on, however tall it is. */
const BOLTED = 1.2;
/** These turn by themselves, so nothing else may hang on them. */
const OWN = ['fork', 'bumper'];
/** The skin of a part is thin. What is as close to the frame below it belongs to the skin. */
const SKIN = 0.1;

type Shape = THREE.BufferGeometry;
type Hold = { who: number[]; much: number[] };
/** A corner of a large sheet, and what it hangs on. */
type Point = { x: number; y: number; z: number; hold: Hold; part: string };
/** How large the boxes are that the search goes through, in metres. */
const BOX = 0.25;

/** Cuts every long edge in the middle until none is left. Triangles that share an edge share the cut, so no gaps open. */
export function cut(g: Shape, long: number): Shape {
  const names = Object.keys(g.attributes);
  const old = names.map((n) => g.attributes[n] as THREE.BufferAttribute);
  const lists = old.map((a) => Array.from(a.array));
  const pos = lists[names.indexOf('position')];
  let idx = Array.from(g.index!.array);
  const far = (a: number, b: number): number => Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
  for (let round = 0; round < 5; round++) {
    const mids = new Map<number, number>();
    const mid = (a: number, b: number): number => {
      const key = Math.min(a, b) * 1048576 + Math.max(a, b);
      let m = mids.get(key);
      if (m === undefined) {
        mids.set(key, (m = pos.length / 3));
        lists.forEach((l, k) => {
          const { itemSize } = old[k];
          for (let j = 0; j < itemSize; j++) l.push((l[a * itemSize + j] + l[b * itemSize + j]) / 2);
        });
      }
      return m;
    };
    const next: number[] = [];
    for (let t = 0; t < idx.length; t += 3) {
      const c = [idx[t], idx[t + 1], idx[t + 2]];
      const m = c.map((a, k) => (far(a, c[(k + 1) % 3]) > long ? mid(a, c[(k + 1) % 3]) : -1));
      const many = m.filter((x) => x >= 0).length;
      if (!many) next.push(...c);
      else if (many === 3) next.push(c[0], m[0], m[2], m[0], c[1], m[1], m[2], m[1], c[2], m[0], m[1], m[2]);
      else {
        // Turned so that the first edge has a cut, and the last one has none.
        let k = 0;
        while (m[k] < 0 || m[(k + 2) % 3] >= 0) k++;
        const [a, b, d, x, y] = [c[k], c[(k + 1) % 3], c[(k + 2) % 3], m[k], m[(k + 1) % 3]];
        if (many === 1) next.push(a, x, d, x, b, d);
        else next.push(x, b, y, a, x, y, a, y, d);
      }
    }
    idx = next;
    if (!mids.size) break;
  }
  const out = new THREE.BufferGeometry();
  names.forEach((name, k) => {
    const Kind = old[k].array.constructor as new (v: number[]) => THREE.TypedArray;
    out.setAttribute(name, new THREE.BufferAttribute(new Kind(lists[k]), old[k].itemSize, old[k].normalized));
  });
  return out.setIndex(idx);
}

/**
 * Hangs the shapes of a vehicle on its web of metal, so that they bend with it. `shift` is where the shapes are, seen from the
 * middle of the vehicle, `high` is how far above the road that is, and `only` is the one part that they belong to.
 * Bolts, lamps and all that people have fitted sit on the sheet below them, and go wherever that goes.
 */
export function skinOf(kind: VehicleKind, high: number, shift = new THREE.Matrix4(), only?: string): Skin {
  const key = `${kind} ${only} ${high} ${shift.elements.slice(12)}`;
  let skin = skins.get(key);
  if (!skin) skins.set(key, (skin = makeSkin(kind, high, shift, only)));
  return skin;
}
const skins = new Map<string, Skin>();
function makeSkin(kind: VehicleKind, high: number, shift: THREE.Matrix4, only?: string): Skin {
  const { plan, rest } = shellOf(kind);
  const parts = Object.keys(plan.parts).filter((p) => (only ? p === only : p !== 'engine' && p !== 'rider' && !p.startsWith('hub') && !OWN.includes(p)));
  const nodes = Object.fromEntries(parts.map((p) => [p, plan.parts[p].filter((i) => plan.nodes[i].tag !== 'mount')]));
  const to2 = (i: number, x: number, y: number, z: number): number => (rest[i * 3] - x) ** 2 + (rest[i * 3 + 1] - y) ** 2 + (rest[i * 3 + 2] - z) ** 2;

  /** The four nearest points of a part, and how much of the pull each of them has. */
  const hold = (part: string, x: number, y: number, z: number): Hold => {
    const own = nodes[part];
    const far = [1e9, 1e9, 1e9, 1e9, 1e9];
    const who = [own[0], own[0], own[0], own[0], own[0]];
    for (const i of own) {
      const d = to2(i, x, y, z);
      if (d >= far[4]) continue;
      let k = 4;
      for (; k && d < far[k - 1]; k--) [far[k], who[k]] = [far[k - 1], who[k - 1]];
      [far[k], who[k]] = [d, i];
    }
    const end = 1 / (Math.sqrt(far[4]) + 0.0301);
    const much = [0, 1, 2, 3].map((k) => Math.max(0, 1 / (Math.sqrt(far[k]) + 0.03) - end) ** 2 + 1e-6);
    const sum = much.reduce((a, b) => a + b);
    return { who: who.slice(0, 4), much: much.map((m) => m / sum) };
  };
  /** The part that a shape lies closest to, all in all. */
  const partOf = (p: ArrayLike<number>): string => {
    if (parts.length === 1) return parts[0];
    const step = Math.max(1, Math.floor(p.length / 3 / 12)) * 3;
    let [best, least] = [parts[0], 1e9];
    for (const part of parts) {
      let sum = part === 'chassis' ? SKIN * Math.ceil(p.length / step) : 0;
      for (let i = 0; i < p.length; i += step) {
        let near = 1e9;
        for (const k of nodes[part]) near = Math.min(near, to2(k, p[i], p[i + 1], p[i + 2]));
        sum += Math.sqrt(near);
      }
      if (sum < least) [least, best] = [sum, part];
    }
    return best;
  };

  /** Shapes that share a corner ask for it again and again. */
  const held = new Map<string, Hold>();
  const holding = (part: string, x: number, y: number, z: number): Hold => {
    const k = `${part}${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let h = held.get(k);
    if (!h) held.set(k, (h = hold(part, x, y, z)));
    return h;
  };
  /** Vehicles differ in their paint, but the shapes below it are the same, so those are only worked out once. */
  const known: Body[] = [];
  const bodyOf = (shapes: Shape[]): Body => {
    const old = known.find((b) => b.from.length === shapes.length && b.from.every((g, i) => same(g, shapes[i])));
    if (old) return old;
    const all = shapes.map((g) => placed(g, shift));
    const land = new Sheets();
    all.forEach((a) => {
      if (a.size < HARD) return;
      const part = partOf(seen(a.g));
      a.g = spread(a.g, part, (p) => land.add(p));
    });
    for (const a of all) if (a.size < HARD) {
      const p = seen(a.g);
      hang(a.g, land.under(p)?.hold ?? middle(p));
    }
    const made = { from: shapes, to: all.map((a) => a.g), land };
    known.push(made);
    if (known.length > 3) known.shift();
    return made;
  };
  const seen = (g: Shape): Float32Array => {
    const p = (g.attributes.position.array as Float32Array).slice();
    for (let i = 1; i < p.length; i += 3) p[i] += high;
    return p;
  };
  const spread = (g: Shape, part: string, keep?: (p: Point) => void): Shape => {
    const c = cut(g, LONG[kind]);
    put(c, seen(c), (x, y, z) => {
      const h = holding(part, x, y, z);
      keep?.({ x, y, z, hold: h, part });
      return h;
    });
    return c;
  };
  const middle = (p: Float32Array): Hold => {
    const c = [0, 1, 2].map((k) => p.reduce((s, v, i) => (i % 3 === k ? s + v : s), 0) / (p.length / 3));
    return hold(partOf(p), c[0], c[1], c[2]);
  };

  return (shapes) => {
    const { to, land } = bodyOf(shapes.flatMap(({ shape, of }) => (of === 'body' ? [shape] : [])));
    let k = 0;
    const all = shapes.map(({ shape, of }) => (of === 'body' ? { ...placed(painted(to[k++], shape)), of } : { ...placed(shape, shift), of }));
    // What touches each other on a part that somebody has bolted on is one hard thing.
    const gear = all.filter((a) => a.of === 'gear');
    const groups: (typeof all)[] = [];
    for (const a of gear) {
      const near = a.box.clone().expandByScalar(0.03);
      const with_ = groups.filter((l) => l.some((b) => b.box.intersectsBox(near)));
      for (const l of with_) groups.splice(groups.indexOf(l), 1);
      groups.push([a, ...with_.flat()]);
    }
    for (const l of groups) {
      const box = l.reduce((b, a) => b.union(a.box), new THREE.Box3());
      const { x: wide, z: long } = box.getSize(new THREE.Vector3());
      const whole = Math.hypot(wide, long) < BOLTED;
      const p = l.map((a) => seen(a.g));
      const on = whole ? l.map((_, i) => land.under(p[i])).map((s, i) => ({ s, d: s ? nearest(p[i], s) : 1e9 })).reduce((a, b) => (b.d < a.d ? b : a)).s : null;
      l.forEach((a, i) => {
        const s = on ?? land.under(p[i]);
        if (whole || a.size < HARD) {
          const h = s?.hold ?? middle(p[i]);
          hang(a.g, h);
        } else a.g = spread(a.g, s?.part ?? partOf(p[i]));
      });
    }
    // The driver sits on the floor, and never bends.
    const crew = all.filter((a) => a.of === 'crew');
    if (crew.length) {
      const c = crew.reduce((b, a) => b.union(a.box), new THREE.Box3()).getCenter(new THREE.Vector3());
      const h = hold('chassis', c.x, c.y + high - 0.4, c.z);
      for (const a of crew) hang(a.g, h);
    }
    return all.map((a) => a.g);
  };
}
const nearest = (p: ArrayLike<number>, s: { x: number; y: number; z: number }): number => {
  let least = 1e9;
  for (let i = 0; i < p.length; i += 3) least = Math.min(least, (p[i] - s.x) ** 2 + (p[i + 1] - s.y) ** 2 + (p[i + 2] - s.z) ** 2);
  return least;
};

interface Body { from: Shape[]; to: Shape[]; land: Sheets }
const same = (a: Shape, b: Shape): boolean => {
  const [p, q] = [a.attributes.position.array, b.attributes.position.array];
  if (p.length !== q.length || a.attributes.aShine?.array[0] !== b.attributes.aShine?.array[0]) return false;
  for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return false;
  return true;
};
/** The same shape in the paint of another one. Every shape has a single colour. */
const painted = (g: Shape, paint: Shape): Shape => {
  const out = new THREE.BufferGeometry().setIndex(g.index);
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, a);
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i++) c[i] = paint.attributes.color.array[i % 3];
  return out.setAttribute('color', new THREE.BufferAttribute(c, 3));
};
const placed = (shape: Shape, shift?: THREE.Matrix4): { g: Shape; box: THREE.Box3; size: number } => {
  const g = shift ? shape.clone().applyMatrix4(shift) : shape;
  const box = new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute);
  return { g, box, size: box.getSize(new THREE.Vector3()).length() };
};
const put = (g: Shape, p: Float32Array, at: (x: number, y: number, z: number) => Hold): void => {
  const [I, W] = [new Uint16Array((p.length / 3) * 4), new Float32Array((p.length / 3) * 4)];
  for (let i = 0; i < p.length / 3; i++) {
    const h = at(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    I.set(h.who, i * 4);
    W.set(h.much, i * 4);
  }
  g.setAttribute('aI', new THREE.BufferAttribute(I, 4));
  g.setAttribute('aW', new THREE.BufferAttribute(W, 4));
};
const hang = (g: Shape, h: Hold): void => put(g, g.attributes.position.array as Float32Array, () => h);

/** The corners of all large sheets. They lie in boxes, so that a search only has to look into the ones close by. */
class Sheets {
  private readonly all: Point[] = [];
  private readonly boxes = new Map<number, Point[]>();
  private box(x: number, y: number, z: number, dx = 0, dy = 0, dz = 0): number {
    return ((Math.floor(x / BOX) + dx + 512) * 1024 + Math.floor(y / BOX) + dy + 512) * 1024 + Math.floor(z / BOX) + dz + 512;
  }
  add(p: Point): void {
    const k = this.box(p.x, p.y, p.z);
    const l = this.boxes.get(k);
    // Sheets that meet have their corners in the same place.
    if (l?.some((o) => o.part === p.part && Math.abs(o.x - p.x) + Math.abs(o.y - p.y) + Math.abs(o.z - p.z) < 1e-4)) return;
    if (l) l.push(p);
    else this.boxes.set(k, [p]);
    this.all.push(p);
  }
  /** The one that is closest to a shape. */
  under(p: ArrayLike<number>): Point | null {
    const step = Math.max(1, Math.floor(p.length / 3 / 6)) * 3;
    let [best, least]: [Point | null, number] = [null, 1e9];
    const look = (l: Point[], i: number): void => {
      for (const s of l) {
        const d = (p[i] - s.x) ** 2 + (p[i + 1] - s.y) ** 2 + (p[i + 2] - s.z) ** 2;
        if (d < least) [least, best] = [d, s];
      }
    };
    for (let i = 0; i < p.length; i += step) for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) {
      const l = this.boxes.get(this.box(p[i], p[i + 1], p[i + 2], x, y, z));
      if (l) look(l, i);
    }
    // Whatever stands far off, like the tip of a horn, is held by something that is closer.
    if (least > BOX * BOX) look(this.all, 0);
    return best;
  }
}
