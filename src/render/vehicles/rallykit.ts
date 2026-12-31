import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sides, type Finish, type Kit, mat, type XYZ } from '../kit';
import { RUBBER } from './parts';

/** What the rally cars are made of. Their bodies are smooth and painted, unlike the armour of all the others. */

/** A line through some points, as `[along, value]` with `along` going up. It is straight between them. */
export type Line = [number, number][];
export function on(line: Line, z: number): number {
  if (z <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i++) {
    const [[a, p], [b, q]] = [line[i - 1], line[i]];
    if (z <= b) return p + ((q - p) * (z - a)) / (b - a || 1);
  }
  return line.at(-1)![1];
}

/** A body, seen from the side and from above. All of it is in metres from the middle of the car, and z goes to the nose. */
export interface Body {
  tail: number;
  nose: number;
  /** The lower edge, half the width, the edge between the side and the top, and the middle of the bonnet and the boot. */
  sill: Line;
  wide: Line;
  edge: Line;
  deck: Line;
  /** Where the bonnet ends and where the boot begins. Between the two is the cabin, which has no deck. */
  cabin: [back: number, front: number];
  wheels: { y: number; r: number; at: [rear: number, front: number] };
  /** How far the wings stand out over the wheels, how long and how high they are, and whether they have corners. */
  flare: { out: number; long: number; top: number; boxy: boolean };
}
/** How far out the wings are at this place. */
export function flared({ flare, wheels }: Body, z: number): number {
  const off = Math.min(...wheels.at.map((w) => Math.abs(z - w))) / flare.long;
  if (off >= 1) return 0;
  return flare.out * (flare.boxy ? Math.min(1, (1 - off) / 0.16) : Math.cos((off * Math.PI) / 2) ** 0.7);
}

/** Paint of a body: what colour a strip has at a place. Strip 0 is the lowest one, 0 to 4 are on the side, and from 5 on they are on top. */
export type Coat = (strip: number, z: number) => string;

