import * as THREE from 'three';
import { HUB, POND } from '../sim/maps/carnivalroute';
import { carnivalTents, STALL, TENT, type Tent } from '../sim/maps/carnivaltents';
import { nearestOf } from '../sim/nearest';
import { clamp, noise, rng } from '../sim/noise';
import type { Race } from '../sim/race';
import type { Track } from '../sim/track';
import { Cloth, copies, fairMaterial, joined, one, swag, two } from './carnivalkit';
import type { Gather } from './carnivalrides';
import { still } from './coastkit';
import { clock } from './hell';
import type { XYZ } from './kit';
import { noiseTile } from './rock';

const { sin, cos, atan2, hypot, PI, max, min, sqrt } = Math;
const up = new THREE.Vector3(0, 1, 0);
const spun = (x: number, y: number, z: number, turn: number, s: number | XYZ = 1): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, turn), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));

/** A round tent for a radius of 1, lit from inside, with points of cloth along the edge of its roof and a golden ball on top. */
function tent(stripes: number, phone: boolean): THREE.BufferGeometry {
  const k = new Cloth();
  const { wall, top } = TENT;
  k.turned([[1, -0.3], [1, 0.02], [0.985, wall * 0.96]], stripes, '', '', [0.42, 0.42, 0.22], true);
  // The roof hangs in a soft bow from its top.
  k.turned([[1.045, wall], [0.72, wall + 0.13], [0.36, wall + 0.34], [0.05, top]], stripes, '', '', [0.14, 0.18, 0.26, 0.18], true, phone ? 1 : 2);
  for (let i = 0; i < stripes; i++) {
    const [a, b] = [(i / stripes) * 2 * PI, ((i + 1) / stripes) * 2 * PI];
    const m = (a + b) / 2;
    const g = new THREE.BufferGeometry().setFromPoints([[a, wall], [b, wall], [m, wall - 0.095]].map(([q, y]) => new THREE.Vector3(cos(q) * 1.05, y, sin(q) * 1.05)));
    g.setIndex([0, 1, 2]);
    g.computeVertexNormals();
    k.add(g, '#ffffff', i % 2 ? one(0.25) : two(0.25));
  }
  // Its door looks along +Z, and warm light comes out of it.
  k.box([0.34, 0.36, 0.05], [0, 0.17, 0.985], '#ffb45a', 1.7).box([0.05, 0.4, 0.08], [-0.2, 0.18, 0.99], '#ffd23c', 0.6).box([0.05, 0.4, 0.08], [0.2, 0.18, 0.99], '#ffd23c', 0.6);
  k.ball(0.055, [0, top + 0.05, 0], '#ffd23c', 1.3, 1);
  // A flag in the wind.
  k.rod(0.012, [0, top, 0], [0, top + 0.36, 0], '#efeaf6', 0.3, 4);
  const flag = new THREE.BufferGeometry().setFromPoints([[0, 0.36, 0], [0, 0.2, 0], [0.3, 0.27, 0.05]].map(([x, y, z]) => new THREE.Vector3(x, top + y, z)));
  flag.setIndex([0, 1, 2]);
  flag.computeVertexNormals();
  return joined(k.add(flag, '#ffffff', one(0.7)));
}

