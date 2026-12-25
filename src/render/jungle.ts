import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BACK, CLUMP, finsOf, frameAt, GIANT, HALL, HORNS, LAKE, LOG, slab, TREE } from '../sim/maps/jungle';
import { clamp, lerp, noise, rng, smoothstep } from '../sim/noise';
import type { Prop, PropKind } from '../sim/props';
import { type Track, WATER_Y } from '../sim/track';
import type { V3 } from '../sim/vec';
import { clock, GLOWING, upright, UPRIGHT } from './hell';
import { Kit } from './kit';
import { fallMaterial, type Soil } from './land';
import { crown, Leaves, plain, plantMaterial } from './plants';
import { noiseTile, rockMaterial, type Shade, type Stone, SUN_DIR, withLight } from './rock';
import type { Tint } from './water';

/** The look of a flooded jungle late in the afternoon: warm light between giant trees, wet red mud and green water. */
export const JUNGLE = {
  haze: '#8f9e8a', fog: [40, 640] as [number, number], sun: ['#ffd092', 5] as [string, number],
  above: '#b9d2cf', below: '#7a6540', ambient: 1.75, shine: 0.7, bloom: 0.24, garage: 1.3, shafts: 0.4, heat: 0,
};
export const MURKY: Tint = { shallow: '0.18, 0.30, 0.14', deep: '0.03, 0.14, 0.08', low: '0.74, 0.70, 0.50', high: '0.26, 0.38, 0.32', land: ['0.04, 0.15, 0.05', '0.12, 0.18, 0.08'] };

/** What people need not see from far away. */
export const UNDERGROWTH = ['broad', 'fern', 'bloom', 'barrels'];

const { PI, cos, sin, hypot } = Math;
type Pt = [number, number, number];

/** The ground under the trees. The whole road is wet mud with water in its ruts, which only shows and does not slow anybody down. */
export function jungleSoil(track: Track): Soil {
  const masks = track.masks.slice();
  for (let k = 0; k < masks.length; k += 4) masks[k + 1] = Math.max(masks[k + 1], masks[k] * 0.85);
  return {
    grass: ['0.07,0.17,0.05', '0.20,0.40,0.10'], dirt: ['0.42,0.21,0.10', '0.66,0.38,0.20'], loose: '0.72,0.44,0.24', mud: ['0.24,0.11,0.05', '0.52,0.27,0.14'],
    pool: '0.13,0.09,0.05', shore: '0.40,0.27,0.13', wet: 0.065, stone: '0.46,0.50,0.56', moss: 0.8, masks,
  };
}

/** How high the middle of a crown is, on a tree of the usual size. */
const TOP = 52;
/** How much of the sun and of the sky gets past the crowns, and past the roof of the temple, for every corner of the ground. */
export function canopy(track: Track, props: Prop[]): { sun: Float32Array; sky: Float32Array } {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const [sun, sky] = [new Float32Array(track.heights.length), new Float32Array(track.heights.length)];
  const trees = [...props.filter((p) => p.kind === 'giant' || p.kind === 'clump'), { x: TREE.x, z: TREE.z, scale: 1.4 }];
  for (let ix = 0; ix <= nx; ix++) {
    for (let iz = 0; iz <= nz; iz++) {
      const k = ix * (nz + 1) + iz;
      const [x, z] = [ix * cell - halfX, iz * cell - halfZ];
      const far = (TOP - track.heights[k]) / SUN_DIR.y;
      const [lx, lz, wild] = [x + SUN_DIR.x * far, z + SUN_DIR.z * far, noise(x * 0.09, z * 0.09) * 5 + noise(x * 0.3, z * 0.3) * 3];
      let [light, open] = [1, 1];
      for (const t of trees) {
        const [a, b] = [(t.x - lx) ** 2 + (t.z - lz) ** 2, (t.x - x) ** 2 + (t.z - z) ** 2];
        // Most trees are too far away to matter.
        if (a < 1600) light *= 1 - 0.86 * (1 - smoothstep(11, 23, Math.sqrt(a) / t.scale + wild));
        if (b < 1000) open *= 1 - 0.22 * (1 - smoothstep(4, 22, Math.sqrt(b) / t.scale));
      }
      [sun[k], sky[k]] = [Math.max(0.32, light), open];
    }
  }
  const { way, from, to, wall } = HALL;
  for (let d = from; d <= to; d += 1) {
    const p = frameAt(way, d);
    for (let o = -wall - 2; o <= wall + 2; o += 1) {
      const k = Math.round((p.x - p.tz * o + halfX) / cell) * (nz + 1) + Math.round((p.z + p.tx * o + halfZ) / cell);
      [sun[k], sky[k]] = [0.12, 0.42];
    }
  }
  return { sun, sky };
}

/** Rows of points that are joined into a skin. A row that is closed goes round to its first point. */
export function skin(rows: Pt[][], closed: boolean, tone: (p: Pt, row: number, col: number) => number, light?: (p: Pt, row: number, col: number) => [number, number]): THREE.BufferGeometry {
  const n = rows[0].length;
  const idx: number[] = [];
  for (let j = 0; j + 1 < rows.length; j++) {
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const [a, b] = [j * n + i, j * n + ((i + 1) % n)];
      idx.push(a, a + n, b, b, a + n, b + n);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(rows.flatMap((r, j) => r.flatMap((p, i) => Array(3).fill(tone(p, j, i)) as number[])), 3));
  if (light) g.setAttribute('aLight', new THREE.Float32BufferAttribute(rows.flatMap((r, j) => r.flatMap((p, i) => light(p, j, i))), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A stem that gets thinner, through points with a thickness. */
export function stem(pts: { x: number; y: number; z: number; r: number }[], sides: number, light?: (p: Pt) => [number, number], tone = 1): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x, p.y, p.z)));
  const n = pts.length - 1;
  const { normals, binormals } = curve.computeFrenetFrames(n, false);
  const rows = pts.map((p, i) => Array.from({ length: sides }, (_, k): Pt => {
    const a = (k / sides) * -2 * PI;
    const r = p.r * (1 + 0.1 * sin(k * 2.4 + i * 0.5));
    const [u, v] = [normals[i], binormals[i]];
    return [p.x + (u.x * cos(a) + v.x * sin(a)) * r, p.y + (u.y * cos(a) + v.y * sin(a)) * r, p.z + (u.z * cos(a) + v.z * sin(a)) * r];
  }));
  return skin(rows, true, () => tone, light);
}

