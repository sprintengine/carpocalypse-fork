import * as THREE from 'three';
import { BOX, chasmAt, cliffAt, LAND, stonesOf, toWorld, type Chasm } from '../sim/chasm';
import type { MapId } from '../sim/maps';
import { lerp, smoothstep } from '../sim/noise';
import { ROCK_VARIANTS } from '../sim/props';
import type { Track } from '../sim/track';
import { boulderGeometry, rockMaterial, type Stone, withLight } from './rock';

/** Every map that goes one way has the cliff out of its own stone. With it goes the colour of the dust, and how high the land is around the map, where that is not as high as the cliff. On a dark map the stone is lighter, or nobody would see the cars in front of it. */
const LOOKS: Partial<Record<MapId, [stone: Stone, dust: string, floor?: number, light?: number]>> = {
  snowpark: ['snow', '#e8eef2'],
  stormcoast: ['wet', '#8d8a84', -5, 1.9],
  turini: ['snow', '#a9abae'], vargasen: ['snow', '#f4f8fc'], dunesea: ['sand', '#ecca94'],
};
const USUAL: [Stone, string] = ['sand', '#dcae7c'];
export const dustOf = (id: MapId): string => (LOOKS[id] ?? USUAL)[1];

const f2 = (n: number): string => n.toFixed(4);
/** True in a shader where the sea or a plain would lie over the cliff. */
export const holeGlsl = (c: Chasm | null): string => (c && !c.hole ? `bool gone(vec2 p){ vec2 d = p - vec2(${f2(c.at.x)}, ${f2(c.at.z)}), q = vec2(d.x * ${f2(c.cos)} - d.y * ${f2(c.sin)}, d.x * ${f2(c.sin)} + d.y * ${f2(c.cos)}); return q.y > 1.0 && q.y < ${BOX.long.toFixed(1)} && abs(q.x) < ${BOX.half.toFixed(1)}; }` : 'bool gone(vec2 p){ return false; }');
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

/** The cliff at the end of the road, and the land around it that lies outside of the map. Nothing of it moves. */
export function buildGorge(id: MapId, track: Track, c: Chasm, phone: boolean): THREE.Group {
  const group = new THREE.Group();
  if (c.hole) return group;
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
    const list = stonesOf(track).filter((s) => s.variant === v);
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(withLight(boulderGeometry(v, phone), list.flatMap(() => [light, light * 0.9])), rockMaterial(1, false, stone), list.length);
    list.forEach((s, i) => mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion(s.turn.x, s.turn.y, s.turn.z, s.turn.w), new THREE.Vector3(s.size, s.size, s.size))));
    mesh.castShadow = !phone;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  group.traverse((o) => {
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });
  return group;
}
