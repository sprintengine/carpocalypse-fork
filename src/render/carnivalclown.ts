import * as THREE from 'three';
import { biteAt, type Fair } from '../sim/fair';
import { clamp, lerp } from '../sim/noise';
import type { Track } from '../sim/track';
import { biting, type Bulb, bulbs, Cloth, fairMaterial, shines } from './carnivalkit';
import { sheet, still } from './coastkit';
import type { XYZ } from './kit';

const { abs, sin, cos, hypot, PI, sqrt } = Math;
type Line = readonly (readonly [x: number, y: number])[];

/** The outline of the mouth, from the middle at the top down to the ground. The head is as wide at its foot as the solid cheeks are: thin on the side of the main road, which is at minus X. */
const MOUTH: Line = [[0, 9.3], [2.6, 9.0], [4.7, 7.9], [6.1, 5.9], [6.6, 3.4], [6.5, -1.2]];
const HEAD = {
  left: [[0, 29], [5.2, 28.2], [9.6, 25.6], [12.6, 21], [13.6, 15.5], [13.4, 10], [12.9, 5], [12.6, -1.2]] as Line,
  right: [[0, 29], [5.2, 28.2], [9.6, 25.6], [12.4, 21], [12.9, 15.5], [11.3, 10.2], [9.5, 6], [9.3, -1.2]] as Line,
};
/** Where his lips are along the road, seen from his teeth, and the widest place of his head and its back. */
const [LIPS, WIDE, BACK] = [-4.4, 9.5, 26];
const TEETH = { wide: 1.82, long: 4.9, up: 8.2 };