/** The trunk of a giant tree, whose roots stand out like fins where its colliders do. */
function trunk(variant: number, phone: boolean): THREE.BufferGeometry {
  const fins = finsOf(variant);
  const steps = phone ? [-0.24, -0.04, 0.04, 0.24] : [-0.28, -0.12, -0.04, 0.04, 0.12, 0.28];
  const cols = fins.flatMap((f) => steps.map((o) => ({ ...f, o })));
  const heights = phone ? [-8, 0, 1.2, 3, 5.4, 9, 24, GIANT.tall + 3] : [-8, 0, 0.6, 1.4, 2.5, 3.9, 5.6, 8, 13, 24, 37, GIANT.tall + 3];
  return skin(heights.map((y) => cols.map(({ a, o, reach, top }): Pt => {
    const base = lerp(GIANT.low, GIANT.high, clamp(y / GIANT.tall, 0, 1));
    const out = lerp(base, reach, clamp(1 - y / top, 0, 1) ** 1.9);
    const r = lerp(out, base * 0.97, smoothstep(0.05, 0.26, Math.abs(o)));
    return [cos(a + o) * r, y, sin(a + o) * r];
  })), true, ([, y], _, i) => lerp(Math.abs(cols[i].o) > 0.1 ? 0.55 : 0.85, 1, clamp(y / 12, 0, 1)));
}

/** Three trunks on one foot. */
function cluster(phone: boolean): THREE.BufferGeometry {
  const n = phone ? 15 : 27;
  const foot = skin([[-2, 1.02], [0, 1], [0.8, 0.94], [2, 0.84], [3.6, 0.72], [5.5, 0.56], [7, 0.3]].map(([y, f]) => Array.from({ length: n }, (_, i): Pt => {
    const a = (i / n) * 2 * PI;
    const r = CLUMP.radius * f * (0.93 + 0.07 * cos(a * 3 - 1.2) + 0.05 * cos(a * 9) * f);
    return [cos(a) * r, y, sin(a) * r];
  })), true, ([, y]) => lerp(0.7, 1, clamp(y / 6, 0, 1)));
  return mergeGeometries([foot, ...CLUMP.stems.map(({ x, z }) => stem([0, 0.15, 0.4, 0.7, 1].map((t) => ({ x: x * lerp(1, 2.4, t), y: t * (GIANT.tall + 3), z: z * lerp(1, 2.4, t), r: lerp(1.5, 0.9, t) })), phone ? 7 : 10))]);
}

/** Leaves on a string that hangs down from a place. */
function vine(leaves: Leaves, r: () => number, at: Pt, long: number, size: number): void {
  const [dark, light] = [new THREE.Color('#12441a'), new THREE.Color('#58a034')];
  for (let d = size * 0.4; d < long; d += size * 0.6) {
    const a = r() * 6.3;
    const s = size * (0.7 + r() * 0.5) * (1 - (d / long) * 0.45);
    leaves.sprig(new THREE.Vector3(at[0] + sin(d * 0.5 + at[0]) * 0.25, at[1] - d, at[2] + cos(d * 0.4) * 0.25), new THREE.Vector3(cos(a) * 0.6, 0.6, sin(a) * 0.6), new THREE.Vector3(cos(a), 0.15, sin(a)), new THREE.Vector3(0, -1, 0), s * 0.55, s, dark.clone().lerp(light, r()), false);
  }
}

/** The wide, flat crown of a giant tree, with vines that hang from it. */
function canopyGeometry(variant: number, phone: boolean): THREE.BufferGeometry {
  const r = rng(variant * 13 + 3);
  const out: THREE.BufferGeometry[] = [];
  const balls: { at: Pt; r: number }[] = [{ at: [0, 58, 0], r: 11 }];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = ((i + r() * 0.5) / n) * 2 * PI;
    const far = 13 + r() * 7;
    balls.push({ at: [cos(a) * far, 48 + r() * 7, sin(a) * far], r: 7.5 + r() * 3 });
  }
  const [dark, light] = [['#165a1a', '#80d03c'], ['#125022', '#62bc40']][variant];
  crown(out, { balls, mid: [0, 48, 0], tall: 17, dark, light, count: phone ? 20 : 38, size: phone ? 8 : 6.6, flat: 0.55, seed: variant + 70 });
  const leaves = new Leaves();
  for (let i = 0; i < (phone ? 4 : 8); i++) {
    const [a, far] = [r() * 6.3, 3.5 + r() * 12];
    vine(leaves, r, [cos(a) * far, 48, sin(a) * far], 8 + r() * 12, phone ? 2.6 : 1.9);
  }
  out.push(leaves.build());
  return mergeGeometries(out);
}

/** One long leaf, folded along its middle, that rises and then bends down. */
function leaf(pos: number[], col: number[], a: number, long: number, wide: number, rise: number, low: THREE.Color, high: THREE.Color): void {
  const [c, s] = [cos(a), sin(a)];
  const at = (t: number, side: number): Pt => {
    const w = wide * sin(PI * clamp(0.08 + t * 0.92, 0, 1)) ** 0.7 * side;
    const out = long * t * (1 - 0.18 * t);
    return [c * out - s * w, long * rise * (t * 1.75 - t * t * 1.35) + Math.abs(w) * 0.32, s * out + c * w];
  };
  const rows = [0, 0.25, 0.55, 0.8, 1];
  for (let i = 0; i + 1 < rows.length; i++) {
    for (const side of [-1, 1]) {
      const [p, q, u, v] = [at(rows[i], 0), at(rows[i + 1], 0), at(rows[i], side), at(rows[i + 1], side)];
      pos.push(...p, ...q, ...u, ...u, ...q, ...v);
      for (const t of [rows[i] - 0.15, rows[i + 1] - 0.15, rows[i] + 0.12, rows[i] + 0.12, rows[i + 1] - 0.15, rows[i + 1] + 0.12]) low.clone().lerp(high, clamp(t * (side < 0 ? 1 : 0.7), 0, 1)).toArray(col, col.length);
    }
  }
}
function leafy(pos: number[], col: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // They are lit like a small dome, whichever way each side of a leaf is turned.
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.flatMap((_, i) => (i % 3 ? [] : new THREE.Vector3(pos[i] * 0.45, 1, pos[i + 2] * 0.45).normalize().toArray())), 3));
  return plain(g, 0.7);
}

