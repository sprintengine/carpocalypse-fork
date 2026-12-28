import * as THREE from 'three';
import { BULB } from './carnival';
import { Pieces, still } from './coastkit';
import type { XYZ } from './kit';
import { made } from './scrap';
import { join } from './weld';

const { cos, sin, PI, max } = Math;
/** What is painted in the colour of its own copy has this much more on its glow. */
const OWN = 100;

/** Painted wood, cloth and tin at night. A number on each corner says how much it shines by itself, and a copy can have two colours of its own. */
export function fairMaterial(both = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: both ? THREE.DoubleSide : THREE.FrontSide });
  m.customProgramCacheKey = () => 'fair';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSkin; varying float vGlow; varying vec3 vOwn;\n#ifdef USE_INSTANCING\nattribute vec3 aOne, aTwo;\n#endif')
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vGlow = aSkin; vOwn = vec3(1.0);
        #ifdef USE_INSTANCING
          if (aSkin > ${OWN * 1.5}.0) { vGlow = aSkin - ${OWN * 2}.0; vOwn = aTwo; }
          else if (aSkin > ${OWN / 2}.0) { vGlow = aSkin - ${OWN}.0; vOwn = aOne; }
        #endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow; varying vec3 vOwn;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vOwn;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vGlow;');
  };
  return m;
}
/** The first or the second colour of a copy, with a glow. Give it to `Cloth` as the glow of a shape that is white. */
export const one = (glow = 0): number => OWN + glow;
export const two = (glow = 0): number => OWN * 2 + glow;

/** `Pieces` with round shapes, stripes, and shapes that get brighter towards one end. */
export class Cloth extends Pieces {
  ball(r: number | XYZ, at: XYZ, colour: string, glow = 0, detail = 2, rot?: THREE.Euler): this {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const s = typeof r === 'number' ? [r, r, r] : r;
    g.scale(s[0], s[1], s[2]);
    if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(rot));
    return this.smooth(g.translate(...at), colour, glow);
  }
  /** A round shape keeps its own normals, which `Pieces` would keep as well, but an icosahedron has flat ones at first. */
  private smooth(g: THREE.BufferGeometry, colour: string, glow: number): this {
    const flat = g.index ? g.toNonIndexed() : g;
    const [p, n] = [flat.attributes.position, flat.attributes.normal];
    // Corners at the same place get the same normal: the average of all triangles there.
    const sums = new Map<string, [number, number, number]>();
    const key = (i: number): string => `${Math.round(p.getX(i) * 500)},${Math.round(p.getY(i) * 500)},${Math.round(p.getZ(i) * 500)}`;
    flat.computeVertexNormals();
    for (let i = 0; i < p.count; i++) {
      const k = key(i);
      const s = sums.get(k) ?? [0, 0, 0];
      sums.set(k, [s[0] + n.getX(i), s[1] + n.getY(i), s[2] + n.getZ(i)]);
    }
    for (let i = 0; i < p.count; i++) {
      const s = sums.get(key(i))!;
      const l = Math.hypot(...s) || 1;
      n.setXYZ(i, s[0] / l, s[1] / l, s[2] / l);
    }
    return this.add(flat, colour, glow);
  }
  /** A round body with an outline of [radius, height], in `n` upright stripes of two colours. `glow` is for each row of the outline. */
  turned(line: readonly (readonly [r: number, y: number])[], n: number, a: string, b: string, glow: readonly number[] | number = 0, own = false, per = 1, at?: THREE.Matrix4): this {
    const seg = n * per;
    for (const odd of [0, 1]) {
      const [pos, light]: number[][] = [[], []];
      const g = (i: number): number => (typeof glow === 'number' ? glow : glow[i]);
      for (let k = 0; k < seg; k++) {
        if (Math.floor(k / per) % 2 !== odd) continue;
        const [p, q] = [(k / seg) * 2 * PI, ((k + 1) / seg) * 2 * PI];
        for (let i = 0; i + 1 < line.length; i++) {
          const [[r1, y1], [r2, y2]] = [line[i], line[i + 1]];
          const [c1, c2, c3, c4] = [[cos(p) * r1, y1, sin(p) * r1], [cos(q) * r1, y1, sin(q) * r1], [cos(p) * r2, y2, sin(p) * r2], [cos(q) * r2, y2, sin(q) * r2]];
          for (const [c, l] of [[c1, i], [c3, i + 1], [c2, i], [c2, i], [c3, i + 1], [c4, i + 1]] as const) {
            if (r2 === 0 && c === c4) { pos.push(...c3); light.push(g(i + 1)); continue; }
            pos.push(...c);
            light.push(g(l));
          }
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      const out = made(geo, 'bare', own ? '#ffffff' : odd ? b : a);
      if (at) out.applyMatrix4(at);
      const skin = out.attributes.aSkin.array as Float32Array;
      const base = own ? (odd ? two() : one()) : 0;
      for (let i = 0; i < skin.length; i++) skin[i] = base + light[i];
      this.list.push(out);
    }
    return this;
  }
  /** Turns and moves everything that `f` adds. */
  within(m: THREE.Matrix4, f: (k: Cloth) => void): this {
    const k = new Cloth();
    f(k);
    this.list.push(...k.list.map((g) => g.applyMatrix4(m)));
    return this;
  }
}

/** Many copies of one shape, in one draw call. Each has a place, and two colours of its own if the shape asks for them. */
export function copies(geo: THREE.BufferGeometry, mat: THREE.Material, list: { m: THREE.Matrix4; one?: string; two?: string }[], shadow = true): THREE.InstancedMesh {
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
  g.setIndex(geo.index);
  const c = new THREE.Color();
  for (const k of ['one', 'two'] as const) g.setAttribute(k === 'one' ? 'aOne' : 'aTwo', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((q) => c.set(q[k] ?? '#ffffff').toArray())), 3));
  const mesh = new THREE.InstancedMesh(g, mat, list.length);
  list.forEach((q, i) => mesh.setMatrixAt(i, q.m));
  mesh.computeBoundingSphere();
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  return still(mesh);
}
export const joined = (k: Pieces): THREE.BufferGeometry => join(k.list);