/** Sheets that meet at more than this have a sharp edge between them, in radians. */
const CREASE = 0.6;
/** Shapes for a grid of points that share smooth corners. `piece` puts each square into a shape of its own, by colour and place, so that doors and wings can bend by themselves. */
export function grid(k: Kit, rows: XYZ[][], piece: (i: number, j: number) => [colour: string, part: string] | null, finish: Finish = 'paint', mirror = true): void {
  const m = rows[0].length;
  const whole = new THREE.BufferGeometry().setFromPoints(rows.flat().map((p) => new THREE.Vector3(...p)));
  const [idx, shapes]: [number[], Map<string, { colour: string; at: number[] }>] = [[], new Map()];
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < m; j++) {
    const p = piece(i, j);
    if (!p) continue;
    const key = p.join();
    let s = shapes.get(key);
    if (!s) shapes.set(key, (s = { colour: p[0], at: [] }));
    for (let c = 0; c < 6; c++) s.at.push(idx.length + c);
    idx.push(i * m + j, i * m + j + 1, (i + 1) * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j);
  }
  const { position: pos, normal: nor } = toCreasedNormals(whole.setIndex(idx), CREASE).attributes;
  for (const { colour, at } of shapes.values()) for (const side of mirror ? [1, -1] : [1]) {
    const [p, q] = [new Float32Array(at.length * 3), new Float32Array(at.length * 3)];
    at.forEach((_, c) => {
      // The other side is a mirror image, so its corners go round the other way.
      const v = side > 0 ? at[c] : at[c - (c % 3) + 2 - (c % 3)];
      p.set([pos.getX(v) * side, pos.getY(v), pos.getZ(v)], c * 3);
      q.set([nor.getX(v) * side, nor.getY(v), nor.getZ(v)], c * 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(q, 3));
    // Every corner is there once for each triangle, and the kit joins those that are alike.
    k.add(g.setIndex([...at.keys()]), colour, finish);
  }
}

const DARK = '#141416';
/** The bodywork, with holes for the wheels. */
export function body(k: Kit, b: Body, coat: Coat): void {
  const { wheels: { y: hub, r, at } } = b;
  const stops = new Set([b.tail, b.nose, ...b.cabin]);
  for (let z = b.tail; z < b.nose; z += 0.14) if ([...stops].every((s) => Math.abs(s - z) > 0.05)) stops.add(z);
  // The arches are round, so there are more corners there, and the edges of a wing with corners are sharp.
  for (const w of at) {
    for (let a = 0; a <= 12; a++) stops.add(w + Math.cos((a / 12) * Math.PI) * r);
    if (b.flare.boxy) for (const s of [-1, 1]) for (const f of [1, 0.84]) stops.add(w + s * b.flare.long * f);
  }
  const zs = [...stops].filter((z) => z >= b.tail && z <= b.nose).sort((p, q) => p - q).filter((z, i, l) => !i || z - l[i - 1] > 0.004);
  const rows = zs.map((z): XYZ[] => {
    const [w, out, sill, edge, deck] = [on(b.wide, z), flared(b, z), on(b.sill, z), on(b.edge, z), on(b.deck, z)];
    const hole = Math.max(0, ...at.map((c) => r * r - (z - c) ** 2));
    const low = hole > 0 ? Math.max(sill, hub + Math.sqrt(hole)) : sill;
    const top = Math.min(b.flare.top, edge - 0.03);
    const up = (y: number): number => Math.max(y, low);
    return [
      [w + out - 0.03, low, z], [w + out, up(sill + 0.07), z], [w + out, up(top - (b.flare.boxy ? 0.03 : 0.09)), z], [w + out * (b.flare.boxy ? 0.85 : 0.5), up(top), z],
      [w - 0.015, up(edge - 0.05), z], [w - 0.07, up(edge), z], [w * 0.55, Math.max((edge + deck * 3) / 4, low), z], [0, Math.max(deck, low), z],
    ];
  });
  const [mid, back, front] = [(b.cabin[0] + b.cabin[1]) / 2, ...b.cabin];
  const part = (z: number): string => (z > front ? 'front' : z > mid ? 'door' : z > back ? 'side' : 'rear');
  grid(k, rows, (i, j) => {
    const z = (zs[i] + zs[i + 1]) / 2;
    // The cabin stands on the shoulders of the body, and between them the car is open.
    if (j === 6 && z > back && z < front) return null;
    return [coat(j, z), part(z) + (j > 4 ? 'top' : '')];
  });
  // What people see through the holes, and from below.
  for (const w of at) for (const s of [1, -1]) k.cyl(r * 1.02, 0.34, [s * (on(b.wide, w) - 0.3), hub, w], '#0b0b0c', 'matte', [0, 0, Math.PI / 2], 18);
  k.box([on(b.wide, 0) * 1.9, 0.06, b.cabin[1] - b.cabin[0]], [0, on(b.sill, 0) + 0.05, mid], DARK, 'matte', [0, 0, 0], 0);
  k.box([on(b.wide, 0) * 1.3, 0.08, b.nose - b.tail - 0.3], [0, on(b.sill, 0) + 0.12, (b.nose + b.tail) / 2], DARK, 'matte', [0, 0, 0], 0);
  // The two ends.
  for (const [row, way] of [[rows.at(-1)!, 1], [rows[0], -1]] as const) {
    const pts = [...row, ...row.slice(0, -1).reverse().map(([x, y, z]): XYZ => [-x, y, z])];
    const v = [...pts, [0, (row[0][1] + row.at(-1)![1]) / 2, row[0][2]] as XYZ].map((p) => new THREE.Vector3(...p));
    const g = new THREE.BufferGeometry().setFromPoints(v);
    const idx: number[] = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) idx.push(...(way > 0 ? [i, (i + 1) % n, n] : [(i + 1) % n, i, n]));
    k.add(g.setIndex(idx), coat(2, row[0][2]), 'paint');
  }
}