/** The small things on the floor of the jungle. */
export function jungleGeometry(kind: PropKind, variant: number, phone: boolean): THREE.BufferGeometry {
  const k = new Kit();
  const r = rng(variant * 37 + kind.length * 5);
  const out: THREE.BufferGeometry[] = [];
  const rust = ['#7a3a1c', '#8e4a22', '#5c2f1a'];
  if (kind === 'broad' || kind === 'bloom') {
    const [pos, col]: number[][] = [[], []];
    const [low, high] = [['#0b3f12', '#4fae34'], ['#124c16', '#78c43c']][variant % 2].map((c) => new THREE.Color(c));
    const n = phone ? 6 : kind === 'bloom' ? 7 : 9;
    for (let i = 0; i < n; i++) leaf(pos, col, i * 2.4 + r() * 0.5, 1.7 + r() * 1.1, 0.34 + r() * 0.16, 0.6 + (i / n) * 0.75, low, high);
    out.push(leafy(pos, col));
    if (kind === 'bloom') for (let i = 0; i < 3; i++) {
      const [a, tall] = [i * 2.1 + r(), 1.9 + r() * 0.8];
      const [x, z] = [cos(a) * 0.3, sin(a) * 0.3];
      k.cyl(0.035, tall, [x, tall / 2, z], '#4d6a1c', 'matte', [0, 0, 0], 4);
      for (let j = 0; j < 5; j++) k.cyl(0.11, 0.42, [x + (j % 2 ? 0.14 : -0.14), tall - 0.1 - j * 0.2, z], j ? '#d8261a' : '#ffb21f', 'matte', [0, 0, j % 2 ? -0.9 : 0.9], 4, 0.01);
    }
  } else if (kind === 'fern') {
    const leaves = new Leaves();
    const [dark, light] = [['#124a18', '#52a83c'], ['#1a5216', '#74b83c']][variant % 2].map((c) => new THREE.Color(c));
    for (let i = 0; i < (phone ? 8 : 13); i++) {
      const a = i * 2.4 + r() * 0.4;
      const up = 0.35 + (i % 3) * 0.3;
      const way = new THREE.Vector3(cos(a), up, sin(a)).normalize();
      const long = 1.5 + r() * 0.6;
      leaves.sprig(way.clone().multiplyScalar(long * 0.5), new THREE.Vector3(cos(a) * 0.4, 1, sin(a) * 0.4).normalize(), new THREE.Vector3(-cos(a) * up, 1, -sin(a) * up).normalize(), way, long * 0.62, long, dark.clone().lerp(light, 0.2 + r() * 0.7), true);
    }
    return leaves.build();
  } else if (kind === 'barrels') {
    for (const [x, z, h, turn] of [[0, 0, 1.15, 0], [0.95, 0.25, 1.05, 0.12]]) {
      const main = x ? '#b8b0a0' : '#a52a1a';
      k.cyl(0.42, h, [x, h / 2, z], main, 'matte', [turn, 0, 0], 12);
      for (const t of [0.05, 0.36, 0.68, 0.97]) k.cyl(0.45, 0.06, [x, h * t, z], rust[2], 'matte', [turn, 0, 0], 12);
      k.cyl(0.435, 0.22, [x, h * 0.52, z], x ? '#a52a1a' : '#c9c0ae', 'matte', [turn, 0, 0], 12);
    }
  } else if (kind === 'tank') {
    k.cyl(1.05, 4.1, [0, 1.85, 0], rust[0], 'matte', [0, 0, PI / 2], 16);
    for (const x of [-1.5, 0, 1.5]) k.cyl(1.09, 0.16, [x, 1.85, 0], rust[2], 'matte', [0, 0, PI / 2], 16);
    for (const x of [-1.5, 1.5]) for (const z of [-0.8, 0.8]) k.plate([0.18, 2.4, 0.18], [x, 0.6, z], rust[2], 'matte');
    k.plate([4.12, 0.5, 0.06], [0, 1.9, 1.07], '#a8431c', 'matte');
    k.cyl(0.24, 0.4, [0.8, 3, 0], rust[1], 'matte', [0, 0, 0], 10);
    k.plate([2.4, 0.08, 1.1], [-0.5, 2.88, 0], '#53701c', 'matte');
  } else if (kind === 'wreck') {
    k.box([1.7, 0.55, 3.9], [0, 0.55, 0], rust[0], 'matte', [0, 0, 0.05], 0.1);
    k.box([1.5, 0.35, 1.25], [0, 0.95, 1.25], rust[1], 'matte', [0.05, 0, 0.05], 0.1);
    k.box([1.62, 0.5, 1.6], [0, 1, -1.05], rust[2], 'matte', [0, 0, 0.05], 0.08);
    for (const x of [-0.72, 0.72]) {
      k.plate([0.08, 0.75, 0.08], [x, 1.35, 0.5], rust[2], 'matte', [-0.35, 0, 0]);
      k.plate([0.08, 0.7, 0.08], [x, 1.35, -1.1], rust[2], 'matte');
      k.plate([0.08, 0.08, 1.5], [x, 1.68, -0.4], rust[1], 'matte');
      k.cyl(0.42, 0.3, [x * 1.22, 0.32, -1.25], '#1d1a18', 'matte', [0, 0, PI / 2], 12);
      k.cyl(0.17, 0.32, [x * 1.24, 0.42, 1.25], rust[2], 'matte', [0, 0, PI / 2], 8);
      k.cyl(0.13, 0.06, [x * 0.75, 0.75, 1.96], '#c9b88a', 'matte', [PI / 2, 0, 0], 10);
    }
    k.plate([1.5, 0.08, 0.08], [0, 1.68, 0.32], rust[1], 'matte');
    k.plate([1.0, 0.36, 0.05], [0, 0.72, 1.97], '#2a1a12', 'matte');
    // Plants have started to take it back.
    k.plate([1.1, 0.05, 1.0], [-0.15, 1.15, 1.2], '#5a7a1e', 'matte', [0.05, 0.3, 0.05]);
    const leaves = new Leaves();
    for (let i = 0; i < 9; i++) vine(leaves, r, [(r() - 0.5) * 1.8, 1.25 + r() * 0.4, (r() - 0.5) * 3.8], 0.9, 0.7);
    out.push(leaves.build());
  }
  for (const m of k.build().children) out.push(plain((m as THREE.Mesh).geometry));
  return mergeGeometries(out);
}