/** `n + 1` points along an outline, all equally far apart. */
function even(line: Line, n: number): [number, number][] {
  const far = [0];
  for (let i = 1; i < line.length; i++) far.push(far[i - 1] + hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  return Array.from({ length: n + 1 }, (_, k) => {
    const d = (far[far.length - 1] * k) / n;
    const i = Math.max(1, far.findIndex((f) => f >= d - 1e-6));
    const t = (d - far[i - 1]) / (far[i] - far[i - 1]);
    return [lerp(line[i - 1][0], line[i][0], t), lerp(line[i - 1][1], line[i][1], t)];
  });
}
/** Both sides of an outline, from the ground on the right over the top to the ground on the left. */
const whole = (left: Line, right: Line, n: number): [number, number][] => [...even(right, n).map(([x, y]): [number, number] => [-x, y]).reverse(), ...even(left, n).slice(1)];

/** The huge head of a clown over a road. People drive in between his teeth and out at the back of his head. Along +Z the road goes in, and +X is its left. */
export function clown(track: Track, { mouth: m }: Fair, mat: THREE.Material, phone: boolean, lights: Bulb[]): { add: THREE.Object3D[]; small: THREE.Object3D[]; timed: (time: number, eye: THREE.Vector3) => void } {
  const ground = track.heightAt(m.x, m.z);
  const place = new THREE.Matrix4().makeRotationY(Math.atan2(m.tx, m.tz)).setPosition(m.x, ground, m.z);
  const n = phone ? 9 : 14;
  const rows = phone ? 7 : 11;
  const [inner, outer] = [whole(MOUTH, MOUTH, n), whole(HEAD.left, HEAD.right, n)];
  const face = (i: number, j: number): XYZ => {
    const v = i / rows;
    const [a, b] = [inner[j], outer[j]];
    // The face is flat round the mouth and rounds off towards its outline.
    const w = 1 - (1 - v) ** 1.35;
    return [lerp(a[0], b[0], w), lerp(a[1], b[1], w), LIPS + (WIDE - LIPS) * (1 - sqrt(1 - w * w * 0.999)) - sin(w * PI) * 1.4];
  };
  /** How far forward the face is at a place on it. */
  const front = (x: number, y: number): number => {
    let [best, z] = [Infinity, 0];
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= n * 2; j++) {
      const p = face(i, j);
      const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (d < best) [best, z] = [d, p[2]];
    }
    return z;
  };
  const k = new Cloth();
  /** Gives a sheet a colour for each corner, and a glow. */
  const skin = (g: THREE.BufferGeometry, glow: (x: number, y: number, z: number) => number): void => {
    k.add(g, '#ffffff', 0);
    const own = k.list[k.list.length - 1];
    const p = own.attributes.position;
    const s = own.attributes.aSkin.array as Float32Array;
    for (let i = 0; i < p.count; i++) s[i] = glow(p.getX(i), p.getY(i), p.getZ(i));
  };
  const tone = (hex: string) => { const c = new THREE.Color(hex); return (): XYZ => [c.r, c.g, c.b]; };
  // Footlights shine up at him from both sides of the road.
  skin(sheet(rows, n * 2, face, tone('#efdccb'), false), (_, y) => 0.02 + 0.16 * clamp(1 - y / 24, 0, 1));
  const rear = (i: number, j: number): XYZ => {
    const v = i / rows;
    const w = 1 - (1 - v) ** 1.35;
    const [a, b] = [inner[j], outer[j]];
    return [lerp(a[0], b[0], w), lerp(a[1], b[1], w), BACK - (BACK - WIDE) * (1 - sqrt(1 - w * w * 0.999))];
  };
  skin(sheet(rows, n * 2, rear, tone('#ff7a1f'), true), (_, y) => 0.10 + 0.2 * clamp(1 - y / 26, 0, 1));
  // His throat has ribs, and a red light far inside.
  const deep = phone ? 10 : 18;
  const [dark, red] = [new THREE.Color('#7d0f28'), new THREE.Color('#ff3a4a')];
  skin(sheet(deep, n * 2, (i, j) => {
    const [x, y] = inner[j];
    const out = 1 + (i % 2 ? 0.09 : 0) * (i > 0 && i < deep ? 1 : 0);
    return [x * out, y * (y > 1 ? out : 1), lerp(LIPS, BACK, i / deep)];
  }, (i) => { const c = dark.clone().lerp(red, i % 2 ? 0.75 : 0.15); return [c.r, c.g, c.b]; }, true), (_, y, z) => 0.22 + 0.25 * sin(clamp((z - LIPS) / (BACK - LIPS), 0, 1) * PI) + (y > 6 ? 0.1 : 0));

  // Thick lips, and a smile that goes on into the cheeks.
  const lip = (pts: XYZ[], r: number, colour: string, glow: number, seg = phone ? 22 : 40): void => {
    k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, phone ? 6 : 9), colour, glow);
  };
  lip(whole(MOUTH.map(([x, y]) => [x * 1.05, y + 0.45]), MOUTH.map(([x, y]) => [x * 1.05, y + 0.45]), 7).map(([x, y]) => [x, y, LIPS - 0.35]), 0.95, '#e8152f', 0.3);
  for (const side of [-1, 1]) {
    const pts = ([[6.2, 7.2], [8.0, 8.6], [9.6, 10.6], [10.2, 12.6]] as const).map(([x, y]): XYZ => { const q = side < 0 ? x * 0.95 : x; return [side * q, y, front(side * q, y) - 0.15]; });
    lip(pts, 0.5, '#f01f3c', 0.55, 12);
    k.ball(0.85, pts[3], '#f01f3c', 0.55, 1);
  }
  const fine = phone ? 2 : 3;
  // A nose like a lamp, rosy cheeks, and eyes in blue diamonds.
  k.ball(2.75, [0, 13.0, front(0, 13) - 1.5], '#ff1424', 0.6, fine).ball([0.75, 0.55, 0.3], [-0.95, 14.4, front(0, 13) - 3.75], '#ffd9d2', 1.4, 1);
  for (const side of [-1, 1]) {
    const cheek = side * (side < 0 ? 9.0 : 9.5);
    k.ball([2.5, 2.3, 0.8], [cheek, 12.9 - 0.1, front(cheek, 12.9) + 0.2], '#ff7fa4', 0.12, 2);
    const [x, y] = [side * 5.1, 19.4];
    const z = front(x, y);
    k.add(new THREE.ConeGeometry(2.6, 4.6, 4, 1).scale(1, 1, 0.25).translate(x, y + 5.2, front(x, y + 4.4) + 0.5), '#1f86d8', 0.22);
    k.add(new THREE.ConeGeometry(2.0, 3.4, 4, 1).rotateX(PI).scale(1, 1, 0.25).translate(x, y - 5.0, front(x, y - 4) + 0.4), '#1f86d8', 0.22);
    k.ball([3.5, 4.3, 1.5], [x, y, z + 0.3], '#1f86d8', 0.22, fine).ball([2.75, 3.45, 1.5], [x, y, z - 0.35], '#f2f4ff', 0.3, fine);
    // Raised eyebrows.
    lip(([[-2.4, 4.6], [-0.6, 6.3], [1.6, 6.4], [3.0, 5.2]] as const).map(([a, b]): XYZ => { const q = x + side * a; return [q, y + b, front(q, Math.min(27, y + b)) - 0.7]; }), 0.42, '#38224a', 0.05, 10);
  }
  // A lot of orange hair, high enough for people to drive below it.
  const curls: [number, number, number, number][] = [[14, 13.5, 11, 4.6], [16.4, 18.6, 12, 4.9], [15.2, 24, 12.5, 4.5], [12.2, 27.6, 14, 3.9], [17.6, 14.8, 14.6, 3.6], [14.4, 20.5, 17.5, 4.8], [14.6, 14.6, 18.5, 4.1], [11, 25.4, 18.5, 4.4], [18.6, 21.6, 14.5, 3.5]];
  curls.forEach(([x, y, z, r], i) => { for (const side of [-1, 1]) k.ball(r * (side > 0 ? 1 : 0.93), [side * x * (side > 0 ? 1 : 0.95), y, z], ['#ff6a1f', '#ff8a2a', '#ff5a2a'][(i + (side > 0 ? 1 : 0)) % 3], 0.1, phone ? 1 : 2); });

  // A small purple hat with golden stars, a little askew.
  const tip = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.05, 0, -0.17)).setPosition(1.6, 27.4, 9.5);
  k.within(tip, (h) => {
    h.turned([[8.6, -0.5], [8.8, 0.1], [6.7, 0.6], [6.1, 1.2]], phone ? 16 : 24, '#ffd23c', '#ffd23c', 0.4);
    h.turned([[6.1, 1.1], [3.4, 7.6], [0.5, 14.6]], phone ? 12 : 16, '#7a3bff', '#6a2be0', [0.42, 0.34, 0.3], false, 2).ball(1.9, [0, 15.6, 0], '#ffd23c', 1.0, 2);
    for (let i = 0; i < 10; i++) {
      const [a, y] = [i * 2.4, 2.4 + i * 1.02];
      const r = lerp(6.1, 0.6, (y - 1.1) / 13.5);
      const s = new THREE.Shape(Array.from({ length: 10 }, (_, q) => { const l = (q % 2 ? 0.42 : 1) * (1.05 - i * 0.045); return new THREE.Vector2(sin((q / 5) * PI) * l, cos((q / 5) * PI) * l); }));
      h.add(new THREE.ShapeGeometry(s).rotateX(-0.38).translate(0, y, r + 0.16).rotateY(a), '#ffd23c', 1.1);
    }
  });
  const steady = still(k.build(fairMaterial(true)), place);
  steady.updateMatrixWorld(true);
  for (let i = 0; i < 24; i++) {
    const p = new THREE.Vector3(cos((i / 24) * 2 * PI) * 8.8, 0, sin((i / 24) * 2 * PI) * 8.8).applyMatrix4(tip).applyMatrix4(place);
    lights.push({ x: p.x, y: p.y, z: p.z, k: i, size: 1.4 });
  }

  // His pupils follow whoever looks at him.
  const look = new Cloth();
  for (const side of [-1, 1]) look.ball([1.55, 1.85, 0.7], [side * 5.1, 18.9, front(side * 5.1, 19.4) - 1.55], '#1460c8', 0.35, 2).ball([0.95, 1.2, 0.55], [side * 5.1, 18.9, front(side * 5.1, 19.4) - 2.0], '#0b0b1c', 0, 2).ball([0.4, 0.4, 0.25], [side * 5.1 - 0.5, 19.7, front(side * 5.1, 19.4) - 2.45], '#ffffff', 1.6, 1);
  const pupils = look.build(mat);
  pupils.castShadow = false;

  // Only his teeth ever stand in the road. While his mouth is open they hang behind his upper lip.
  const bite = new Cloth();
  for (let i = -3; i <= 3; i++) {
    const long = TEETH.long - abs(i) * 0.12;
    const s = new THREE.Shape();
    const w = TEETH.wide / 2 - 0.07;
    s.moveTo(-w, long + 0.6);
    s.lineTo(-w, 1.3);
    s.quadraticCurveTo(-w * 0.75, 0, 0, 0);
    s.quadraticCurveTo(w * 0.75, 0, w, 1.3);
    s.lineTo(w, long + 0.6);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.75, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.16, bevelSegments: 1, curveSegments: phone ? 3 : 6 });
    // One of them is made of gold.
    bite.add(g.translate(i * TEETH.wide, (TEETH.long - long) * 0.5, -0.38), i === 2 ? '#ffc52e' : '#f6ecd8', i === 2 ? 0.4 : 0.14);
  }
  bite.box([13.4, 5.2, 1.1], [0, TEETH.long + 2.7, 0], '#c81e44', 0.35);
  for (let i = -3; i <= 3; i++) bite.ball([0.98, 0.7, 0.75], [i * TEETH.wide, TEETH.long + 0.35, 0], '#c81e44', 0.35, 1);
  const teeth = bite.build(mat);
  const jaw = new THREE.Group();
  jaw.applyMatrix4(place);
  jaw.add(teeth, pupils);

  // A ring of bulbs round his mouth, which turns red when he is about to bite.
  const ring = whole(MOUTH.map(([x, y]) => [x * 1.2, y * 1.09 + 0.9]), MOUTH.map(([x, y]) => [x * 1.2, y * 1.09 + 0.9]), 14).map(([x, y], i): Bulb => {
    const p = new THREE.Vector3(x, y, front(x, y) - 0.9).applyMatrix4(place);
    return { x: p.x, y: p.y, z: p.z, k: i, size: 1.5 };
  });
  const glow = { value: 1 };
  const at = (x: number, y: number, z: number): { x: number; y: number; z: number } => { const p = new THREE.Vector3(x, y, z).applyMatrix4(place); return { x: p.x, y: p.y, z: p.z }; };
  const shine = shines([{ ...at(0, 13, -5), size: 9, colour: '#ff2a3a', much: 0.55 }, { ...at(0, 4, 6), size: 13, colour: '#ff3a4a', much: 0.35 }, { ...at(0, 16, 2), size: 34, colour: '#ff8a4a', much: 0.16 }], glow);
  const [spot, back] = [new THREE.Vector3(), new THREE.Matrix4().copy(place).invert()];
  return {
    add: [steady, jaw],
    small: [bulbs(ring, phone, biting), shine],
    timed: (time, eye) => {
      const { state, since } = biteAt(time);
      biting.value = state;
      glow.value = state === 1 ? 1.2 + 0.6 * sin(time * 24) : state === 2 ? 1.7 : 1;
      let y = TEETH.up;
      if (state === 2) {
        // They fall within a tenth of a second and jump once.
        y = since < 0.1 ? lerp(TEETH.up - 1, 0.12, (since / 0.1) ** 2) : 0.12 + abs(sin((since - 0.1) * 13)) * 0.7 * Math.exp(-(since - 0.1) * 7);
      } else if (state === 1) y -= 0.7 + abs(sin(since * 21)) * 0.9;
      else {
        const open = since + 6.6;
        if (open < 0.4) y = lerp(0.12, TEETH.up, (open / 0.4) ** 1.6);
      }
      teeth.position.set(state === 1 ? sin(since * 47) * 0.09 : 0, y, 0);
      spot.copy(eye).applyMatrix4(back);
      const far = Math.max(8, hypot(spot.x, spot.y - 19, spot.z));
      const angry = state === 1 ? sin(time * 40) * 0.12 : 0;
      pupils.position.set(clamp((spot.x / far) * 1.5, -0.95, 0.95) + angry, clamp(((spot.y - 19) / far) * 1.4, -1.1, 0.9), 0);
    },
  };
}
