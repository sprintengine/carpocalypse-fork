import * as THREE from 'three';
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
function lamp(): THREE.BufferGeometry {
  return join(new Pieces().rod(0.13, [0, -0.5, 0], [0, 5.6, 0], '#20272a', 0, 6, 0.08).rod(0.06, [0, 5.3, 0], [-2.3, 5.75, 0], '#20272a', 0, 5)
    .box([0.62, 0.14, 0.44], [-2.35, 5.72, 0], '#161b1d').box([0.5, 0.26, 0.34], [-2.35, 5.52, 0], '#ffc14d', 5).list);
}
/** All posts and lamps beside the road, in batches that lie near each other. */
export function posts(props: Prop[], material: THREE.Material): THREE.InstancedMesh[] {
  const shapes = { marker: marker(), lamp: lamp() };
  const batches = new Map<string, Prop[]>();
  for (const p of props) {
    if (!(p.kind in shapes)) continue;
    const key = `${p.kind}|${Math.floor(p.x / 260)}|${Math.floor(p.z / 260)}`;
    batches.get(key)?.push(p) ?? batches.set(key, [p]);
  }
  const [m, q, up, one] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 1, 1)];
  return [...batches].map(([key, list]) => {
    const mesh = new THREE.InstancedMesh(shapes[key.split('|')[0] as keyof typeof shapes], material, list.length);
    list.forEach((p, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), one)));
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
