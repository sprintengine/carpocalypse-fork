import * as THREE from 'three';
import { HUT } from '../sim/maps/coastworks';
import { noise } from '../sim/noise';
import type { Prop } from '../sim/props';
import { clock } from './hell';
import { mat, type XYZ } from './kit';
import { made } from './scrap';
import { join } from './weld';

/** A sheet of `across` by `along` squares. `at` gives each corner, and `tone` how bright it is. */
export function sheet(along: number, across: number, at: (i: number, j: number) => XYZ, tone?: (i: number, j: number) => XYZ, flip = false): THREE.BufferGeometry {
  const [pos, col, idx]: number[][] = [[], [], []];
  for (let i = 0; i <= along; i++) for (let j = 0; j <= across; j++) {
    pos.push(...at(i, j));
    col.push(...(tone?.(i, j) ?? [1, 1, 1]));
    if (i === along || j === across) continue;
    const k = i * (across + 1) + j;
    const [a, b] = flip ? [k + across + 1, k + 1] : [k + 1, k + across + 1];
    idx.push(k, a, b, b, a, k + across + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Things that stand still, with a number on each corner that says how much it shines by itself. So a lamp and its post are one draw call. */
export function glowing(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  m.customProgramCacheKey = () => 'coastglow';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aSkin; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aSkin;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vGlow;');
  };
  return m;
}
/** Collects blocks, rods and roofs for `glowing`. */
export class Pieces {
  readonly list: THREE.BufferGeometry[] = [];
  add(geo: THREE.BufferGeometry, colour: string, glow = 0, m?: THREE.Matrix4): this {
    const g = made(geo, 'bare', colour);
    if (m) g.applyMatrix4(m);
    (g.attributes.aSkin.array as Float32Array).fill(glow);
    this.list.push(g);
    return this;
  }
  box(size: XYZ, at: XYZ, colour: string, glow = 0, rot?: XYZ): this {
    return this.add(new THREE.BoxGeometry(...size), colour, glow, mat(at, rot));
  }
  rod(r: number, a: XYZ, b: XYZ, colour: string, glow = 0, seg = 6, r2 = r): this {
    const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const way = to.clone().sub(from);
    const long = way.length();
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize());
    return this.add(new THREE.CylinderGeometry(r2, r, long, seg), colour, glow, new THREE.Matrix4().compose(from.add(to).multiplyScalar(0.5), turn, new THREE.Vector3(1, 1, 1)));
  }
  /** A roof with two slopes. Its ridge runs along Z. */
  roof(wide: number, high: number, long: number, at: XYZ, colour: string, rot?: XYZ): this {
    const [w, l] = [wide / 2, long / 2];
    const c: XYZ[] = [[-w, 0, -l], [w, 0, -l], [0, high, -l], [-w, 0, l], [w, 0, l], [0, high, l]];
    const g = new THREE.BufferGeometry().setFromPoints([0, 2, 1, 3, 4, 5, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 4].map((i) => new THREE.Vector3(...c[i])));
    g.computeVertexNormals();
    return this.add(g, colour, 0, mat(at, rot));
  }
  build(material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(join(this.list), material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

/** Fixes a thing to its place for good. */
export function still<T extends THREE.Object3D>(o: T, m?: THREE.Matrix4): T {
  if (m) m.decompose(o.position, o.quaternion, o.scale);
  o.updateMatrix();
  o.matrixAutoUpdate = false;
  return o;
}

/** A post with a reflector, and a lamp on an arm that reaches over the edge of the road. */
function marker(): THREE.BufferGeometry {
  return join(new Pieces().box([0.17, 1.25, 0.13], [0, 0.55, 0], '#c8cfcc').box([0.19, 0.30, 0.15], [0, 0.80, 0], '#101417').box([0.12, 0.17, 0.19], [0, 0.80, 0], '#ffb93a', 2.4).list);
}
/** A flat stone with white paint on it, which shines a little so that people see the edge from far away. */
function stone(): THREE.BufferGeometry {
  const k = new Pieces().add(new THREE.CylinderGeometry(0.24, 0.36, 0.56, 6).scale(0.75, 1, 1.9), '#dfe5e2', 0.1, mat([0, 0.1, 0]));
  return join(k.box([0.2, 0.1, 0.5], [0, 0.39, 0], '#ffb93a', 1.5).list);
}
/** A dark board on two posts with bright arrows, which look the same from both sides. They point along X, or up before a jump. */
function board(up: boolean): THREE.BufferGeometry {
  const [w, h, colour] = up ? [1.5, 2.1, '#ff7a3c'] : [2.7, 1.25, '#ffb93a'];
  const [low, n] = [up ? 0.5 : 0.75, 3];
  const k = new Pieces().box([w, h, 0.1], [0, low + h / 2, 0], '#12181a');
  for (const x of [-w * 0.36, w * 0.36]) k.box([0.12, low + 0.6, 0.12], [x, (low - 0.6) / 2 + 0.05, 0], '#c8cfcc');
  // Each arrow is two bars that meet at its point.
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const [a, b] = [((i - 1) * (up ? h : w)) / 3.15, 0.3 * (up ? w * 0.72 : h)];
    k.box([up ? 0.22 : b * 2.2, up ? b * 2.2 : 0.22, 0.16], up ? [s * b * 0.92, low + h / 2 + a, 0] : [a, low + h / 2 + s * b * 0.92, 0], colour, 2, [0, 0, up ? s * 0.85 : -s * 0.72]);
  }
  return join(k.list);
}
function lamp(): THREE.BufferGeometry {
  return join(new Pieces().rod(0.13, [0, -0.5, 0], [0, 5.6, 0], '#20272a', 0, 6, 0.08).rod(0.06, [0, 5.3, 0], [-2.3, 5.75, 0], '#20272a', 0, 5)
    .box([0.62, 0.14, 0.44], [-2.35, 5.72, 0], '#161b1d').box([0.5, 0.26, 0.34], [-2.35, 5.52, 0], '#ffc14d', 5).list);
}
/** A hut of tarred boards with a lit window and a crooked chimney. */
function hut(): THREE.BufferGeometry {
  const { wide: w, long: l, high: h, foot } = HUT;
  const k = new Pieces().box([w * 2, h, l * 2], [0, h / 2, 0], '#4a3a30').box([w * 2 + 0.3, foot, l * 2 + 0.3], [0, 0.15 - foot / 2, 0], '#5d625f').roof(w * 2 + 1.1, 1.7, l * 2 + 0.9, [0, h, 0], '#7a3a2c');
  // Boards on the corners and around the windows are paler, and one patch of the wall is new.
  for (const x of [-w, w]) for (const z of [-l, l]) k.box([0.2, h, 0.2], [x, h / 2, z], '#b9ad95');
  for (const x of [-w, w]) k.box([0.12, 1.15, 1.35], [x, 1.55, -1], '#cfc4ab').box([0.16, 0.85, 1.05], [x, 1.55, -1], '#ffc561', 2.4).box([0.12, 1.9, 0.95], [x, 0.98, 1.2], '#2d5358');
  for (const z of [-l, l]) k.box([1.2, 0.9, 0.14], [0.2, 1.6, z], '#ffc561', 1.8).box([1.5, 0.12, 0.2], [0.2, 1.1, z], '#cfc4ab');
  return join(k.box([1.6, 0.8, 0.1], [-0.9, 0.7, l + 0.03], '#8a7a62').box([0.6, 1.7, 0.6], [w * 0.45, h + 1.25, -l * 0.5], '#6b6f6c').list);
}
/** A cushion of leaves or twigs with a rough outline. */
function tuft(size: XYZ, at: XYZ, seed: number, colour: string, k: Pieces): void {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const f = 0.8 + 0.5 * noise(x * 2.1 + seed, z * 2.1 + y * 1.6 + seed);
    p.setXYZ(i, x * f * size[0] + at[0], y * f * size[1] + at[1], z * f * size[2] + at[2]);
  }
  g.computeVertexNormals();
  k.add(g, colour);
}
/** A thorn tree that the wind has pressed over towards its Z, with all of its leaves on that side. */
function thorn(phone: boolean): THREE.BufferGeometry {
  const k = new Pieces();
  const seg = phone ? 4 : 6;
  k.rod(0.19, [0, -0.6, 0], [0.05, 1.1, 0.45], '#4a4038', 0, seg, 0.15).rod(0.15, [0.05, 1.1, 0.45], [-0.05, 2.0, 1.5], '#4a4038', 0, seg, 0.1).rod(0.1, [-0.05, 2.0, 1.5], [0.1, 2.4, 2.9], '#4a4038', 0, seg, 0.04);
  k.rod(0.09, [0.05, 1.2, 0.5], [0.85, 2.0, 1.6], '#4a4038', 0, 4, 0.03).rod(0.08, [0, 1.6, 1], [-0.8, 2.3, 2.1], '#4a4038', 0, 4, 0.03);
  tuft([0.95, 0.42, 1.35], [0.05, 2.5, 2.3], 1, '#4d5a35', k);
  tuft([0.7, 0.34, 1.0], [0.85, 2.15, 1.9], 4, '#5d6a3b', k);
  if (!phone) tuft([0.65, 0.32, 1.0], [-0.8, 2.4, 2.3], 7, '#44502f', k);
  return join(k.list);
}
/** Low scrub, partly in flower. */
function scrub(phone: boolean): THREE.BufferGeometry {
  const k = new Pieces();
  tuft([0.75, 0.5, 1.0], [0, 0.25, 0.2], 11, '#5a6338', k);
  tuft([0.55, 0.36, 0.8], [0.7, 0.18, 0.5], 14, '#7a4a5e', k);
  if (!phone) tuft([0.5, 0.32, 0.7], [-0.65, 0.16, 0.6], 17, '#8a7433', k);
  return join(k.list);
}
/** What `posts` draws. Nothing else has to. */
export const POSTS = ['marker', 'stone', 'arrows', 'leap', 'lamp', 'hut', 'thorn', 'scrub'];
/** All posts and lamps beside the road, and the huts and trees on the side of the land, in batches that lie near each other. */
export function posts(props: Prop[], material: THREE.Material, phone: boolean): THREE.InstancedMesh[] {
  const shapes: Record<string, THREE.BufferGeometry> = { marker: marker(), stone: stone(), arrows: board(false), leap: board(true), lamp: lamp(), hut: hut(), thorn: thorn(phone), scrub: scrub(phone) };
  const batches = new Map<string, Prop[]>();
  for (const p of props) {
    if (!(p.kind in shapes)) continue;
    const key = `${p.kind}|${Math.floor(p.x / 260)}|${Math.floor(p.z / 260)}`;
    batches.get(key)?.push(p) ?? batches.set(key, [p]);
  }
  const [m, q, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0)];
  return [...batches].map(([key, list]) => {
    const mesh = new THREE.InstancedMesh(shapes[key.split('|')[0]], material, list.length);
    list.forEach((p, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.scale, p.scale, p.scale))));
    mesh.computeBoundingSphere();
    return still(mesh);
  });
}