/** A stall with a striped roof. Its counter looks along +X. */
function stall(phone: boolean): THREE.BufferGeometry {
  const { long, wide, back, front } = STALL;
  const k = new Cloth();
  const w = wide / 2;
  k.box([wide - 0.3, 1.15, long - 0.2], [0, 0.4, 0], '#ffffff', one(0.2)).box([wide, 0.14, long], [0.05, 1.02, 0], '#c9b795', 0.12);
  k.box([0.25, back + 1, long - 0.2], [-w + 0.2, back / 2 - 0.5, 0], '#ffb450', 0.8);
  for (const z of [-1, 1]) k.box([wide - 0.4, back + 1, 0.2], [0, back / 2 - 0.5, z * (long / 2 - 0.2)], '#ffffff', one(0.35));
  for (const z of [-1, 0, 1]) k.box([0.2, front, 0.2], [w - 0.15, front / 2, z * (long / 2 - 0.2)], '#fff1d2', 0.35);
  // Shelves full of prizes.
  const r = rng(3);
  for (let row = 0; row < 2; row++) for (let i = 0; i < 9; i++) k.ball(0.32 + r() * 0.18, [-w + 0.75 + row * 0.1, 1.55 + row * 0.95, (i / 8 - 0.5) * (long - 1.6)], ['#ff5fa2', '#6fd3ff', '#8be36a', '#ffe15a', '#c79bff', '#ff8a4a'][Math.floor(r() * 6)], 0.6, phone ? 0 : 1);
  // The roof slopes up towards the road, and hangs over the counter in points.
  const n = 7;
  for (let i = 0; i < n; i++) {
    const [a, b] = [-long / 2 - 0.2 + (i / n) * (long + 0.4), -long / 2 - 0.2 + ((i + 1) / n) * (long + 0.4)];
    const quad = (p: XYZ[]): THREE.BufferGeometry => { const g = new THREE.BufferGeometry().setFromPoints(p.map((q) => new THREE.Vector3(...q))); g.setIndex(p.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]); g.computeVertexNormals(); return g; };
    const tone = i % 2 ? two(0.16) : one(0.16);
    k.add(quad([[-w - 0.2, back, a], [-w - 0.2, back, b], [w + 0.1, front, b], [w + 0.1, front, a]]), '#ffffff', tone);
    k.add(quad([[w + 0.12, front + 0.02, a], [w + 0.12, front + 0.02, b], [w + 0.12, front - 0.62, (a + b) / 2]]), '#ffffff', i % 2 ? two(0.3) : one(0.3));
  }
  // A mast for the string of bulbs, and a star over the roof.
  k.rod(0.08, [0, 3.4, 0], [0, 8.2, 0], '#efeaf6', 0.25, 5).ball(0.28, [0, 8.3, 0], '#ffd23c', 1.4, 1);
  return joined(k);
}

/** A round tree or a tall one, darker than the lawn so that the lamps stand out from it. */
function tree(tall: boolean, phone: boolean): THREE.BufferGeometry {
  const k = new Cloth();
  k.rod(0.32, [0, -1.2, 0], [0, 3, 0], '#3a2c48', 0.05, 5, 0.2);
  const lumps: [number, number, number, number, number][] = tall ? [[0, 3.0, 0, 1.9, 2.2], [0.2, 5.6, 0.1, 1.55, 2.4], [0, 8.3, 0, 0.95, 2.3]] : [[0, 4.6, 0, 2.6, 2.1], [1.4, 3.9, 0.8, 1.7, 1.4], [-1.3, 4.2, -0.9, 1.8, 1.5], [0.2, 6.2, -0.4, 1.7, 1.5]];
  for (const [x, y, z, r, h] of phone ? lumps.slice(0, 3) : lumps) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
      const f = 0.85 + 0.35 * noise(a * 2.2 + x * 3, c * 2.2 + b * 1.7 + y);
      p.setXYZ(i, a * f * r + x, b * f * h + y, c * f * r + z);
    }
    g.computeVertexNormals();
    k.add(g, '#ffffff', one(0.10));
  }
  return joined(k);
}

/** A big yellow duck, one metre from its middle to its breast. It looks along +Z. */
function duck(phone: boolean): THREE.BufferGeometry {
  const d = phone ? 1 : 2;
  const k = new Cloth().ball([0.86, 0.62, 1.05], [0, 0.32, 0], '#ffd02a', 0.42, d).ball([0.4, 0.42, 0.5], [0, 0.72, -0.85], '#ffd02a', 0.42, 1, new THREE.Euler(0.7, 0, 0)).ball(0.56, [0, 1.25, 0.55], '#ffdc3c', 0.46, d);
  k.ball([0.33, 0.1, 0.36], [0, 1.16, 1.12], '#ff7a1a', 0.55, 1);
  for (const s of [-1, 1]) k.ball([0.2, 0.36, 0.62], [s * 0.78, 0.46, -0.1], '#ffbe1a', 0.4, 1, new THREE.Euler(0.25, 0, 0)).ball([0.11, 0.14, 0.09], [s * 0.27, 1.42, 1.0], '#101024', 0, 1).ball(0.04, [s * 0.25, 1.47, 1.09], '#ffffff', 1.4, 0);
  return joined(k);
}

