import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MapId } from '../sim/maps';
import { cliffAt, LAND, landOf, ROAD, RUNWAY, STONES } from '../sim/plunge';
import { ROCK_VARIANTS } from '../sim/props';
import { Kit } from './kit';
import { boulderGeometry, mesaGeometry, rockMaterial, type Stone, withLight } from './rock';

/** So many metres above the middle of the map the edge of the cliff is. The map itself is out of sight meanwhile. */
export const UP = 320;
/** The valley at the foot of the cliff. */
export const VALLEY = UP - 207;

/** Every map has the cliff out of its own stone, with its own road on top: the stone, the road and the dust. */
const LOOKS: Partial<Record<MapId, [stone: Stone, road: string, dust: string]>> = {
  snowpark: ['snow', '#d5dfe8', '#e8eef2'], cauldron: ['basalt', '#3a3432', '#6b625c'], jungle: ['damp', '#6a5138', '#a08a66'],
  stormcoast: ['wet', '#4a4a4c', '#8d8a84'], carnival: ['wet', '#4b4650', '#8d8794'], runaway: ['mesa', '#a85f38', '#d99a68'],
};
const USUAL: [Stone, string, string] = ['sand', '#b9764a', '#dcae7c'];
export const dustOf = (id: MapId): string => (LOOKS[id] ?? USUAL)[2];

/** How light a place is: deep in a fold of the rock there is less sky. */
const lightAt = (x: number, y: number, z: number): number => {
  const d = 3;
  const around = (cliffAt(x + d, z) + cliffAt(x - d, z) + cliffAt(x, z + d) + cliffAt(x, z - d)) / 4;
  return Math.min(1.06, Math.max(0.5, 0.98 + (y - around) * 0.11));
};

function sheet(points: Float32Array | number[], corners: Uint32Array | number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const colours = new Float32Array(points.length);
  for (let i = 0; i < points.length; i += 3) colours.fill(lightAt(points[i], points[i + 1], points[i + 2]), i, i + 3);
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(points), 3));
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(corners), 1));
  g.computeVertexNormals();
  return g;
}

/** The land around the part that cars can hit. It is coarser, and dips below that part where the two meet, so that no gap shows. */
function beyond(phone: boolean): THREE.BufferGeometry {
  const cell = phone ? 14.4 : 9.6;
  const [wide, from, to] = [Math.ceil(430 / cell) * cell, -Math.ceil(170 / cell) * cell, Math.ceil(1000 / cell) * cell];
  const points: number[] = [];
  const corners: number[] = [];
  const nx = Math.round((2 * wide) / cell);
  const nz = Math.round((to - from) / cell);
  const inside = (x: number, z: number, by: number): boolean => Math.abs(x) < LAND.half - by && z > LAND.from + by && z < LAND.to - by;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const [x, z] = [i * cell - wide, from + j * cell];
    points.push(x, cliffAt(x, z) - (inside(x, z, 0) ? 5 : 0), z);
    if (i === nx || j === nz || inside(x + cell / 2, z + cell / 2, cell * 1.5)) continue;
    const a = j * (nx + 1) + i;
    corners.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
  }
  return sheet(points, corners);
}

/** The cliff behind the finish line, with the line itself. Nothing on it moves. */
export function buildGorge(id: MapId, phone: boolean): THREE.Group {
  const group = new THREE.Group();
  group.position.y = UP;
  const [stone, road] = LOOKS[id] ?? USUAL;
  const material = rockMaterial(1, false, stone);
  const { points, corners } = landOf();
  const far = [[-330, 620, 150, 210], [210, 760, 190, 260], [-60, 980, 230, 190], [480, 520, 140, 230], [-560, 860, 220, 280]].map(([x, z, wide, high], i) =>
    mesaGeometry(i + 3, phone ? 24 : 56).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, VALLEY - UP - 6, z), new THREE.Quaternion(), new THREE.Vector3(wide, high, wide))));
  for (const g of [sheet(points, corners), beyond(phone), mergeGeometries(far)]) {
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.castShadow = !phone;
    group.add(mesh);
  }
  for (let v = 0; v < ROCK_VARIANTS; v++) {
    const list = STONES.filter((s) => s.variant === v);
    const mesh = new THREE.InstancedMesh(withLight(boulderGeometry(v, phone), list.flatMap(() => [1, 0.9])), rockMaterial(1, false, stone), list.length);
    list.forEach((s, i) => mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion(s.turn.x, s.turn.y, s.turn.z, s.turn.w), new THREE.Vector3(s.size, s.size, s.size))));
    mesh.castShadow = !phone;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  // The road, the arch over the finish line, and the last that is left of a fence.
  const k = new Kit();
  const long = 170;
  const way = new THREE.BoxGeometry(ROAD * 2, 0.5, long).translate(0, -0.2, -long / 2 - 0.1);
  const tone = new THREE.Color(road);
  way.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: way.attributes.position.count * 3 }, (_, i) => tone.toArray()[i % 3] * 1.5), 3));
  const ground = new THREE.Mesh(way, material);
  ground.receiveShadow = true;
  group.add(ground);
  for (const x of [-ROAD, ROAD]) {
    k.box([0.9, 7.2, 0.9], [x, 3.2, -RUNWAY], '#8a5630', 'matte', [0, 0, 0], 0.1);
    k.box([1.3, 0.7, 1.3], [x, 0.2, -RUNWAY], '#6d4124');
    for (let z = -5; z > -RUNWAY; z -= 9) k.box([0.22, 1.2, 0.22], [x, 0.5, z], z % 2 ? '#e8352c' : '#fbf6ec', 'matte', [0, 0, x * 0.03], 0.03);
    k.box([2.6, 0.24, 0.16], [x * 0.92, 0.95, -0.7], '#e8352c', 'matte', [0, x * 0.05, x * 0.05], 0.03);
  }
  const n = 24;
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
    const t = (i + 0.5) / n;
    k.box([(ROAD * 2) / n + 0.02, 0.74, 0.5], [(t * 2 - 1) * ROAD, 6.4 + Math.sin(t * Math.PI) * 1.7 + j * 0.72, -RUNWAY], (i + j) % 2 ? '#2b2a2b' : '#fbf6ec', 'paint', [0, 0, 0], 0.02);
  }
  for (let i = 0; i < ROAD * 2 - 1; i++) for (let j = 0; j < 2; j++) k.box([1, 0.04, 1], [i - ROAD + 1, 0.06, j - 0.5 - RUNWAY], (i + j) % 2 ? '#2b2a2b' : '#fbf6ec', 'matte', [0, 0, 0], 0.01);
  group.add(k.build());
  group.traverse((o) => {
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });
  return group;
}
