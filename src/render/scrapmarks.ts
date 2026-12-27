import * as THREE from 'three';
import { EXIT, FOOT, guardOf, PRESS, TANK, WASHER } from '../sim/maps/scraps';
import type { Prop } from '../sim/props';
import { mat, type XYZ } from './kit';
import { bar, car, made } from './scrap';
import { join } from './weld';

const { PI, sin } = Math;

/** How high above the road the arms of the cranes are, how long they are, and how high their loads hang. */
const CRANE = { up: 31, arm: 47, load: 13.5 };
/** The mast of a crane, which stands below its arm. It goes down into the heap that it stands on. */
function mast(phone: boolean): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  const w = 1.15;
  const colour = '#d08a1e';
  for (const x of [-w, w]) for (const z of [-w, w]) out.push(bar([x, 0, z], [x, CRANE.up, z], 0.34, colour));
  const step = phone ? 5.2 : 2.6;
  for (let y = 0, i = 0; y < CRANE.up - 1; y += step, i++) {
    const [a, b] = i % 2 ? [-w, w] : [w, -w];
    for (const s of [-w, w]) out.push(bar([a, y, s], [b, y + step, s], 0.17, colour), bar([s, y, a], [s, y + step, b], 0.17, colour));
  }
  return join(out);
}
/** The arm of a crane along Z, with its cabin, its counterweight, and a car that hangs below its magnet. */
function arm(phone: boolean): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  const { up, arm: long, load } = CRANE;
  const colour = '#d99422';
  for (const x of [-0.8, 0.8]) out.push(bar([x, up, -13], [x, up, long], 0.3, colour));
  out.push(bar([0, up + 1.9, 0], [0, up + 1.5, long], 0.28, colour));
  const step = phone ? 5.2 : 2.6;
  for (let z = 1, i = 0; z < long - 1; z += step, i++) for (const x of [-0.8, 0.8]) out.push(bar([x, up, z], [0, up + 1.8, z + step / 2], 0.13, colour), bar([0, up + 1.8, z + step / 2], [x, up, z + step], 0.13, colour));
  // The top of the mast, with the ropes that hold both ends of the arm.
  out.push(bar([0, up, 0], [0, up + 7, 0], 0.5, colour), bar([0, up + 7, 0], [0, up + 1.6, long * 0.72], 0.12, '#1c1a1a'), bar([0, up + 7, 0], [0, up + 0.4, -12], 0.12, '#1c1a1a'));
  out.push(made(new THREE.BoxGeometry(2.6, 2.9, 3.4).translate(0, up - 1.2, -11.5), 'bare', '#4a4440'), made(new THREE.BoxGeometry(2.2, 2.3, 2.6).translate(1.9, up - 0.9, 1.4), 'stripes'));
  const z = long - 2.5;
  out.push(bar([0, load + 2, z], [0, up, z], 0.14, '#1c1a1a'));
  out.push(made(new THREE.CylinderGeometry(0.5, 1.7, 0.9, phone ? 10 : 18).translate(0, load + 1.6, z), 'bare', '#33302f'), made(new THREE.CylinderGeometry(1.75, 1.75, 0.35, phone ? 10 : 18).translate(0, load + 1.05, z), 'stripes'));
  out.push(car(phone).applyMatrix4(mat([0.1, load + 0.35, z], [0.10, 0.5, 0.14])));
  return join(out);
}