/** The cabin: where the glass and the roof meet, from the foot of the windscreen over the roof to the foot of the back window. */
export interface Cabin {
  screen: XYZ;
  front: XYZ;
  back: XYZ;
  foot: XYZ;
  /** How far the windscreen bows out in the middle. */
  bow: number;
  /** Where the post behind the door is, and where the side window ends. */
  post: number;
  end: number;
}
const GLASS = '#0c0f13';
const mix = (a: XYZ, b: XYZ, t: number): XYZ => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export function cabin(k: Kit, c: Cabin, paint: string, posts = paint): void {
  inside(k, c);
  const steps = [0, 0.35, 0.7, 1];
  /** A row from the left edge to the middle. `bow` lifts or pushes the middle out. */
  const row = ([x, y, z]: XYZ, up: number, out: number): XYZ[] => steps.map((t) => [x * (1 - t), y + up * (1 - (1 - t) ** 2), z + out * (1 - (1 - t) ** 2)]);
  const crown = 0.045;
  const roof = [0, 0.12, 0.5, 0.88, 1].map((t) => {
    const p = mix(c.back, c.front, t);
    return row([p[0], p[1] + Math.sin(t * Math.PI) * 0.03, p[2]], crown, t === 1 ? c.bow * 0.4 : 0);
  });
  grid(k, roof, () => [paint, 'roof']);
  // Seen from outside, the glass is dark. Whoever sits behind it looks out.
  const [lower, upper] = [row(c.screen, 0.02, c.bow), row(c.front, crown, c.bow * 0.4)];
  grid(k, [upper, upper.map((p, i) => mix(p, lower[i], 0.5)), lower], () => [GLASS, 'screen'], 'glass');
  const [high, low] = [row(c.back, crown, 0), row(c.foot, 0.02, -0.02)];
  grid(k, [low, high], () => [GLASS, 'rear'], 'glass');
  for (const s of [1, -1]) {
    const quad = (a: XYZ, b: XYZ, d: XYZ, e: XYZ, colour: string, finish: Finish, out = 0): void => {
      const v = [a, b, d, e].map(([x, y, z]) => new THREE.Vector3(s * (x + out), y, z));
      const g = new THREE.BufferGeometry().setFromPoints(v).setIndex(s < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
      k.add(g, colour, finish);
    };
    // The whole side first, and the windows a little outside of it.
    quad(c.foot, c.screen, c.front, c.back, posts, 'paint');
    const [f, g] = [c.foot, c.screen].map(([x, y, z]): XYZ => [x + 0.035, y - 0.11, z]);
    quad(f, g, c.screen, c.foot, posts, 'paint');
    const at = (z: number, t: number): XYZ => {
      const edge = (p: XYZ, q: XYZ): XYZ => mix(p, q, Math.max(0, Math.min(1, (z - p[2]) / (q[2] - p[2]))));
      const [d, u] = [edge(c.foot, c.screen), edge(c.back, c.front)];
      // Beyond the end of the roof the window follows the post of the windscreen or of the back window.
      const rise = z > c.front[2] ? (c.screen[2] - z) / (c.screen[2] - c.front[2]) : z < c.back[2] ? (z - c.foot[2]) / (c.back[2] - c.foot[2]) : 1;
      return mix(d, [u[0], d[1] + (u[1] - d[1]) * rise, z], t);
    };
    const pane = (from: number, to: number): void => {
      const cuts = [from, ...[c.back[2], c.front[2] - 0.05].filter((z) => z > from + 0.05 && z < to - 0.05), to];
      for (let i = 0; i + 1 < cuts.length; i++) quad(at(cuts[i], 0.1), at(cuts[i + 1], 0.1), at(cuts[i + 1], 0.88), at(cuts[i], 0.88), GLASS, 'glass', 0.007);
    };
    pane(c.end, c.post - 0.05);
    pane(c.post + 0.05, c.screen[2] - 0.12);
  }
}

/** What the driver sees around the bonnet: the dashboard, the wheel, the doors and the wall in front of the engine. */
function inside(k: Kit, { screen: [w, y, z], foot }: Cabin): void {
  k.box([w * 2, 0.75, 0.04], [0, y - 0.4, z - 0.02], DARK, 'matte', [0, 0, 0], 0);
  k.box([w * 1.94, 0.1, 0.34], [0, y - 0.085, z - 0.16], '#1b1b1e', 'matte', [0.12, 0, 0], 0.04);
  k.box([0.34, 0.07, 0.16], [0.3, y - 0.035, z - 0.24], '#101012', 'matte', [0.12, 0, 0], 0.03);
  k.add(new THREE.TorusGeometry(0.17, 0.016, sides(6), sides(24)), '#232326', 'matte', mat([0.3, y - 0.07, z - 0.42], [0.35, 0, 0]));
  for (const a of [0, 2.1, 4.2]) k.box([0.03, 0.17, 0.012], [0.3 + Math.sin(a) * 0.085, y - 0.07 - Math.cos(a) * 0.08, z - 0.42 + Math.cos(a) * -0.029], '#8f8a84', 'metal', [0.35, 0, a], 0);
  for (const s of [1, -1]) k.box([0.03, 0.62, z - foot[2]], [s * (w - 0.03), y - 0.36, (z + foot[2]) / 2], '#1b1b1e', 'matte', [0, 0, 0], 0);
}

/** A flat patch of paint on the side of a car, between corners given as `[z, y]`, in the order in which they go round. */
export function patch(k: Kit, corners: [number, number][], x: (z: number) => number, colour: string, finish: Finish = 'paint', where: readonly number[] = [1, -1]): void {
  const flat = new THREE.ShapeGeometry(new THREE.Shape(corners.map(([z, y]) => new THREE.Vector2(z, y))));
  const { position } = flat.attributes;
  const idx = [...flat.index!.array];
  for (const s of where) {
    const v = Array.from({ length: position.count }, (_, i) => new THREE.Vector3(s * (x(position.getX(i)) + 0.008), position.getY(i), position.getX(i)));
    k.add(new THREE.BufferGeometry().setFromPoints(v).setIndex(s < 0 ? idx : idx.flatMap((_, i) => (i % 3 ? [] : [idx[i], idx[i + 2], idx[i + 1]]))), colour, finish);
  }
}

/** Digits of three by five blocks. */
const FONT: Record<string, number[]> = { 0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 7, 1, 7], 4: [5, 5, 7, 1, 1], 5: [7, 4, 7, 1, 7], 6: [7, 4, 7, 5, 7], 7: [7, 1, 2, 2, 2], 8: [7, 5, 7, 5, 7], 9: [7, 5, 7, 1, 7] };
/** The number of a car on its doors: dark digits on a white square. */
export function plateNumber(k: Kit, n: string, at: [z: number, y: number], high: number, x: (z: number) => number, ink = '#111214', card = '#f4f3ee'): void {
  const [cz, cy] = at;
  const wide = high * (n.length > 1 ? 1.25 : 1);
  patch(k, [[cz - wide / 2, cy - high / 2], [cz + wide / 2, cy - high / 2], [cz + wide / 2, cy + high / 2], [cz - wide / 2, cy + high / 2]], x, card);
  const u = (high * 0.74) / 5;
  for (const s of [1, -1]) [...n].forEach((d, i) => FONT[d].forEach((bits, line) => {
    for (let c = 0; c < 3; c++) if (bits & (4 >> c)) {
      // On either side people read it from the left to the right.
      const left = (i - (n.length - 1) / 2) * u * 3.8 + (c - 1) * u;
      k.box([0.012, u * 1.02, u * 1.02], [s * (x(cz) + 0.01), cy + (2 - line) * u, cz - s * left], ink, 'matte', [0, 0, 0], 0);
    }
  }));
}