export const lit = (kind: Stone): THREE.MeshStandardMaterial => {
  const m = rockMaterial(1, true, kind);
  m.defines!.LIT = '';
  return m;
};
export const solid = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};

/** The hollow log that people drive through, the trunk that they drive along, and the great tree with its roots over the road. */
function wood(track: Track, shade: Shade, phone: boolean): THREE.Object3D[] {
  const parts: THREE.BufferGeometry[] = [];
  const day = (x: number, y: number, z: number): [number, number] => [shade.sun(x, y, z, 7), 0.55 + 0.45 * shade.sky(x, y, z)];
  // The log is one skin that goes along its outside, round its torn end, and back along its inside.
  const n = phone ? 16 : 28;
  const ds = Array.from({ length: phone ? 10 : 20 }, (_, i, all = phone ? 9 : 19) => lerp(LOG.from, LOG.to, i / all));
  const ringAt = (d: number, r: number, torn: number): Pt[] => Array.from({ length: n }, (_, i): Pt => {
    const a = (i / n) * 2 * PI;
    const p = frameAt(LOG.way, d + torn * (0.6 + 0.9 * sin(i * 2.3) + 0.5 * sin(i * 5.1)));
    const f = r * (r > LOG.inside ? 1 + 0.035 * sin(i * 3 + d * 0.4) + 0.02 * sin(i * 7) : 1);
    return [p.x - p.tz * cos(a) * f, p.y + LOG.up + sin(a) * f, p.z + p.tx * cos(a) * f];
  });
  const outer = LOG.inside + LOG.bark;
  const last = ds.length - 1;
  const rows = [...ds.map((d, i) => ringAt(d, outer, i === 0 ? -1 : i === last ? 1 : 0)), ...ds.map((_, i) => ringAt(ds[last - i], LOG.inside, i === 0 ? 1 : i === last ? -1 : 0))];
  rows.push(rows[0]);
  const dark = (row: number): number => Math.min(row - ds.length, 2 * last + 1 - row) / last;
  parts.push(skin(rows, true, (_, row) => (row > last && row <= 2 * last + 1 ? 0.8 : 1), ([x, y, z], row) => (row > last && row <= 2 * last + 1 ? [0.12, lerp(0.95, 0.34, clamp(dark(row) * 3, 0, 1))] : day(x, y, z))));
  const stub = (from: Pt, to: Pt, r: number): void => {
    parts.push(stem([0, 0.35, 0.7, 1].map((t) => ({ x: lerp(from[0], to[0], t), y: lerp(from[1], to[1], t) + sin(t * PI) * 0.3, z: lerp(from[2], to[2], t), r: r * (1 - t * 0.55) })), 8, () => [0.8, 0.8]));
  };
  for (const [d, a, long] of [[88, 1.1, 5], [104, 2.2, 6.5], [121, 0.7, 4]]) {
    const p = frameAt(LOG.way, d);
    const go = (r: number): Pt => [p.x - p.tz * cos(a) * r + p.tx * (r - outer) * 0.6, p.y + LOG.up + sin(a) * r, p.z + p.tx * cos(a) * r + p.tz * (r - outer) * 0.6];
    stub(go(outer - 0.4), go(outer + long), 0.75);
  }

  // The fallen trunk is flat on top, as far as the wheels can go.
  const { samples } = track.decks.find((d) => !d.rails)!;
  const line: [number, number][] = [[-3.2, 0.02], [-1.6, 0.05], [0, 0.06], [1.6, 0.05], [3.2, 0.02], [3.8, -0.7], [3.95, -1.9], [3.4, -3.5], [2, -4.8], [0, -5.3], [-2, -4.8], [-3.4, -3.5], [-3.95, -1.9], [-3.8, -0.7]];
  const cuts = samples.filter((_, i) => i % 2 === 0 || i === samples.length - 1);
  const across = (p: (typeof samples)[number], f = 1, on = 0): Pt[] => line.map(([o, y], i): Pt => {
    const g = i > 4 ? f * (1 + 0.05 * sin(i * 2.7 + p.d * 0.35)) : f;
    return [p.x - p.tz * o * g + p.tx * on, p.y + (i > 4 ? y * g : y), p.z + p.tx * o * g + p.tz * on];
  });
  const [head, tail] = [cuts[0], cuts[cuts.length - 1]];
  parts.push(skin([across(head, 0.02, -1), ...cuts.map((p) => across(p)), across(tail, 0.02, 1)], true, (_, __, i) => (i <= 4 ? 2 : 1), ([x, y, z], _, i) => (i <= 4 ? day(x, y + 0.5, z) : [0.35, 0.7])));
  for (const [i, side, long] of [[9, 1, 7], [15, -1, 9], [22, 1, 6], [27, -1, 5]]) {
    const p = samples[Math.min(i, samples.length - 3)];
    const go = (o: number, y: number, on: number): Pt => [p.x - p.tz * o * side + p.tx * on, p.y + y, p.z + p.tx * o * side + p.tz * on];
    stub(go(3.2, -1.8, 0), go(3.2 + long, -0.8 + long * 0.35, long * 0.5), 0.8);
  }

  for (const horn of HORNS) parts.push(stem(horn, phone ? 7 : 10, () => [1, 1], 3));

  // The great tree. More roots than those over the road hold it up on the other sides.
  const low = track.heightAt(TREE.x, TREE.z);
  const sides = phone ? 14 : 24;
  parts.push(skin([[-3, 1.35], [0, 1.25], [2.5, 1.12], [6, 1], [12, 0.88], [26, 0.76], [48, 0.66], [74, 0.5]].map(([y, f]) => Array.from({ length: sides }, (_, i): Pt => {
    const a = (i / sides) * 2 * PI;
    const r = TREE.radius * f * (1 + 0.1 * cos(a * 5) + 0.05 * cos(a * 11 + y * 0.05));
    return [TREE.x + cos(a) * r, low + y, TREE.z + sin(a) * r];
  })), true, () => 1, ([x, y, z]) => (y > 30 ? [0.9, 0.9] : day(x, y, z))));
  for (const root of TREE.roots) parts.push(stem(root, phone ? 8 : 12, ([x, y, z]) => day(x, y, z)));
  for (const root of BACK) parts.push(stem(root, phone ? 6 : 9, ([x, y, z]) => day(x, y, z)));

  // Leaves hang from the mouths of the log and from the roots.
  const [leaves, r] = [new Leaves(), rng(77)];
  for (const [d, on] of [[LOG.from, -1], [LOG.to, 1]]) {
    const p = frameAt(LOG.way, d);
    for (let i = 0; i < 13; i++) {
      const a = 0.35 + (i / 12) * (PI - 0.7);
      vine(leaves, r, [p.x - p.tz * cos(a) * outer + p.tx * on, p.y + LOG.up + sin(a) * outer * 0.98, p.z + p.tx * cos(a) * outer + p.tz * on], 1 + r() * 1.4 * (a > 1 && a < 2.1 ? 0.6 : 1.4), 1.1);
    }
  }
  for (const root of TREE.roots) for (let i = 2; i < 10; i++) for (let j = 0; j < 2; j++) {
    const p = root[i];
    vine(leaves, r, [p.x + (r() - 0.5) * 1.8, p.y - p.r * 0.5, p.z + (r() - 0.5) * 1.8], Math.min(p.y - 7, 1.5 + r() * 3), 1.2);
  }
  // The temple has them too, around the doors and the holes in its roof.
  for (let i = 0; i < 46; i++) {
    const front = i < 26;
    const p = frameAt(HALL.way, front ? HALL.from - 0.4 : HALLS[i % HALLS.length][i % 2]);
    const o = (r() - 0.5) * (front ? 44 : HALL.wall * 2);
    vine(leaves, r, [p.x - p.tz * o, p.y + (front ? (Math.abs(o) < 8 ? 17.5 : 9) : HALL.roof + 0.6), p.z + p.tx * o], front ? (Math.abs(o) < 6 ? 2 + r() * 4 : 2 + r() * 5) : 1 + r() * 2, 1.3);
  }
  const green = new THREE.InstancedMesh(withLight(leaves.build(), [0.75, 0.9]), plantMaterial(clock), 1);
  green.setMatrixAt(0, new THREE.Matrix4());
  green.receiveShadow = true;
  green.computeBoundingSphere();
  return [solid(mergeGeometries(parts), lit('bark')), green];
}

