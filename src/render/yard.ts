import * as THREE from 'three';
import { puddleWater } from './puddles';
import { CIRCLES, INSIDE, LAP_HALF, leftOf, LINE, PADS, REACHES, STRETCHES } from '../sim/maps/drift';
import { FIELDS, JUMPS, KICKS, REACH, RINGS, runUp, SURFACES } from '../sim/maps/yard';
import { smoothstep } from '../sim/noise';
import { WATER_Y, type Track } from '../sim/track';
import type { V3 } from '../sim/vec';
import { hasLand, pictureOf } from './real/load';
import { shadeWith } from './rock';
import type { TileLook } from './snow';

/** The one ground that every road in the drift yard is painted as, or nothing for each its own. `x` is how much of that there is, and the rest is as in `LOOKS`. */
const all = { colour: { value: new THREE.Color() }, look: { value: new THREE.Vector4() } };
/** For each ground of the drift yard: which picture it has (0 for tarmac, 1 for dirt, 2 for mud, 3 for none), and how much it shines. */
const LOOKS: Record<string, [picture: number, gloss: number]> = { tarmac: [0, 0.1], wet: [0, 0.85], gravel: [1, 0], dirt: [1, 0], sand: [3, 0], mud: [2, 0.45], snow: [3, 0.1], ice: [3, 0.9] };
export function paintAll(ground: string | null): void {
  const [picture, gloss] = LOOKS[ground ?? 'tarmac'];
  all.look.value.set(ground ? 1 : 0, picture, gloss, 0);
  if (ground) all.colour.value.set(PADS[ground].colour);
}
/** The drift yard has the look of the test yard, without its roads. */
const slides = (track: Track): boolean => track.map.name === 'Drift yard';