/** A flap of rubber behind a wheel. */
export const flap = (k: Kit, x: number, z: number, colour: string, low: number): void => {
  for (const s of [1, -1]) k.box([0.26, 0.24, 0.02], [s * x, low, z], colour, 'matte', [0.12, 0, 0], 0);
};
export const mirrors = (k: Kit, x: number, y: number, z: number, paint: string): void => {
  for (const s of [1, -1]) {
    k.tube([[s * (x - 0.06), y - 0.05, z], [s * (x + 0.05), y, z]], 0.014, DARK);
    k.box([0.15, 0.1, 0.1], [s * (x + 0.1), y + 0.01, z - 0.01], paint, 'paint', [0, s * 0.15, 0], 0.03);
  }
};
/** A round lamp with a rim, which shines forwards. */
export function eye(k: Kit, r: number, at: XYZ, rim = DARK, light = '#fff1c2'): void {
  k.cyl(r * 1.12, 0.09, [at[0], at[1], at[2] - 0.045], rim, 'matte', [Math.PI / 2, 0, 0], 18);
  k.cyl(r, 0.012, [at[0], at[1], at[2] + 0.006], light, 'glow', [Math.PI / 2, 0, 0], 18);
  k.add(new THREE.TorusGeometry(r * 1.06, r * 0.09, sides(5), sides(20)), '#c9c6bf', 'metal', mat(at));
}
/** Several of them in a box on the nose, for the stages at night. */
export function pod(k: Kit, n: number, r: number, at: XYZ, paint: string): void {
  const step = r * 2.25;
  k.box([step * n + 0.06, r * 2.5, 0.16], [at[0], at[1], at[2] - 0.12], paint, 'paint', [0, 0, 0], 0.05);
  for (let i = 0; i < n; i++) eye(k, r, [at[0] + (i - (n - 1) / 2) * step, at[1], at[2]]);
}
/** A box of clean paint. Those of the kit are old armour, whose paint has worn off along the edges. */
export const clean = (k: Kit, size: XYZ, at: XYZ, colour: string, rot: XYZ = [0, 0, 0], round = 0): void => {
  if (round >= 0.03) k.box(size, at, colour, 'paint', rot, round);
  else k.add(new THREE.BoxGeometry(...size), colour, 'paint', mat(at, rot));
};
/** A wing across the car, with a plate at both ends. `tip` is how far its front edge points down, in radians. */
export function wing(k: Kit, at: XYZ, size: [wide: number, long: number], paint: string, ends: { high: number; long: number; colour?: string; low?: number } | null, tip = 0.16): void {
  clean(k, [size[0], 0.035, size[1]], at, paint, [-tip, 0, 0]);
  if (ends) for (const s of [1, -1]) clean(k, [0.022, ends.high, ends.long], [at[0] + s * size[0] / 2, at[1] - ends.high / 2 + (ends.low ?? 0.08), at[2]], ends.colour ?? paint);
}
export const pipe = (k: Kit, r: number, at: XYZ): void => {
  k.cyl(r, 0.2, at, '#8f8a84', 'metal', [Math.PI / 2, 0, 0], 14);
  k.cyl(r * 0.82, 0.204, at, '#060606', 'matte', [Math.PI / 2, 0, 0], 14);
};