/** Where the roof of the temple has fallen in. */
const HALLS: [from: number, to: number][] = [[36, 41], [49, 53.5], [62, 67]].map(([a, b]) => [HALL.from + a, HALL.from + b]);

/** The temple: its walls and its broken roof, steps up to a shrine over the door, and a stone face whose mouth is the way in. */
function temple(): THREE.Mesh {
  const { way, from, to, wall, roof } = HALL;
  const pos: number[] = [];
  const col: number[] = [];
  const light: number[] = [];
  const block = (d0: number, d1: number, x0: number, x1: number, y0: number, y1: number, tone = 1): void => {
    const c = slab(way, d0, d1, x0, x1, y0, y1);
    const v = Array.from({ length: 8 }, (_, i) => new THREE.Vector3(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]));
    const mid = v.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / 8);
    // The corners count the distance along the way first, then the side, and then the height.
    for (const [i, face] of [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].entries()) {
      const q = face.map((k) => v[k]);
      const out = q[0].clone().add(q[2]).multiplyScalar(0.5).sub(mid);
      if (new THREE.Vector3().crossVectors(q[1].clone().sub(q[0]), q[2].clone().sub(q[0])).dot(out) < 0) q.reverse();
      // The faces that look into the hall are in the dark.
      const inside = d1 - d0 > 1.9 && d0 >= from - 0.1 && ((i === 2 && x0 === wall) || (i === 3 && x1 === -wall) || (i === 4 && y0 === roof));
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(...q[k].toArray());
        col.push(tone, tone, tone);
        light.push(...(inside ? [0.3, 0.42] : [1, 0.95]));
      }
    }
  };
  for (let d = from; d < to - 0.1; d += (to - from) / 12) {
    const e = d + (to - from) / 12;
    block(d, e, wall, 26, -3, 9);
    block(d, e, -26, -wall, -3, 9);
  }
  let d = from;
  for (const [a, b] of [...HALLS, [to, to]]) {
    for (; d < a - 0.1; d += (a - d) / Math.ceil((a - d) / 8)) block(d, d + (a - d) / Math.ceil((a - d) / 8), -wall - 1, wall + 1, roof, roof + 1.6);
    d = b;
  }
  // The steps of the pyramid over the first part of the hall, and a broken wall along the rest of it.
  for (let i = 0; i < 4; i++) block(from + 0.8 + i * 3, from + 33 - i * 3, -21 + i * 4.2, 21 - i * 4.2, (i ? 9 : 8.65) + i * 3.4, 12.4 + i * 3.4);
  const r = rng(12);
  for (let e = from + 34; e < to; e += 3.2) for (const s of [-1, 1]) for (const o of [wall + 0.5, 12, 19]) if (r() > 0.32) block(e, e + 3, Math.min(o * s, (o + 5) * s), Math.max(o * s, (o + 5) * s), 8.9, 10 + r() * 2.6, 0.85 + r() * 0.2);
  for (const [at, on] of [[from, -1], [to, 1]]) {
    const out = (x0: number, x1: number, y0: number, y1: number, far: number, tone = 1): void => block(on < 0 ? at - far : at, on < 0 ? at : at + far, x0, x1, y0, y1, tone);
    for (const s of [-1, 1]) {
      const side = (a: number, b: number, y0: number, y1: number, far: number, tone = 1): void => out(Math.min(a * s, b * s), Math.max(a * s, b * s), y0, y1, far, tone);
      side(wall, wall + 2.2, -3, roof, 1.8, 0.95);
      side(wall + 5.5, wall + 7.5, -3, 9.6, 1.1);
      side(17, 19, -3, 9.6, 1.1);
      if (on > 0) continue;
      // The face: ears, cheeks and eyes on both sides.
      side(5.6, 7.4, 10.4, 15.6, 0.9);
      side(2.3, 5.4, 9.9, 12, 1.7, 1.25);
      side(1.2, 4.6, 12.5, 14.9, 0.75, 0.07);
      side(1, 4.5, 12.15, 12.5, 1.25);
      side(2.1, 3.5, 12.9, 14.2, 1.05, 1.5);
    }
    out(-wall - 1.6, wall + 1.6, roof, roof + 1.3, on < 0 ? 1.9 : 1.5);
    if (on > 0) continue;
    out(-5.6, 5.6, 9.9, 17, 0.6);
    out(-5.6, 5.6, 14.9, 16.1, 2, 1.3);
    out(-0.95, 0.95, 11.2, 15, 2.2, 1.35);
    out(-1.7, 1.7, 10.7, 11.9, 2.5, 1.35);
    out(-6.8, 6.8, 17, 18.3, 1.4, 1.2);
    // Teeth hang over the way in.
    for (let i = 0; i < 8; i++) out(-3.9 + i, -3.05 + i, 7.7 + Math.abs(i - 3.5) * 0.08, roof, 1.6, 1.7);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aLight', new THREE.Float32BufferAttribute(light, 2));
  geo.computeVertexNormals();
  return solid(geo, lit('ruin'));
}

