import * as THREE from 'three';
import { BOX, chasmAt, cliffAt, LAND, ROAD, toWorld, type Chasm } from '../sim/chasm';
import type { MapId } from '../sim/maps';
import { lerp, smoothstep } from '../sim/noise';
import { STONES } from '../sim/plunge';
import { ROCK_VARIANTS } from '../sim/props';
import type { Track } from '../sim/track';
import { Kit } from './kit';
import { boulderGeometry, rockMaterial, type Stone, withLight } from './rock';

/** Every map has the cliff out of its own stone. With it goes the colour of the dust, and how high the land is around the map, where that is not as high as the cliff. On a dark map the stone is lighter, or nobody would see the cars in front of it. */
const LOOKS: Partial<Record<MapId, [stone: Stone, dust: string, floor?: number, light?: number]>> = {
  canyon: ['sand', '#dcae7c', -13], snowpark: ['snow', '#e8eef2'], cauldron: ['basalt', '#6b625c', undefined, 2.4], jungle: ['damp', '#a08a66'],
  stormcoast: ['wet', '#8d8a84', -5, 1.9], carnival: ['wet', '#8d8794', undefined, 2.2], runaway: ['mesa', '#d99a68'],
  turini: ['wet', '#a9abae', undefined, 1.4], vargasen: ['snow', '#f4f8fc'], dunesea: ['sand', '#ecca94'],
};
const USUAL: [Stone, string] = ['sand', '#dcae7c'];
export const dustOf = (id: MapId): string => (LOOKS[id] ?? USUAL)[1];