/** The ground of the drift yard: each stretch of the road in its colour with a picture of what it is, and grass beside it. */
function padGround(track: Track): TileLook {
  const kinds = track.grounds.map((g) => ({ colour: new THREE.Color(PADS[g].colour), look: LOOKS[g] }));
  const n = kinds.length;
  const [data, masks] = [new Float32Array(track.heights.length * 4), new Float32Array(track.heights.length * 4)];
  for (let k = 0; k < track.heights.length; k++) {
    const [out, what] = [data.subarray(k * 4, k * 4 + 4), masks.subarray(k * 4, k * 4 + 4)];
    let sum = 0;
    kinds.forEach(({ colour, look: [picture, gloss] }, i) => {
      const w = track.mix[k * n + i];
      if (!w) return;
      sum += w;
      [colour.r, colour.g, colour.b, gloss].forEach((v, j) => (out[j] += v * w));
      if (picture < 3) what[picture] += w;
    });
    if (sum) for (let j = 0; j < 4; j++) [out[j], what[j]] = [out[j] / sum, what[j] / sum];
    what[3] = track.masks[k * 4];
  }
  const mat = new THREE.MeshStandardMaterial({ roughness: 1 });
  const real = hasLand();
  mat.customProgramCacheKey = () => `drift${real}`;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uAll: all.colour, uAllLook: all.look }, real && { uTar: { value: pictureOf('tarmac_c') }, uDirt: { value: pictureOf('dirt_c') }, uMudC: { value: pictureOf('mud_c') } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aPad; attribute vec4 aMask; attribute vec2 aLight; varying vec2 vL; varying vec3 vW; varying vec4 vC; varying vec4 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = aLight; vW = position; vC = aPad; vP = aMask;');
    const rings = CIRCLES.radii.map((r) => `line(abs(length(vW.xz - vec2(${CIRCLES.x.toFixed(1)}, ${CIRCLES.z.toFixed(1)})) - ${r.toFixed(1)}), 0.16)`).reduce((a, b) => `max(${a}, ${b})`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vL; varying vec3 vW; varying vec4 vC; varying vec4 vP; uniform sampler2D uTile; uniform vec3 uAll; uniform vec4 uAllLook;
        ${real ? 'uniform sampler2D uTar, uDirt, uMudC;' : ''}
        float gloss;
        // How light a picture is there, compared with its middle.
        float lit(sampler2D t, vec2 p){ vec3 c = texture2D(t, p).rgb, m = textureLod(t, p, 9.0).rgb; return clamp(dot(c, vec3(0.33)) / max(0.02, dot(m, vec3(0.33))), 0.2, 2.2); }
        float line(float d, float half1){ float w = fwidth(d); return (1.0 - smoothstep(half1, half1 + w * 1.5, d)) * min(1.0, half1 * 2.5 / w); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float far1 = texture2D(uTile, vW.xz / 40.0).r, near1 = texture2D(uTile, vW.xz / 7.0).b;
        float road = smoothstep(0.35, 0.65, vP.w + (near1 - 0.5) * 0.3);
        vec3 col = mix(vC.rgb, uAll, uAllLook.x);
        vec3 pics = mix(vP.xyz, vec3(uAllLook.y < 0.5, uAllLook.y > 0.5 && uAllLook.y < 1.5, uAllLook.y > 1.5 && uAllLook.y < 2.5), uAllLook.x);
        gloss = mix(vC.a, uAllLook.z, uAllLook.x);
        ${real ? 'float grain = 1.0 + pics.x * (lit(uTar, vW.xz / 4.0) - 1.0) + pics.y * (lit(uDirt, vW.xz / 5.0) - 1.0) + pics.z * (lit(uMudC, vW.xz / 5.0) - 1.0);' : 'float grain = 1.0;'}
        col *= grain * (0.84 + 0.32 * (far1 * 0.5 + near1 * 0.5));
        // Water stands in the hollows of what is wet, and catches the light.
        gloss *= mix(0.55, 1.0, smoothstep(0.42, 0.6, far1 * 0.6 + near1 * 0.4)) * road;
        vec3 grass = mix(vec3(0.075, 0.13, 0.026), vec3(0.19, 0.25, 0.055), far1 * 0.55 + near1 * 0.45);
        ${real ? 'grass *= 0.6 + 0.4 * lit(uMudC, vW.xz / 3.0);' : ''}
        diffuseColor.rgb = mix(grass, col, road);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), 0.8 * ${rings});`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.95, 0.12, gloss);');
    shadeWith(s);
  };
  return { mat, name: 'aPad', size: 4, data, masks };
}

/** Every kind of ground in its own colour, with a line every ten metres to judge distances by, and the rings to drive round. */
export function yardGround(track: Track): TileLook {
  if (slides(track)) return padGround(track);
  const kinds = track.grounds.map((g) => new THREE.Color(track.map.grounds![g].colour));
  const n = kinds.length;
  const [land, out] = [new THREE.Color('#8f6a4a'), new THREE.Color()];
  const data = new Float32Array(track.heights.length * 3);
  for (let k = 0; k < track.heights.length; k++) {
    out.setRGB(0, 0, 0);
    let sum = 0;
    kinds.forEach((c, i) => {
      const w = track.mix[k * n + i];
      sum += w;
      out.r += c.r * w;
      out.g += c.g * w;
      out.b += c.b * w;
    });
    if (sum) out.multiplyScalar(1 / sum);
    out.lerp(land, 1 - smoothstep(0.3, 0.7, track.masks[k * 4])).toArray(data, k * 3);
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  mat.customProgramCacheKey = () => 'yard';
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aLight; varying vec2 vL; varying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = aLight; vW = position;');
    const rings = RINGS.radii.map((r) => `line(abs(length(vW.xz - vec2(${RINGS.x.toFixed(1)}, ${RINGS.z.toFixed(1)})) - ${r.toFixed(1)}), 0.16)`).reduce((a, b) => `max(${a}, ${b})`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vL; varying vec3 vW; uniform sampler2D uTile;
        float line(float d, float half1){ float w = fwidth(d); return (1.0 - smoothstep(half1, half1 + w * 1.5, d)) * min(1.0, half1 * 2.5 / w); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= 0.78 + 0.44 * (texture2D(uTile, vW.xz / 40.0).r * 0.5 + texture2D(uTile, vW.xz / 7.0).b * 0.5);
        vec2 q = abs(fract(vW.xz / 10.0 + 0.5) - 0.5) * 10.0;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), 0.22 * max(line(q.x, 0.06), line(q.y, 0.06)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), 0.8 * ${rings});`);
    shadeWith(s);
  };
  return { mat, name: 'color', size: 3, data };
}