/** The bridge over the gorge: loose planks between thick yellow ropes. */
function ropeBridge(track: Track): THREE.Object3D[] {
  const { samples } = track.decks.find((d) => d.rails)!;
  const [k, r] = [new Kit(), rng(5)];
  const at = (s: number, o: number, y: number): Pt => {
    const f = clamp(s, 0, samples.length - 1.001);
    const [p, q, t] = [samples[Math.floor(f)], samples[Math.floor(f) + 1], f % 1];
    return [lerp(p.x, q.x, t) - p.tz * o, lerp(p.y, q.y, t) + y, lerp(p.z, q.z, t) + p.tx * o];
  };
  const step = samples[1].d - samples[0].d;
  const count = Math.floor(((samples.length - 1) * step) / 0.62);
  const half = samples[0].half + 0.6;
  for (let i = 0; i <= count; i++) {
    const f = (i / count) * (samples.length - 1);
    const p = samples[Math.min(samples.length - 1, Math.floor(f))];
    k.plate([half * 2 + r() * 0.5, 0.16, 0.54], at(f, (r() - 0.5) * 0.3, -0.07 - r() * 0.03), ['#6b4a2c', '#7d5a36', '#5a3e26', '#8a6a42'][Math.floor(r() * 4)], 'matte', [0, Math.atan2(p.tx, p.tz) + (r() - 0.5) * 0.03, (r() - 0.5) * 0.02]);
  }
  const posts = Math.round((count * 0.62) / 9);
  for (const side of [-1, 1]) {
    const o = side * (half - 0.1);
    for (const [y, sag, thick] of [[1.25, 0.28, 0.11], [0.62, 0.2, 0.075], [-0.2, 0, 0.13]]) {
      const pts = Array.from({ length: posts * 6 + 1 }, (_, i) => new THREE.Vector3(...at((i / (posts * 6)) * (samples.length - 1), o, y - sag * sin(((i % 6) / 6) * PI))));
      k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), posts * 6, thick, 6), '#d9a83a');
    }
    for (let i = 0; i <= posts; i++) {
      const end = i === 0 || i === posts;
      const [x, y, z] = at((i / posts) * (samples.length - 1), o + side * (end ? 0.35 : 0.1), 0);
      k.cyl(end ? 0.34 : 0.13, end ? 6.4 : 2, [x, y + (end ? 0.9 : 0.5), z], end ? '#5e4128' : '#6e4e30', 'matte', [0, 0, 0], 8, end ? 0.27 : 0.11);
      k.cyl(end ? 0.4 : 0.18, end ? 0.7 : 0.2, [x, y + (end ? 1.3 : 1.25), z], '#d9a83a', 'matte', [0, 0, 0], 8);
      if (end) k.cyl(0.38, 0.4, [x, y + 3.6, z], '#d9a83a', 'matte', [0, 0, 0], 8);
      // A long rope holds each end of the bridge from the top of its post.
      if (end) k.add(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(x, y + 3.6, z), new THREE.Vector3(...at(i ? samples.length - 1 - 7 : 7, o, 1.1))), 1, 0.08, 5), '#c9962e');
      if (i < posts) for (const t of [0.25, 0.5, 0.75]) {
        const [vx, vy, vz] = at(((i + t) / posts) * (samples.length - 1), o, 0.4);
        k.cyl(0.035, 1.1, [vx, vy, vz], '#b88a34', 'matte', [0, 0, 0], 4);
      }
    }
  }
  return k.build().children.slice();
}