/** A hot air balloon that stands over the hills with a light in it. */
function air(phone: boolean): THREE.BufferGeometry {
  const k = new Cloth();
  k.turned([[0.16, 0.52], [0.52, 0.92], [0.88, 1.42], [1, 1.95], [0.86, 2.48], [0.48, 2.85], [0, 2.98]], 12, '', '', [1.1, 0.9, 0.6, 0.36, 0.24, 0.18, 0.16], true, phone ? 1 : 2);
  k.box([0.3, 0.22, 0.3], [0, 0.05, 0], '#a86a3a', 0.4).ball(0.09, [0, 0.42, 0], '#ffd27a', 3, 1);
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.rod(0.01, [x * 0.13, 0.15, z * 0.13], [x * 0.1, 0.55, z * 0.1], '#efeaf6', 0.4, 3);
  return joined(k);
}

/** Dark water with ripples, in which the bulbs of the fair show as long streaks. */
function pondWater(level: number): THREE.Mesh {
  const g = new THREE.CircleGeometry(POND.r + 3, 40).rotateX(-PI / 2).scale(1, 1, 1 / POND.flat).translate(POND.x, level, POND.z);
  const m = new THREE.MeshStandardMaterial({ color: '#0a2450', roughness: 0.16, metalness: 0, transparent: true });
  m.customProgramCacheKey = () => 'carnivalpond';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTile: { value: noiseTile() }, uT: clock });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uTile; uniform float uT;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 p = vW.xz; float n1 = texture2D(uTile, p * 0.05 + uT * 0.011).r, n2 = texture2D(uTile, p * 0.083 - uT * 0.013).r;
        diffuseColor.a = 0.94;`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4((n1 - 0.5) * 0.10, 0.0, (n2 - 0.5) * 0.10, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        // The streaks lie across the ripples and always point towards the eye.
        vec3 to = normalize(vW - cameraPosition); vec2 way = normalize(to.xz + 1e-5), side = vec2(-way.y, way.x);
        float a = atan(way.y, way.x) * 9.0 + (n1 + n2 - 1.0) * 0.9, k = floor(a), f = abs(fract(a) - 0.5) * 2.0;
        vec3 c = mod(k, 3.0) < 0.5 ? vec3(1.0,0.18,0.52) : mod(k, 3.0) < 1.5 ? vec3(0.12,0.80,0.95) : vec3(1.0,0.66,0.12);
        float broken = smoothstep(0.40, 0.62, texture2D(uTile, vec2(dot(p, way) * 0.10, dot(p, side) * 0.012) + uT * 0.012).r);
        totalEmissiveRadiance += c * smoothstep(0.75, 0.0, f) * (0.15 + 0.85 * broken) * 0.55 * (0.25 + 0.75 * pow(1.0 - abs(to.y), 3.0)) + vec3(0.010,0.045,0.13) * (0.7 + 0.6 * n1);`);
  };
  const mesh = still(new THREE.Mesh(g, m));
  mesh.receiveShadow = true;
  return mesh;
}

/** How far a place is from the edge of the nearest road, and from the way of the big wheel. */
export function lawns(track: Track): (x: number, z: number) => number {
  const at = track.routes.flatMap((r) => r.samples.filter((_, i) => i % 3 === 0).map((p) => [p.x, p.z, p.half] as const));
  const wide = at.map((p) => p[2]);
  const near = nearestOf(at, wide);
  return (x, z) => { const i = near(x, z); return hypot(at[i][0] - x, at[i][1] - z) - wide[i]; };
}