/** The wheel of a rally car: a tyre with blocks, and a cast rim. */
export interface Rim { r: number; wide: number; colour: string; spokes: 'five' | 'dish' | 'many' | 'pairs' }
export function rallyWheel(k: Kit, { r: R, wide, colour, spokes }: Rim, torn = false): Kit {
  const h = wide / 2;
  const across: XYZ = [0, 0, Math.PI / 2];
  const rim = 0.68;
  if (torn) {
    for (const s of [1, -1]) k.add(new THREE.TorusGeometry(R * (rim + 0.03), R * 0.05, 4, sides(20)), RUBBER, 'matte', mat([s * h * 0.7, 0, 0], [0, Math.PI / 2, 0]));
    for (const [a, long, x] of [[0.3, 0.6, 0.1], [1.6, 0.4, -0.3], [2.7, 0.7, 0.2], [3.9, 0.35, -0.1], [5.1, 0.55, 0.15]]) {
      k.add(new THREE.BoxGeometry(wide * 0.6, R * 0.05, R * long), RUBBER, 'matte', mat([0, 0, 0], [a, 0, 0]).multiply(mat([x * h, R * 0.78, 0], [0.35, x, 0])));
    }
  } else {
    const prof = [[rim, -0.8], [rim + 0.05, -0.96], [0.85, -1], [0.945, -0.86], [0.965, -0.4], [0.965, 0.4], [0.945, 0.86], [0.85, 1], [rim + 0.05, 0.96], [rim, 0.8]].map(([r, x]) => new THREE.Vector2(r * R, x * h));
    k.add(new THREE.LatheGeometry(prof, sides(32)), RUBBER, 'matte', mat([0, 0, 0], across));
    for (let i = 0; i < 22; i++) for (const s of [1, 0, -1]) {
      const turn = mat([0, 0, 0], [((i + (s ? 0.5 : 0)) / 22) * Math.PI * 2, 0, 0]);
      k.add(new THREE.BoxGeometry(h * (s ? 0.5 : 0.62), R * 0.05, R * 0.17), '#262427', 'matte', turn.multiply(mat([s * h * 0.66, R * 0.972, 0], [0, s * 0.35, -s * 0.12])));
    }
  }
  k.add(new THREE.CylinderGeometry(R * rim, R * rim, wide * 0.5, sides(24), 1, true), '#151516', 'matte', mat([0, 0, 0], across));
  k.cyl(R * 0.5, wide * 0.3, [0, 0, 0], '#5b5a5c', 'metal', across, 18);
  for (const s of [1, -1]) {
    const x = s * h * 0.72;
    k.add(new THREE.TorusGeometry(R * (rim - 0.015), R * 0.045, sides(6), sides(28)), colour, 'paint', mat([s * h * 0.86, 0, 0], [0, Math.PI / 2, 0]));
    const spoke = (a: number, w: number): void => void k.add(new THREE.BoxGeometry(0.035, R * (rim - 0.06), R * w), colour, 'paint', mat([x, 0, 0], [a, 0, 0]).multiply(mat([0, R * (rim / 2 + 0.02), 0], [0, 0, s * -0.12])));
    if (spokes === 'dish') {
      k.add(new THREE.CylinderGeometry(R * (rim - 0.03), R * (rim - 0.03), 0.03, sides(24)), colour, 'paint', mat([x, 0, 0], across));
      for (let i = 0; i < 10; i++) k.add(new THREE.BoxGeometry(0.036, R * 0.17, R * 0.1), '#0c0c0d', 'matte', mat([x, 0, 0], [(i / 10) * Math.PI * 2, 0, 0]).multiply(mat([0, R * 0.5, 0])));
    } else for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      if (spokes === 'five') i % 2 || spoke(a, 0.24);
      else if (spokes === 'many') spoke(a, 0.085);
      else spoke(a + (i % 2 ? -0.14 : 0.14) * 1, 0.09);
    }
    k.cyl(R * 0.17, 0.05, [x + s * 0.012, 0, 0], colour, 'paint', across, 12);
    for (let i = 0; i < 5; i++) k.cyl(R * 0.022, 0.06, [x + s * 0.014, Math.cos(i * 1.2566) * R * 0.115, Math.sin(i * 1.2566) * R * 0.115], '#2a2a2c', 'metal', across, 6);
  }
  return k;
}