/** Where the big waterfall comes down into the lake. */
function cascade(track: Track): { mesh: THREE.Mesh; foot: V3; mat: THREE.ShaderMaterial } {
  const [dx, dz] = [-0.8, -0.6];
  const l = (d: number): number => track.heightAt(LAKE.x + dx * d, LAKE.z + dz * d);
  let [low, high] = [20, 30];
  while (l(low) < WATER_Y - 0.2 && low < 90) low++;
  for (high = low; l(high) < 27 && high < low + 40; high++);
  const top = l(high) + 0.8;
  const wide = 11;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const rows = 22;
  for (let i = 0; i <= rows; i++) {
    // It runs over the edge first, and then falls.
    const t = i / rows;
    const d = t < 0.25 ? lerp(high + 12, high, t * 4) : lerp(high, low - 5, (t - 0.25) / 0.75);
    const drop = t < 0.25 ? 0 : ((high - d) / (high - low + 5)) ** 2;
    for (let j = 0; j <= 4; j++) {
      const o = (j / 2 - 1) * wide;
      const [x, z] = [LAKE.x + dx * d - dz * o, LAKE.z + dz * d + dx * o];
      pos.push(x, Math.max(lerp(top, WATER_Y - 0.5, drop), track.heightAt(x, z) + (d > low ? 0.7 : -9)), z);
      uv.push(j / 4, 1 - t);
      if (i < rows && j < 4) {
        const a = i * 5 + j;
        idx.push(a, a + 5, a + 1, a + 1, a + 5, a + 6);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = fallMaterial('0.42, 0.46, 0.32', '0.80, 0.82, 0.68');
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  return { mesh, mat, foot: { x: LAKE.x + dx * (low - 5), y: WATER_Y, z: LAKE.z + dz * (low - 5) } };
}

/** Slanted beams of sunlight that come through the gaps between the crowns, and mist over the water. */
function beams(track: Track, shade: Shade, foot: V3, phone: boolean): THREE.Object3D[] {
  const r = rng(19);
  const road = track.routes.flatMap((q) => q.samples.filter((_, i) => i % 4 === 0));
  const spots: number[] = [];
  const seeds: number[] = [];
  for (let i = 0; i < 4000 && seeds.length < (phone ? 40 : 80); i++) {
    const p = road[Math.floor(r() * road.length)];
    const o = (r() - 0.5) * 2 * (p.half + 12);
    const [x, z] = [p.x - p.tz * o, p.z + p.tx * o];
    const y = track.heightAt(x, z);
    if (shade.sun(x, y + 1, z) < 0.6 || p.deck) continue;
    let near = false;
    for (let j = 0; j < spots.length && !near; j += 4) near = hypot(spots[j] - x, spots[j + 2] - z) < 9;
    if (near) continue;
    spots.push(x, Math.max(y, WATER_Y) - 1, z, 2.4 + r() * 4.2);
    seeds.push(r());
  }
  // The widest one falls on the way onto the fallen trunk.
  spots.push(HORNS[0][0].x / 2 + HORNS[1][0].x / 2, HORNS[0][0].y, HORNS[0][0].z / 2 + HORNS[1][0].z / 2, 7);
  seeds.push(0.5);
  // A few come through the holes in the roof of the temple.
  for (const [a, b] of HALLS) {
    const p = frameAt(HALL.way, (a + b) / 2);
    const back = 4;
    spots.push(p.x - SUN_DIR.x * back, p.y + 6 - SUN_DIR.y * back, p.z - SUN_DIR.z * back, 2.2);
    seeds.push(2);
  }
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(spots), 4));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1));
  geo.instanceCount = seeds.length;
  const sun = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, ...GLOWING, uniforms: { uT: clock, uTile: { value: noiseTile() }, uSun: { value: SUN_DIR } },
    vertexShader: /* glsl */ `
      attribute vec4 aAt; attribute float aSeed; uniform vec3 uSun; varying vec2 vU; varying float vS, vFar;
      void main(){
        float tall = aSeed > 1.5 ? 11.0 : 62.0;
        vec3 w = aAt.xyz + uSun * position.y * tall;
        w += normalize(cross(uSun, cameraPosition - w)) * position.x * 2.0 * aAt.w * (1.0 - position.y * 0.35);
        vU = vec2(position.x * 2.0, position.y); vS = aSeed; vFar = distance(cameraPosition, w);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vU; varying float vS, vFar; uniform float uT; uniform sampler2D uTile;
      void main(){
        float side = 1.0 - abs(vU.x);
        float streak = texture2D(uTile, vec2(vU.x * 0.16 + vS * 7.0, vS * 3.0 + uT * 0.004)).r;
        float a = smoothstep(0.0, 0.7, side) * (vS == 0.5 ? 1.0 : smoothstep(0.32, 0.62, streak)) * smoothstep(0.0, 0.08, vU.y) * (1.0 - smoothstep(0.45, 1.0, vU.y));
        a *= smoothstep(5.0, 26.0, vFar) * (1.0 - smoothstep(150.0, 300.0, vFar));
        gl_FragColor = vec4(vec3(1.0, 0.80, 0.46) * a * ${phone ? '0.075' : '0.20'}, 0.0);
        #include <colorspace_fragment>
      }`,
  }));
  const list: { x: number; y: number; z: number; size: number }[] = [];
  for (const p of track.river) if (r() < (phone ? 0.35 : 0.7)) list.push({ x: p.x + (r() - 0.5) * 14, y: WATER_Y - 2, z: p.z + (r() - 0.5) * 14, size: 9 + r() * 8 });
  for (let i = 0; i < 9; i++) list.push({ x: foot.x + (r() - 0.5) * 26, y: WATER_Y - 2, z: foot.z + (r() - 0.5) * 20, size: 10 + r() * 9 });
  for (let i = 0; i < (phone ? 10 : 24); i++) {
    const p = road[Math.floor(r() * road.length)];
    const o = (r() < 0.5 ? -1 : 1) * (p.half + 10 + r() * 22);
    const [x, z] = [p.x - p.tz * o, p.z + p.tx * o];
    list.push({ x, z, y: track.heightAt(x, z) - 2, size: 9 + r() * 6 });
  }
  const mist = new THREE.Mesh(upright(list, r), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uT: clock, uTile: { value: noiseTile() } },
    vertexShader: UPRIGHT(3.2),
    fragmentShader: /* glsl */ `
      varying vec2 vU; varying float vS, vFar; uniform float uT; uniform sampler2D uTile;
      void main(){
        vec2 q = vU * 2.0 - 1.0; q.y = vU.y * 2.0 - 0.6;
        float n = texture2D(uTile, vU * vec2(0.24, 0.10) + vec2(vS * 9.0 + uT * 0.004, vS * 5.0)).r;
        float a = smoothstep(1.0, 0.1, length(q)) * smoothstep(0.25, 0.75, n);
        a *= smoothstep(8.0, 34.0, vFar) * (1.0 - smoothstep(260.0, 420.0, vFar));
        gl_FragColor = vec4(0.80, 0.90, 0.92, a * 0.34);
        #include <colorspace_fragment>
      }`,
  }));
  sun.frustumCulled = mist.frustumCulled = false;
  [sun.renderOrder, mist.renderOrder] = [4, 3];
  return [mist, sun];
}