/** Cuts all still things into blocks of the map, and each block is one draw call. */
export function blocks(k: Cloth, mat: THREE.Material, wide = 230): THREE.Mesh[] {
  const out = new Map<string, Cloth>();
  for (const g of k.list) {
    g.computeBoundingBox();
    const c = g.boundingBox!.getCenter(new THREE.Vector3());
    const key = `${Math.floor(c.x / wide)}|${Math.floor(c.z / wide)}`;
    if (!out.has(key)) out.set(key, new Cloth());
    out.get(key)!.list.push(g);
  }
  return [...out.values()].map((c) => still(c.build(mat)));
}

/** A bulb: where it is, its number on its string, how big it is, and its colour as a number in `BULB`, or a colour of its own. */
export interface Bulb { x: number; y: number; z: number; k: number; size?: number; colour?: number | string }
/** The time of the race, for whatever everybody has to see at the same moment. */
export const raceTime = { value: 0 };
/** How far the clown is with his bite: 0 while his mouth is open, 1 while his teeth rattle, and 2 while they are down. */
export const biting = { value: 0 };

/**
 * All bulbs of a kind in one draw call. One in three of each string is bright, and the bright ones run along it. Each is a
 * small square that always faces the camera, with a bright middle and a soft shine round it. They never get smaller than
 * about a pixel, because then they would flicker far away.
 */