/** The tents, the stalls, the trees, the balloons and the pond, with all strings of bulbs between them. */
export function crowd(track: Track, { k, lights, glows, pools }: Gather, mat: THREE.Material, phone: boolean): { add: THREE.Object3D[]; timed: (time: number, race: Race | null) => void } {
  const add: THREE.Object3D[] = [];
  const list = carnivalTents();
  const free = lawns(track);
  const ground = (x: number, z: number): number => track.heightAt(x, z);
  const tents = list.filter((t) => t.kind === 'tent');
  const r = rng(23);
  for (const stripes of new Set(tents.map((t) => t.stripes))) add.push(copies(tent(stripes, phone), mat, tents.filter((t) => t.stripes === stripes).map((t) => ({ m: spun(t.x, ground(t.x, t.z), t.z, t.turn, t.r), one: t.cloth[0], two: t.cloth[1] }))));
  const stalls = list.filter((t) => t.kind === 'stall');
  if (stalls.length) add.push(copies(stall(phone), mat, stalls.map((t) => ({ m: spun(t.x, ground(t.x, t.z), t.z, t.turn), one: t.cloth[0], two: t.cloth[1] }))));

  const top = (t: Tent): XYZ => [t.x, ground(t.x, t.z) + (t.kind === 'tent' ? t.r * TENT.top + 0.6 : 8.3), t.z];
  for (const t of tents) {
    const y = ground(t.x, t.z);
    // Bulbs along the edge of the roof, and up its seams.
    const n = Math.round(t.r * (phone ? 1.5 : 2.4));
    for (let i = 0; i < n; i++) { const a = (i / n) * 2 * PI; lights.push({ x: t.x + cos(a) * t.r * 1.06, y: y + t.r * TENT.wall + 0.1, z: t.z + sin(a) * t.r * 1.06, k: i, size: 0.95 }); }
    glows.push({ x: t.x, y: y + t.r * 0.6, z: t.z, size: t.r * 1.9, colour: t.cloth[0], much: 0.17 });
    pools.push({ x: t.x, z: t.z, r: t.r * 1.5 + 14, colour: t.cloth[0] === '#d8283f' ? '#ff8a5a' : t.cloth[0] === '#1f9fc4' ? '#5fd8ff' : t.cloth[0] === '#7a3bd0' ? '#c08aff' : '#ffb04a', much: 1.5 });
    pools.push({ x: t.x + sin(t.turn) * (t.r + 3), z: t.z + cos(t.turn) * (t.r + 3), r: 10, colour: '#ffb45a', much: 1.2 });
  }
  for (const t of stalls) {
    const y = ground(t.x, t.z);
    const [cx, cz, sx, sz] = [cos(t.turn), -sin(t.turn), sin(t.turn), cos(t.turn)];
    pools.push({ x: t.x + cx * 7, z: t.z + cz * 7, r: 14, colour: '#ffb45a', much: 0.95 });
    for (let i = 0; i <= 8; i++) { const o = (i / 8 - 0.5) * STALL.long; lights.push({ x: t.x + cx * 2.75 + sx * o, y: y + STALL.front + 0.2, z: t.z + cz * 2.75 + sz * o, k: i, size: 1.1 }); }
    glows.push({ x: t.x + cx * 2, y: y + 2.4, z: t.z + cz * 2, size: 8, colour: '#ffb45a', much: 0.2 });
    // A bunch of balloons is tied to one of its corners.
    const [bx, bz] = [t.x - cx * 1.2 + sx * 4.6, t.z - cz * 1.2 + sz * 4.6];
    for (let i = 0; i < (phone ? 5 : 8); i++) {
      const [a, q] = [i * 2.4, 0.35 + (i % 3) * 0.42];
      const at: XYZ = [bx + cos(a) * q, y + 5.6 + i * 0.32 + r() * 0.3, bz + sin(a) * q];
      k.rod(0.015, [bx, y + 3.2, bz], [at[0], at[1] - 0.5, at[2]], '#efeaf6', 0.3, 3).ball([0.46, 0.58, 0.46], at, ['#ff4f8a', '#ffd23c', '#38c8ee', '#8be36a', '#b57bff'][i % 5], 0.5, 1);
    }
  }
  // Strings lead from stall to stall over the straight, and from tent to tent over the lawns. None hangs where a camera may be.
  const string = (a: XYZ, b: XYZ, sag: number, key: number): void => {
    const long = hypot(a[0] - b[0], a[2] - b[2]);
    const n = Math.round(long / (phone ? 3.6 : 2.3));
    const line = swag(a, b, n, sag, key, { size: 1.05 });
    if (line.some((p, i) => i > 0 && i < n && p.y - ground(p.x, p.z) < (free(p.x, p.z) < 9 ? 8 : 4.5))) return;
    lights.push(...line);
    for (let i = 0; i < 6; i++) {
      const at = (t: number): XYZ => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t) + 0.12, a[2] + (b[2] - a[2]) * t];
      k.rod(0.035, at(i / 6), at((i + 1) / 6), '#4a3f70', 0.2, 3);
    }
  };
  const done = new Set<string>();
  for (const [i, t] of list.entries()) {
    const near = list.map((o, j) => [hypot(o.x - t.x, o.z - t.z), j] as const).filter(([d, j]) => j !== i && d < 66).sort((a, b) => a[0] - b[0]).slice(0, t.kind === 'stall' ? 4 : 2);
    for (const [d, j] of near) {
      const key = `${min(i, j)}|${max(i, j)}`;
      if (done.has(key)) continue;
      done.add(key);
      string(top(t), top(list[j]), t.kind === 'stall' && list[j].kind === 'stall' ? 0.35 : d * 0.045, i * 7);
    }
  }

  // Dark trees stand on the hills and between the tents, where nobody can get to.
  const spots: { x: number; z: number; s: number; tall: boolean }[] = [];
  const { halfX, halfZ } = track.world;
  for (let i = 0; i < 6000 && spots.length < (phone ? 130 : 260); i++) {
    const [x, z] = [(r() * 2 - 1) * (halfX - 8), (r() * 2 - 1) * (halfZ - 8)];
    if (noise(x * 0.018 + 9, z * 0.018) < 0.44 || free(x, z) < 30 || hypot(x - HUB[0], z - HUB[1]) < 46 || hypot(x - POND.x, z - POND.z) < POND.r + 9) continue;
    const s = 0.9 + r() * 0.9;
    if (list.some((t) => hypot(t.x - x, t.z - z) < t.r + 3.5 * s) || spots.some((q) => hypot(q.x - x, q.z - z) < 4.6)) continue;
    spots.push({ x, z, s, tall: r() < 0.4 });
  }
  for (const tall of [false, true]) {
    const some = spots.filter((s) => s.tall === tall);
    if (some.length) add.push(copies(tree(tall, phone), mat, some.map((s, i) => ({ m: spun(s.x, ground(s.x, s.z), s.z, i * 1.7, [s.s, s.s * (0.9 + (i % 4) * 0.08), s.s]), one: ['#1f4a5c', '#284a72', '#2b5a58', '#3a4180'][i % 4] })), false));
  }
  // Every fifth tree has lamps in its crown.
  spots.forEach((s, i) => { if (i % 5 || s.tall) return; for (let n = 0; n < (phone ? 7 : 14); n++) { const [a, h] = [n * 2.4, n / 14]; lights.push({ x: s.x + cos(a) * 2.9 * s.s * sqrt(1 - (h * 2 - 1) ** 2 * 0.7), y: ground(s.x, s.z) + (2.8 + h * 4.4) * s.s, z: s.z + sin(a) * 2.9 * s.s * sqrt(1 - (h * 2 - 1) ** 2 * 0.7), k: n, size: 1, colour: i % 3 }); } });

  // Hot air balloons stand over the hills, each with a flame inside.
  const flown: [number, number, number, number, string, string][] = [[-120, 92, -395, 20, '#ff4f8a', '#fff1d2'], [265, 78, -330, 15, '#38b8ee', '#ffd23c'], [470, 104, 60, 21, '#ffb52e', '#d8283f'], [110, 86, 345, 17, '#9a5bff', '#8ff0ff'], [-430, 88, 300, 18, '#ff6a2a', '#fff1d2'], [-500, 70, -90, 14, '#2fc98a', '#fff1d2']];
  const far = fairMaterial(true);
  // The haze would hide them.
  far.fog = false;
  add.push(copies(air(phone), far, flown.map(([x, y, z, s, a, b]) => ({ m: spun(x, y, z, x, s), one: a, two: b })), false));
  flown.forEach(([x, y, z, s, a]) => glows.push({ x, y: y + s * 1.4, z, size: s * 2.4, colour: a, much: 0.16 }));

  // Ducks swim in the pond. They get out of the way of whoever drives through it.
  const level = track.heightAt(POND.x, POND.z) + POND.deep - POND.full;
  add.push(pondWater(level));
  pools.push({ x: POND.x, z: POND.z, r: 46, colour: '#4fc8ff', much: 0.5 });
  for (let i = 0; i < 44; i++) { const a = (i / 44) * 2 * PI; const [x, z] = [POND.x + cos(a) * (POND.r + 2.5), POND.z + (sin(a) * (POND.r + 2.5)) / POND.flat]; lights.push({ x, y: ground(x, z) + 0.35, z, k: i, size: 1, colour: Math.floor(i / 3) % 2 ? 1 : 2 }); }
  const flock = Array.from({ length: phone ? 7 : 11 }, (_, i) => ({ a: i * 2.4, q: 0.32 + ((i * 0.37) % 0.5), size: i === 0 ? 3 : i % 4 === 0 ? 2.1 : 1.35 + (i % 3) * 0.2, x: 0, z: 0, yaw: 0 }));
  const ducks = copies(duck(phone), mat, flock.map(() => ({ m: new THREE.Matrix4() })));
  ducks.frustumCulled = false;
  add.push(ducks);
  const [m, q, e, at, size] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Euler(), new THREE.Vector3(), new THREE.Vector3()];
  let last = 0;
  return {
    add,
    timed: (time, race) => {
      const dt = clamp(time - last, 0, 0.1);
      last = time;
      flock.forEach((d, i) => {
        const a = d.a + time * (0.05 + (i % 3) * 0.012) * (i % 2 ? 1 : -1);
        const [hx, hz] = [cos(a) * POND.r * d.q, (sin(a) * POND.r * d.q) / POND.flat];
        let [px, pz] = [0, 0];
        for (const c of race?.racers ?? []) {
          const [x, z] = [POND.x + hx + d.x - c.vehicle.pos.x, POND.z + hz + d.z - c.vehicle.pos.z];
          const far = hypot(x, z);
          const room = 5.5 + d.size;
          if (far < room && far > 0.01) { px += (x / far) * (room - far); pz += (z / far) * (room - far); }
        }
        d.x += (px * 5 - d.x * 0.7) * dt;
        d.z += (pz * 5 - d.z * 0.7) * dt;
        const wild = min(1, hypot(px, pz));
        const [vx, vz] = [px * 5 - sin(a) * (i % 2 ? 1 : -1), pz * 5 + cos(a) * (i % 2 ? 1 : -1)];
        const turn = atan2(vx, vz) - d.yaw;
        d.yaw += atan2(sin(turn), cos(turn)) * min(1, dt * 2.5);
        const [x, z] = [POND.x + hx + d.x, POND.z + hz + d.z];
        // They walk up the bank if they have to.
        const y = max(level, track.heightAt(x, z)) - 0.05 * d.size + sin(time * 1.7 + d.a) * 0.06 * d.size;
        e.set(sin(time * 1.4 + d.a) * 0.05 + wild * -0.2, d.yaw, sin(time * 1.9 + d.a * 2) * 0.07);
        ducks.setMatrixAt(i, m.compose(at.set(x, y, z), q.setFromEuler(e), size.setScalar(d.size)));
      });
      ducks.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Bulbs along both edges of every road on the ground. The bright ones run the way that people drive. */
export function kerbs(track: Track, { lights }: Gather, phone: boolean): void {
  const every = phone ? 8 : 5;
  const at = track.routes.map((r) => r.samples.filter((p) => p.solid && !p.deck).map((p) => [p.x, p.z, p.half] as const));
  track.routes.forEach((r, n) => {
    const others = at.flatMap((l, i) => (i === n ? [] : l));
    const near = nearestOf(others, others.map((p) => p[2]));
    let next = every / 2;
    let k = 0;
    for (const p of r.samples) {
      if (p.d < next) continue;
      next += every;
      k++;
      if (!p.solid || p.deck) continue;
      for (const s of [-1, 1]) {
        const [x, z] = [p.x - p.tz * s * (p.half + 0.75), p.z + p.tx * s * (p.half + 0.75)];
        const o = others[near(x, z)];
        // None lies in a road that joins this one.
        if (hypot(o[0] - x, o[1] - z) < o[2] + 0.4) continue;
        lights.push({ x, y: track.heightAt(x, z) + 0.32, z, k: k + (s > 0 ? 0 : 1), size: 0.95, colour: Math.floor(k / 3 + n) % 3 });
      }
    }
  });
}