/** The slanted guards on both sides of the road. */
function guards(on: typeof PRESS | typeof WASHER): THREE.BufferGeometry[] {
  return [-1, 1].map((side) => {
    const [a, b, c] = guardOf(on, side);
    const low = ([x, , z]: XYZ): XYZ => [x, -FOOT, z];
    const pos: number[] = [];
    // Two upright sides, of which one looks at the road, and a lid. The third side is against the leg.
    for (const [p, q] of side > 0 ? [[c, a], [b, c]] : [[a, c], [c, b]]) pos.push(...low(p), ...low(q), ...q, ...low(p), ...q, ...p);
    for (const p of side > 0 ? [a, b, c] : [a, c, b]) pos.push(...p);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return made(g, 'stripes');
  });
}
/** The giant washer: worn steel, with a sharp edge that the sun catches. */
function washer(phone: boolean): THREE.BufferGeometry {
  const { hole, edge, up, half } = WASHER;
  const shape = [[hole, -half], [edge - 0.35, -half], [edge, -half + 0.35], [edge, half - 0.35], [edge - 0.35, half], [hole, half], [hole, -half]];
  const steel = made(new THREE.LatheGeometry(shape.map(([x, y]) => new THREE.Vector2(x, y)), phone ? 36 : 64).toNonIndexed().rotateX(PI / 2).translate(0, up, 0), 'bare', '#b4aea6');
  return join([steel, ...guards(WASHER)]);
}
/** A frame of the Crusher, with the pipes that push its plate down. The plate itself moves. */
function press(on: typeof PRESS): THREE.BufferGeometry {
  const { from, to, half, top } = on;
  const out = [made(new THREE.BoxGeometry(to * 2 + 1.6, 3.2, half * 2 + 1).translate(0, top - 0.4, 0), 'paint', '#b0541f')];
  const mid = (from + to) / 2;
  for (const side of [-1, 1]) {
    out.push(made(new THREE.BoxGeometry(to - from, top + FOOT, half * 2).translate(side * mid, (top - FOOT) / 2, 0), 'paint', '#8a3d1c'));
    // The stripes say from far away how wide the way through is.
    for (const z of [-1, 1]) out.push(made(new THREE.BoxGeometry(to - from + 0.12, 7.5, 0.3).translate(side * mid, 4.3, z * half), 'stripes'));
  }
  return join([...out, ...guards(on)]);
}
function plate(): THREE.BufferGeometry {
  const { from, half } = PRESS;
  const out = [made(new THREE.BoxGeometry(from * 2 - 0.4, 1.5, half * 2 - 0.6).translate(0, 0.95, 0), 'paint', '#6f6a66'), made(new THREE.BoxGeometry(from * 2 - 0.2, 0.9, half * 2 - 0.4).translate(0, 0.45, 0), 'stripes')];
  for (const x of [-3.4, 3.4]) out.push(made(new THREE.CylinderGeometry(0.75, 0.75, 7, 12).translate(x, 5, 0), 'bare', '#b9b4ac'));
  return join(out);
}
/** The water tower, whose paint is nearly gone. */
function tank(phone: boolean): THREE.BufferGeometry {
  const { legs, up, r, high } = TANK;
  const out: THREE.BufferGeometry[] = [];
  const n = phone ? 14 : 24;
  const corners: [number, number][] = [[-legs, -legs], [legs, -legs], [legs, legs], [-legs, legs]];
  corners.forEach(([x, z], i) => {
    const [a, b] = corners[(i + 1) % 4];
    out.push(bar([x, -FOOT, z], [x * 0.9, up, z * 0.9], 0.5, '#7a3a1c'));
    for (const y of [0.5, up / 2]) out.push(bar([x, y, z], [a, y + up / 2 - 0.5, b], 0.18, '#5e3018'), bar([a, y, b], [x, y + up / 2 - 0.5, z], 0.18, '#5e3018'));
  });
  out.push(made(new THREE.CylinderGeometry(r + 0.7, r + 0.7, 0.3, n).translate(0, up, 0), 'bare', '#4a2c1c'));
  out.push(made(new THREE.CylinderGeometry(r, r, high, n).translate(0, up + high / 2 + 0.15, 0), 'paint', '#3f8f8a'));
  out.push(made(new THREE.CylinderGeometry(r + 0.05, r + 0.05, 1.3, n, 1, true).translate(0, up + high * 0.55, 0), 'paint', '#e2c98e'));
  out.push(made(new THREE.ConeGeometry(r + 0.5, 2.6, n).translate(0, up + high + 1.4, 0), 'paint', '#a04a20'));
  return join(out);
}

/** What stands only once or a few times, and moves: the arms of the cranes and the plates of the Crusher. */
export function buildLandmarks(props: Prop[], floor: number, material: THREE.Material, phone: boolean): { add: THREE.Object3D[]; tick: (t: number) => void } {
  const of = (kind: string): Prop[] => props.filter((p) => p.kind === kind);
  const add: THREE.Object3D[] = [];
  const single = (shape: THREE.BufferGeometry, p: Prop): THREE.Mesh => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(p.x, p.y, p.z);
    mesh.rotation.y = p.yaw;
    mesh.castShadow = mesh.receiveShadow = true;
    add.push(mesh);
    return mesh;
  };
  for (const p of of('washer')) single(washer(phone), p);
  const tower = tank(phone);
  for (const p of of('tank')) single(tower, p);
  const plates = [...of('press'), ...of('exit')].map((p) => {
    single(press(p.kind === 'exit' ? EXIT : PRESS), p);
    return single(plate(), p);
  });
  const [up, arms] = [mast(phone), arm(phone)];
  const cranes = of('crane').map((p, i) => {
    // All arms are equally high above the road, however high the heaps are.
    for (const shape of [up, arms]) single(shape, { ...p, y: floor });
    return { mesh: add[add.length - 1], yaw: p.yaw, i };
  });
  // Only these move. Nobody has to work out again and again where the rest is.
  const moving = new Set<THREE.Object3D>([...plates, ...cranes.map((c) => c.mesh)]);
  for (const mesh of add) if (!moving.has(mesh)) {
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
  }
  return {
    add,
    tick: (t) => {
      for (const { mesh, yaw, i } of cranes) mesh.rotation.y = yaw + sin(t * 0.22 + i * 2.1) * 0.34 + sin(t * 0.09 + i) * 0.1;
      // It drops fast, stays for a moment, and rises slowly. It never comes lower than the way through is high.
      // The two plates take turns.
      plates.forEach((m, i) => {
        const round = (t * 0.22 + i / 2) % 1;
        const down = round < 0.08 ? (round / 0.08) ** 2 : round < 0.25 ? 1 : 1 - (round - 0.25) / 0.75;
        m.position.y = floor + PRESS.clear + (1 - down) * 3;
      });
    },
  };
}