/** A soft shine in the wet air around every lamp, in one draw call. */
export function halos(list: { x: number; y: number; z: number; size: number }[]): THREE.Mesh {
  const quad = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((p) => [p.x, p.y, p.z, p.size])), 4));
  geo.instanceCount = list.length;
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: clock },
    vertexShader: /* glsl */ `attribute vec4 aAt; varying vec2 vU; varying float vB;
      void main(){
        vec4 m = viewMatrix * vec4(aAt.xyz, 1.0); float d = -m.z;
        vU = position.xy; vB = smoothstep(420.0, 60.0, d) * smoothstep(1.0, 7.0, d);
        m.xy += position.xy * aAt.w * (1.0 + d * 0.004);
        // It lies a little in front of the lamp, so that the lamp does not cut it in half.
        m.z += 0.7;
        gl_Position = vB > 0.0 ? projectionMatrix * m : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `varying vec2 vU; varying float vB;
      void main(){
        float d = length(vU), a = max(0.0, 1.0 - d);
        gl_FragColor = vec4(vec3(1.0, 0.62, 0.22) * (a * a * a * 0.40 + pow(a, 9.0) * 0.8) * vB, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

/** Rain in a box that moves with the camera. Whatever leaves it on one side comes back on the other. */
export function rain(phone: boolean, r: () => number): { mesh: THREE.Mesh; dry: (much: number) => void } {
  const count = phone ? 420 : 1300;
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => r()), 4));
  geo.instanceCount = count;
  const uniforms = { uT: clock, uWet: { value: 1 } };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms,
    vertexShader: /* glsl */ `attribute vec4 aAt; uniform float uT, uWet; varying float vB, vX;
      void main(){
        vec3 box = vec3(46.0, 26.0, 46.0), go = vec3(7.0, -25.0 - aAt.w * 8.0, -4.0);
        vec3 from = cameraPosition - box * 0.5, p = from + mod(aAt.xyz * box + go * uT - from, box);
        vec3 way = normalize(go), side = normalize(cross(way, p - cameraPosition));
        float d = distance(p, cameraPosition);
        vB = smoothstep(2.0, 6.0, d) * smoothstep(23.0, 14.0, d) * uWet * (0.5 + 0.5 * aAt.w); vX = position.x;
        p += side * position.x * (0.012 + d * 0.0016) - way * position.y * (0.8 + aAt.w * 0.8);
        gl_Position = vB > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: 'varying float vB, vX; void main(){ gl_FragColor = vec4(0.72, 0.81, 0.85, vB * 0.34 * (1.0 - abs(vX) * 1.4)); }',
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return { mesh, dry: (much) => { uniforms.uWet.value = 1 - much; mesh.visible = much < 0.98; } };
}