const f2 = (n: number): string => n.toFixed(4);
/** True in a shader where the sea or a plain would lie over the cliff. */
export const holeGlsl = (c: Chasm | null): string => (c ? `bool gone(vec2 p){ vec2 d = p - vec2(${f2(c.at.x)}, ${f2(c.at.z)}), q = vec2(d.x * ${f2(c.cos)} - d.y * ${f2(c.sin)}, d.x * ${f2(c.sin)} + d.y * ${f2(c.cos)}); return q.y > 1.0 && q.y < ${BOX.long.toFixed(1)} && abs(q.x) < ${BOX.half.toFixed(1)}; }` : 'bool gone(vec2 p){ return false; }');
/** Cuts the cliff out of a plain that reaches under the map. */
export function holed(mat: THREE.Material, c: Chasm): void {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.0)).xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vAt;\n${holeGlsl(c)}`).replace('#include <color_fragment>', '#include <color_fragment>\nif (gone(vAt)) discard;');
  };
}

/** How light a place is: deep in a fold of the rock there is less sky. */
const lightAt = (y: number, x: number, z: number): number => {
  const d = 3;
  const around = (cliffAt(x + d, z) + cliffAt(x - d, z) + cliffAt(x, z + d) + cliffAt(x, z - d)) / 4;
  return Math.min(1.06, Math.max(0.5, 0.98 + (y - around) * 0.11));
};

/** A sheet over a part of the land, in the coordinates of the cliff. `at` says how high it is, and `on` which squares there are. */
function sheet(light: number, from: [number, number], to: [number, number], cell: number, at: (a: number, b: number) => number, on: (a: number, b: number) => boolean): THREE.BufferGeometry {
  const [nx, nz] = [Math.round((to[0] - from[0]) / cell), Math.round((to[1] - from[1]) / cell)];
  const points = new Float32Array((nx + 1) * (nz + 1) * 3);
  const colours = new Float32Array(points.length);
  const corners: number[] = [];
  let p = 0;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const [a, b] = [from[0] + i * cell, from[1] + j * cell];
    const y = at(a, b);
    points.set([a, y, b], p);
    colours.fill(b > 0 && y < cliffAt(a, b) + 0.5 ? lightAt(y, a, b) * light : 0.95, p, p + 3);
    p += 3;
    if (i === nx || j === nz || !on(a + cell / 2, b + cell / 2)) continue;
    const k = j * (nx + 1) + i;
    corners.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(points, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.setIndex(corners);
  g.computeVertexNormals();
  return g;
}

/** The cliff behind the finish line, and the land around it that lies outside of the map. Nothing of it moves. */
export function buildGorge(id: MapId, track: Track, c: Chasm, phone: boolean): THREE.Group {
  const group = new THREE.Group();
  group.position.copy(c.at as THREE.Vector3);
  group.rotation.y = c.yaw;
  const [stone, , floor, light = 1] = LOOKS[id] ?? USUAL;
  const { halfX, halfZ } = track.world;
  /** How far outside of the map a place is. */
  const out = (x: number, z: number): number => Math.max(Math.abs(x) - halfX, Math.abs(z) - halfZ);
  /** How high the land is there, seen from the edge of the cliff. Outside, the map goes on as it is at its border and then levels off. */
  const high = (a: number, b: number): number => {
    const [x, z] = toWorld(c, a, b);
    const border = track.heightAt(Math.max(-halfX, Math.min(halfX, x)), Math.max(-halfZ, Math.min(halfZ, z)));
    const land = out(x, z) <= 0 ? border : lerp(border, floor ?? c.at.y - 4, smoothstep(0, 110, Math.hypot(Math.max(0, Math.abs(x) - halfX), Math.max(0, Math.abs(z) - halfZ))));
    return chasmAt(c, x, z, land) - c.at.y;
  };
  const inside = (a: number, b: number, by: number): boolean => out(...toWorld(c, a, b)) < -by;
  const wide = BOX.half - 4;
  const [fine, coarse] = [LAND.cell, phone ? 16 : 9.6];
  const near = (a: number, b: number, by = 0): boolean => Math.abs(a) < wide - by && b > by && b < LAND.to - by;
  const mat = rockMaterial(1, false, stone);
  // The rock begins exactly where the land and the road to the edge end.
  const rim = Array.from({ length: Math.round((wide * 2) / fine) + 1 }, (_, i) => {
    const [x, z] = toWorld(c, i * fine - wide, 0);
    return out(x, z) <= 0 ? track.heightAt(x, z) - c.at.y : null;
  });
  const geos = track.before(() => [
    // Inside of the map only the cliff itself, because the ground beside it is there already.
    sheet(light, [-wide, 0], [wide, LAND.to], fine, (a, b) => (b <= 0 ? rim[Math.round((a + wide) / fine)] : null) ?? high(a, b), (a, b) => !inside(a, b, 2) || cliffAt(a, b) < high(a, b) + 0.4),
    sheet(light, [-480, -240], [480, 768], coarse, (a, b) => high(a, b) - (near(a, b) ? 6 : inside(a, b, 0) ? 1.5 : 0), (a, b) => (!inside(a, b, coarse) || (b > 0 && cliffAt(a, b) < high(a, b) + 2)) && !near(a, b, coarse) && !(inside(a, b, 0) && Math.abs(a) < wide - coarse && b < coarse * 2)),
  ]);
  for (const g of geos) {
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = !phone;
    group.add(mesh);
  }
  for (let v = 0; v < ROCK_VARIANTS; v++) {
    const list = STONES.filter((s) => s.variant === v);
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(withLight(boulderGeometry(v, phone), list.flatMap(() => [light, light * 0.9])), rockMaterial(1, false, stone), list.length);
    list.forEach((s, i) => mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion(s.turn.x, s.turn.y, s.turn.z, s.turn.w), new THREE.Vector3(s.size, s.size, s.size))));
    mesh.castShadow = !phone;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  // Posts on both sides of the road to the edge, where no other road is, and what is left of a fence at its end.
  const k = new Kit();
  let last = -9;
  c.way.forEach((s) => {
    if (s.d - last < 9 || s.d > c.long - 2) return;
    const [dx, dz] = [Math.cos(s.yaw), -Math.sin(s.yaw)];
    for (const side of [-1, 1]) {
      const [a, b] = [s.x + dx * side * (ROAD + 0.8), s.z + dz * side * (ROAD + 0.8)];
      const [x, z] = toWorld(c, a, b);
      if (out(x, z) < 0 && !clearAt(track, x, z)) continue;
      const y = out(x, z) < 0 ? track.heightAt(x, z) - c.at.y : s.y;
      k.box([0.24, 1.3, 0.24], [a, y + 0.5, b], Math.round(s.d / 9) % 2 ? '#e8352c' : '#fbf6ec', 'matte', [0, s.yaw, side * 0.04], 0.03);
    }
    last = s.d;
  });
  for (const side of [-1, 1]) k.box([2.6, 0.24, 0.16], [side * ROAD * 0.92, 0.95, -0.7], '#e8352c', 'matte', [0, side * 0.4, side * 0.4], 0.03);
  group.add(k.build());
  group.traverse((o) => {
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });
  return group;
}

/** Whether a place is clear of every road that people race on. */
export const clearAt = (track: Track, x: number, z: number, by = 1): boolean => track.routes.every((r) => r.samples.every((p) => !p.solid || Math.hypot(p.x - x, p.z - z) > p.half + by));

/** A bar across the road to the edge. It is down until somebody is on their last lap, so that nobody takes the wrong road before. */
export function buildBar(track: Track, c: Chasm): THREE.Group | null {
  const at = c.way.find((s) => [-1, 0, 1].every((i) => {
    const [x, z] = toWorld(c, s.x + Math.cos(s.yaw) * i * ROAD, s.z - Math.sin(s.yaw) * i * ROAD);
    return clearAt(track, x, z, 2);
  }));
  if (!at || !track.round) return null;
  const k = new Kit();
  const n = 9;
  for (let i = 0; i < n; i++) k.box([(ROAD * 2 + 2) / n, 0.5, 0.16], [((i + 0.5) / n * 2 - 1) * (ROAD + 1), 1.15, 0], i % 2 ? '#fbf6ec' : '#e8352c', 'matte', [0, 0, 0], 0.02);
  for (const x of [-ROAD - 1, 0, ROAD + 1]) k.box([0.3, 1.7, 0.3], [x, 0.7, 0.2], '#3a3a3c', 'matte', [0, 0, 0], 0.03);
  const bar = k.build();
  const [x, z] = toWorld(c, at.x, at.z);
  bar.position.set(x, track.heightAt(x, z), z);
  bar.rotation.y = c.yaw + at.yaw;
  return bar;
}

export const posed = (c: Chasm): { place: (p: THREE.Vector3) => THREE.Vector3; turn: THREE.Quaternion } => {
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.yaw);
  return { turn, place: (p) => p.applyQuaternion(turn).add(c.at as THREE.Vector3) };
};