/** A word that lies on the ground, and is read by somebody who drives along X, or the way that `yaw` says. */
function word(text: string, x: number, z: number, y: number, high = 7, yaw = Math.PI / 2): THREE.Mesh {
  const e = document.createElement('canvas');
  [e.width, e.height] = [1024, 160];
  const pen = e.getContext('2d')!;
  pen.font = 'italic 800 150px "Barlow Condensed", "Arial Narrow", sans-serif';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillStyle = '#fff';
  pen.fillText(text, 512, 84);
  const map = new THREE.CanvasTexture(e);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(high * 6.4, high), new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
  mesh.rotation.set(-Math.PI / 2, 0, yaw - Math.PI, 'XYZ');
  mesh.position.set(x, y + 0.12, z);
  mesh.renderOrder = 1;
  return mesh;
}

/** The two edges of the tarmac in the drift yard, painted on the ground. */
function lap(track: Track): THREE.Object3D[] {
  const n = LINE.length;
  const mat = new THREE.MeshBasicMaterial({ color: '#fff', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  return [-1, 1].map((side) => {
    const at: number[] = [];
    const idx: number[] = [];
    LINE.forEach((p, i) => {
      const [a, b] = [LINE[(i + n - 1) % n], LINE[(i + 1) % n]];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      const [sx, sz] = [-(b.z - a.z) / l, (b.x - a.x) / l];
      for (const off of [LAP_HALF, LAP_HALF + 0.45]) at.push(p.x + sx * off * side, track.heightAt(p.x, p.z) + 0.06, p.z + sz * off * side);
      const [k, next] = [i * 2, ((i + 1) % n) * 2];
      // Nobody paints lines on gravel.
      if (!STRETCHES.some((q) => ['tarmac', 'wet'].includes(q.ground) && i >= q.from && i < q.to)) return;
      idx.push(k, k + 1, next, next, k + 1, next + 1);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    return mesh;
  });
}

/** The puddles on the inside of its bends. */
function spots(track: Track): THREE.Object3D[] {
  const water = puddleWater();
  const ACROSS = 8;
  return INSIDE.map(({ from, to, side }) => {
    const [at, deep, idx]: number[][] = [[], [], []];
    for (let i = from; i <= to; i++) {
      const [x, z] = leftOf(i);
      // It gets narrow at both ends.
      const along = Math.sin((Math.PI * (i - from + 0.3)) / (to - from + 0.6));
      const mid = LAP_HALF + (REACHES[1] - REACHES[0]) / 2;
      for (let k = 0; k <= ACROSS; k++) {
        const s = (k / ACROSS) * 2 - 1;
        const off = side * (mid + (s * Math.sqrt(along) * (REACHES[0] + REACHES[1])) / 2);
        const p = { x: LINE[i].x + x * off, z: LINE[i].z + z * off };
        at.push(p.x, track.heightAt(p.x, p.z) + 0.07, p.z);
        deep.push(Math.min(1, (1 - s * s) * 1.5) * Math.min(1, along * 2.5));
        const q = (i - from) * (ACROSS + 1) + k;
        if (i < to && k < ACROSS) idx.push(q, q + 1, q + ACROSS + 1, q + ACROSS + 1, q + 1, q + ACROSS + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(at.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('aDeep', new THREE.Float32BufferAttribute(deep, 1));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, water);
    mesh.receiveShadow = true;
    return mesh;
  });
}

/** What stands on the pad to crash into, in the look of concrete with a warning stripe. */
function things(track: Track): THREE.Object3D[] {
  const [stone, paint] = [new THREE.MeshStandardMaterial({ color: '#b9b4a8', roughness: 0.9 }), new THREE.MeshStandardMaterial({ color: '#e8a020', roughness: 0.6 })];
  return track.map.arena!.blocks.flatMap((b) => {
    const [w, h, d] = b.size;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w * 2, h * 2, d * 2), stone);
    const band = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 0.04, 0.3, d * 2 + 0.04), paint);
    for (const m of [body, band]) {
      m.position.set(b.x, b.y + (m === band ? h - 0.4 : 0), b.z);
      m.rotation.y = b.yaw;
      m.castShadow = m.receiveShadow = true;
    }
    return [body, band];
  });
}

/** The names of the fields, and the water in the ford. */
export function yardThings(track: Track): THREE.Object3D[] {
  if (slides(track)) {
    const names = STRETCHES.map(({ ground, from }) => {
      const [a, b] = [LINE[from + 5], LINE[from + 8]];
      return word(PADS[ground].name, a.x, a.z, track.heightAt(a.x, a.z), 5, Math.atan2(b.x - a.x, b.z - a.z));
    });
    return [...lap(track), ...spots(track), ...names, ...things(track)];
  }
  const west = -REACH;
  const out: THREE.Object3D[] = FIELDS.map((f) => word(SURFACES[f.ground].name, west + f.from + 1, f.z, track.heightAt(west + f.from + 1, f.z)));
  const sign = (text: string, x: number, z: number, high: number): void => void out.push(word(text, x, z, track.heightAt(x, z), high));
  for (const j of JUMPS) sign(j.name, runUp(j) + (j.from === undefined ? 32 : 12), j.z, 2.6);
  for (const [x, z, , , , high] of KICKS) sign(`${high} m`, x - 14, z, 3);
  const f = FIELDS.find((q) => q.ground === 'water')!;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(f.to - f.from + 8, 54).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#2f8fb0', transparent: true, opacity: 0.72, roughness: 0.12, metalness: 0.1 }));
  water.position.set(west + (f.from + f.to) / 2, WATER_Y, f.z);
  out.push(water);
  return out;
}

const MOST = 140;
/** A line on the ground, or through the air, that changes in every frame. */
class Line {
  readonly mesh: THREE.Mesh;
  private readonly at = new THREE.BufferAttribute(new Float32Array(MOST * 6), 3).setUsage(THREE.DynamicDrawUsage);

  constructor(colour: string, private readonly half: number, order: number) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.at);
    const idx: number[] = [];
    for (let i = 0; i < MOST - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    geo.setIndex(idx);
    // It is there to be read, so nothing hides it and no light changes it.
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  draw(path: V3[]): void {
    const n = Math.min(MOST, path.length);
    for (let i = 0; i < n; i++) {
      const [a, b, p] = [path[Math.max(0, i - 1)], path[Math.min(n - 1, i + 1)], path[i]];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const [sx, sz] = [(-(b.z - a.z) / l) * this.half, ((b.x - a.x) / l) * this.half];
      this.at.setXYZ(i * 2, p.x + sx, p.y, p.z + sz);
      this.at.setXYZ(i * 2 + 1, p.x - sx, p.y, p.z - sz);
    }
    this.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
    this.at.needsUpdate = true;
  }
}

export const WHEELS = '#35d0ff';
export const REALLY = '#ffb020';
/** Where the wheels point, where the vehicle really goes, and where it comes down. */
export class Guides {
  readonly group = new THREE.Group();
  private readonly wheels = new Line(WHEELS, 0.13, 20);
  private readonly really = new Line(REALLY, 0.2, 21);
  private readonly spot = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.9, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: REALLY, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false, toneMapped: false, fog: false }));

  constructor() {
    this.spot.renderOrder = 22;
    this.group.add(this.wheels.mesh, this.really.mesh, this.spot);
  }

  draw(wheels: V3[], really: V3[], lands: V3 | null): void {
    this.wheels.draw(wheels);
    this.really.draw(really);
    this.spot.visible = !!lands;
    if (lands) this.spot.position.set(lands.x, lands.y + 0.15, lands.z);
  }

  dispose(): void {
    for (const m of [this.wheels.mesh, this.really.mesh, this.spot]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