/** A hazy golden sky behind two rows of far-off treetops. */
export function jungleSky(): THREE.Group {
  const g = new THREE.Group();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uSun: { value: SUN_DIR }, uTile: { value: noiseTile() } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `varying vec3 vD; uniform vec3 uSun; uniform sampler2D uTile;
      void main(){ vec3 d = normalize(vD); float h = max(d.y, 0.0);
        vec3 c = mix(vec3(0.66,0.66,0.54), vec3(0.36,0.54,0.60), smoothstep(0.02, 0.75, h));
        float cloud = texture2D(uTile, d.xz / (h + 0.2) * 0.09).r * 0.65 + texture2D(uTile, d.xz / (h + 0.2) * 0.31).r * 0.35;
        c = mix(c, vec3(0.90,0.86,0.76), smoothstep(0.48, 0.72, cloud) * 0.6);
        float s = max(dot(d, uSun), 0.0);
        c += vec3(1.0,0.76,0.36) * (pow(s, 5.0) * 0.30 + pow(s, 60.0) * 0.7);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  g.add(sky);
  for (const [far, tall, colour, seed] of [[900, 150, '#94a294', 3], [640, 90, '#6f8670', 8]] as const) {
    const n = 480;
    const rows = [0, 1].map((up) => Array.from({ length: n }, (_, i): Pt => {
      const a = (i / n) * 2 * PI;
      const bump = noise(cos(a) * 9 + seed, sin(a) * 9) * 0.35 + (1 - Math.abs(noise(cos(a) * 30, sin(a) * 30 + seed))) * 0.3;
      return [cos(a) * far, up ? tall * (0.55 + bump) : -160, sin(a) * far];
    }));
    const ring = new THREE.Mesh(skin(rows, true, () => 1), new THREE.MeshBasicMaterial({ color: colour, fog: false, side: THREE.DoubleSide }));
    ring.renderOrder = -1;
    g.add(ring);
  }
  return g;
}

/** The giant trees, in patches, so that those behind the camera cost nothing. */
function giants(props: Prop[], shade: Shade, phone: boolean): { out: THREE.InstancedMesh[]; fell: (p: Prop) => Felled } {
  const [bark, leaf] = [rockMaterial(1, false, 'bark'), plantMaterial(clock)];
  const patches = new Map<string, Prop[]>();
  for (const p of props) {
    if (p.kind !== 'giant' && p.kind !== 'clump') continue;
    const key = `${p.kind}|${p.kind === 'clump' ? 0 : p.variant % 2}|${Math.floor(p.x / 180)}|${Math.floor(p.z / 180)}`;
    patches.get(key)?.push(p) ?? patches.set(key, [p]);
  }
  const wood = { giant: [0, 1].map((v) => trunk(v, phone)), clump: [cluster(phone)] };
  const tops = [0, 1].map((v) => canopyGeometry(v, phone));
  const out: THREE.InstancedMesh[] = [];
  const where = new Map<Prop, { mesh: THREE.InstancedMesh; slot: number }[]>();
  const [m, up] = [new THREE.Matrix4(), new THREE.Vector3(0, 1, 0)];
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, list: { x: number; y: number; z: number; yaw: number; scale: number }[], light: number[], cast: boolean): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(withLight(geo, light), mat, list.length);
    list.forEach((p, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion().setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.scale, p.scale, p.scale))));
    mesh.castShadow = cast;
    mesh.receiveShadow = cast;
    mesh.computeBoundingSphere();
    out.push(mesh);
    return mesh;
  };
  for (const [key, list] of patches) {
    const [kind, v] = key.split('|') as ['giant' | 'clump', string];
    // The crowns are above all shade. The shade that they throw is baked into the ground, because it falls far away from them.
    const both = [add(wood[kind][Number(v)], bark, list, list.flatMap((p) => [Math.max(0.3, shade.sun(p.x, p.y + 3, p.z, 7)), 0.5 + 0.5 * shade.sky(p.x, p.y + 1, p.z)]), true),
      add(tops[Number(v)], leaf, list, list.flatMap(() => [1, 1]), false)];
    list.forEach((p, slot) => where.set(p, both.map((mesh) => ({ mesh, slot }))));
  }
  add(tops[0], leaf, [{ x: TREE.x, y: 4, z: TREE.z, yaw: 1, scale: 1.4 }], [1, 1], false);
  const fell = (p: Prop): Felled => {
    const [own, old] = [where.get(p)!, new THREE.Matrix4()];
    own[0].mesh.getMatrixAt(own[0].slot, old);
    const show = (to: THREE.Matrix4): void => own.forEach(({ mesh, slot }) => {
      mesh.setMatrixAt(slot, to);
      mesh.instanceMatrix.needsUpdate = true;
    });
    show(new THREE.Matrix4().makeScale(0, 0, 0));
    const wood = new THREE.BufferGeometry();
    const shape = own[0].mesh.geometry;
    for (const name of ['position', 'normal', 'color']) wood.setAttribute(name, shape.attributes[name].clone());
    wood.setIndex(shape.index!.clone());
    const n = shape.attributes.position.count;
    wood.setAttribute('aLight', new THREE.Float32BufferAttribute(Array.from({ length: n * 2 }, () => 0.9), 2));
    const crown = new THREE.InstancedMesh(withLight(own[1].mesh.geometry, [1, 1]), leaf, 1);
    crown.setMatrixAt(0, new THREE.Matrix4());
    return { trunk: wood, bark: lit('bark'), crown, back: () => show(old) };
  };
  return { out, fell };
}

/** A giant tree that has been taken out of the forest, so that it can fall: its trunk, its bark and its crown. `back` puts it back. */
export interface Felled { trunk: THREE.BufferGeometry; bark: THREE.Material; crown: THREE.InstancedMesh; back: () => void }

/** Everything that only this map has. `glow` are the beams and the mist, which no mirror needs. */
export function jungleThings(track: Track, props: Prop[], shade: Shade, phone: boolean): { add: THREE.Object3D[]; glow: THREE.Object3D[]; foot: V3; tick: (t: number) => void; fell: (p: Prop) => Felled } {
  const trees = giants(props, shade, phone);
  const fall = cascade(track);
  const glow = beams(track, shade, fall.foot, phone);
  return {
    add: [...trees.out, ...wood(track, shade, phone), temple(), ...ropeBridge(track), fall.mesh, ...glow],
    glow, foot: fall.foot, fell: trees.fell,
    tick: (t) => {
      clock.value = t;
      fall.mat.uniforms.uT.value = t;
    },
  };
}