export function bulbs(list: Bulb[], phone: boolean, wild?: THREE.IUniform<number>): THREE.Mesh {
  const quad = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  const at = new Float32Array(list.length * 4);
  const look = new Float32Array(list.length * 4);
  const c = new THREE.Color();
  list.forEach((b, i) => {
    at.set([b.x, b.y, b.z, b.k], i * 4);
    c.set(typeof b.colour === 'string' ? b.colour : BULB[b.colour ?? Math.floor(b.k / 3) % 3]);
    look.set([c.r, c.g, c.b, b.size ?? 1], i * 4);
  });
  geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4));
  geo.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 4));
  geo.instanceCount = list.length;
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uRace: raceTime, uWild: wild ?? { value: 0 } },
    vertexShader: /* glsl */ `attribute vec4 aAt, aLook; uniform float uRace, uWild; varying vec2 vU; varying vec3 vC; varying float vOn;
      void main(){
        vec4 m = modelViewMatrix * vec4(aAt.xyz, 1.0); float d = -m.z;
        // The bright one goes on to the next bulb three times a second.
        float beat = uRace * mix(3.0, 9.0, step(0.5, uWild)) - aAt.w, near = abs(fract(beat / 3.0 + 0.5) - 0.5) * 3.0;
        vOn = smoothstep(1.0, 0.25, near);
        vU = position.xy; vC = aLook.rgb;
        if (uWild > 0.5) vC = mix(vec3(1.0,0.05,0.04), vec3(1.0,0.72,0.10), step(uWild, 1.5) * vOn);
        float r = ${phone ? '0.62' : '0.78'} * aLook.w * (0.72 + 0.42 * vOn);
        m.xy += position.xy * max(r, d * ${phone ? '0.0050' : '0.0042'} * (0.6 + 0.4 * aLook.w));
        // It lies a little in front of what it hangs on.
        m.z += min(0.35, d * 0.05);
        vOn = mix(0.30, 1.0, vOn) * smoothstep(0.6, 2.5, d) * mix(1.0, 0.62, smoothstep(120.0, 480.0, d));
        gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: /* glsl */ `varying vec2 vU; varying vec3 vC; varying float vOn;
      void main(){
        float d = length(vU), a = max(0.0, 1.0 - d);
        float core = smoothstep(0.34, 0.16, d);
        gl_FragColor = vec4((vC * (a * a * 0.42 + core * 1.5) + vec3(1.0,0.93,0.82) * core * core * 0.65 * vOn) * vOn, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}
/** A string of bulbs that hangs between two places, `sag` metres deep. It carries on with the number `k`. */
export function swag(a: XYZ, b: XYZ, n: number, sag: number, k = 0, more: Partial<Bulb> = {}): Bulb[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / max(1, n);
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t), z: a[2] + (b[2] - a[2]) * t, k: k + i, ...more };
  });
}

/** Big soft lights in the haze, such as the shine over a tent. */
export function shines(list: { x: number; y: number; z: number; size: number; colour: string; much?: number }[], uLevel: THREE.IUniform<number> = { value: 1 }): THREE.Mesh {
  const quad = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  const c = new THREE.Color();
  geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((p) => [p.x, p.y, p.z, p.size])), 4));
  geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((p) => c.set(p.colour).multiplyScalar(p.much ?? 0.3).toArray())), 3));
  geo.instanceCount = list.length;
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uLevel },
    vertexShader: /* glsl */ `attribute vec4 aAt; attribute vec3 aTint; uniform float uLevel; varying vec2 vU; varying vec3 vC;
      void main(){
        vec4 m = modelViewMatrix * vec4(aAt.xyz, 1.0); float d = -m.z;
        vU = position.xy; vC = aTint * uLevel * smoothstep(aAt.w * 0.4, aAt.w * 1.6, d);
        m.xy += position.xy * aAt.w;
        gl_Position = vC.r + vC.g + vC.b > 0.001 ? projectionMatrix * m : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `varying vec2 vU; varying vec3 vC;
      void main(){
        float a = max(0.0, 1.0 - length(vU));
        gl_FragColor = vec4(vC * a * a * a, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}
