import * as THREE from 'three';
import { SUN_DIR } from '../rock';
import { DOTS } from '../plants';
import { quality } from '../surface';
import { geometryOf, modelOf, pictureOf, type Piece } from './load';

export type TreeKind = 'oak' | 'ash' | 'sapling' | 'pine';
/** How high each of them is, in metres, when its size is 1. */
export const TALL: Record<TreeKind, number> = { oak: 12.7, ash: 10.5, sapling: 6.1, pine: 13.1 };
export interface Tree {
  kind: TreeKind;
  x: number;
  y: number;
  z: number;
  /** Which way it is turned, in radians. */
  yaw: number;
  size: number;
  /** Whether snow lies on it. */
  snow?: boolean;
  /** How much of the sun and of the sky it sees, from 0 to 1. */
  light?: [sun: number, sky: number];
}

/** Materials of the model: bark, leaves, and the pale wood of a stump. */
const BARK = 20;
const LEAF = 21;
/** The share of the twigs that each list of triangles has. */
const STEPS = [1, 0.62, 0.42, 0.268, 0.15, 0.08];
/** A tree never keeps fewer of its twigs than this. */
const LEAST = 0.055;
/** Trees behind the camera still throw shadows, so those nearer than this many metres are always drawn. */
const ROUND = 45;

/** A tree goes over to the next list of triangles between its distance and this many times as far. Until then it is in both. */
const BLEND = 1.15;
/** The last trees fade away from this share of the furthest distance on. */
const EDGE = 0.82;
/** The lists of trees are made anew when the camera has moved this many metres, and they reach a little further than that. */
const STRIDE = 5;
const SLACK = 7;

/** The shader below makes a tree thinner bit by bit. This is the distance in metres from which the list of triangles `i` has everything that is left of a tree. */
const starts = (i: number, fine: number): number => (i <= 0 ? -1 : i >= STEPS.length ? 1e9 : fine * (1.34 / STEPS[i]) ** (1 / 1.2));

const VERTEX = (): string => /* glsl */ `
  attribute vec2 aSurf; attribute float aMat; attribute vec4 aSway, aLod; attribute vec2 aLight, aBand;
  uniform float uTime, uFine, uReach; uniform vec3 uEye;
  varying vec2 vU, vL; varying float vAo, vHigh; flat varying float vKind, vHue, vSnow; flat varying vec2 vShow; varying float vTop;
  // The further away a tree is, the fewer of its twigs are drawn, and the larger those are. Each shrinks away bit by bit, so that no change is ever seen.
  vec3 thin(vec3 p) {
    if (aLod.w <= 0.0) return p;
    float d = length(instanceMatrix[3].xz - uEye.xz), k = clamp(pow(uFine / max(d, 1.0), 1.2), ${LEAST.toFixed(3)}, 1.0);
    float s = 1.0 - smoothstep(k, k * 1.34, aLod.w * 0.999);
    if (aMat > 20.5) s *= pow(k, -0.42);
    return mix(aLod.xyz, p, s);
  }
  // From where to where the dots of this list are drawn.
  vec2 showTree() {
    float d = length(instanceMatrix[3].xz - uEye.xz);
    return vec2(aBand.x < 0.0 ? 1.0 : smoothstep(aBand.x, aBand.x * ${BLEND}, d), max(smoothstep(aBand.y, aBand.y * ${BLEND}, d), smoothstep(uReach * ${EDGE}, uReach, d)));
  }
  vec3 bendTree(vec3 p) {
    float f = aSurf.y, h = max(p.y, 0.0), t = uTime; vec3 o = instanceMatrix[3].xyz; float ph = o.x * 0.3 + o.z * 0.2;
    p.xz += (vec2(sin(t * 0.9 + ph), cos(t * 0.7 + ph * 1.3)) * 0.022 + vec2(sin(t * 2.3 + p.y * 0.8 + ph), cos(t * 2.7 + p.x)) * 0.030 * f) * h * 0.14 * (0.4 + f);
    p.xz += aSway.xy * h * h * 0.105;
    return p + vec3(sin(t * 31.0 + p.y * 3.0 + p.z * 2.0), sin(t * 27.0 + p.x * 4.0) * 0.6, cos(t * 29.0 + p.x * 3.0)) * aSway.z * f * 0.16;
  }`;
const FRAGMENT = `varying vec2 vU, vL; varying float vAo, vHigh; flat varying float vKind, vHue, vSnow; flat varying vec2 vShow; varying float vTop; uniform sampler2D uLeaf, uBarkC, uBarkN; ${DOTS}`;
const SHOW = 'if (vShow.x < 1.0 || vShow.y > 0.0) { float n = dots(); if (n >= vShow.x || n < vShow.y) discard; }';
function vertex(s: THREE.WebGLProgramParametersWithUniforms, uniforms: Record<string, THREE.IUniform>): void {
  Object.assign(s.uniforms, uniforms);
  s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${VERTEX()}`).replace('#include <begin_vertex>', /* glsl */ `
    vShow = showTree();
    // What has no dots at all needs no work.
    vec3 transformed = vShow.x <= vShow.y ? vec3(0.0) : bendTree(thin(position));
    vU = uv; vL = aLight; vAo = aSurf.x; vHigh = position.y; vTop = normal.y; vSnow = aSway.w; vKind = aMat; vHue = fract(instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.73);`);
}

/** Puts points in such an order that the first few are always spread as widely as possible. So a tree with few twigs has the outline of the whole one. */
function spread(c: number[][]): number[] {
  const gap = new Float32Array(c.length).fill(Infinity);
  const order: number[] = [];
  let next = c.reduce((b, p, i) => (p[1] > c[b][1] ? i : b), 0);
  while (order.length < c.length) {
    order.push(next);
    gap[next] = -1;
    const [x, y, z] = c[next];
    let most = -1;
    for (let i = 0; i < c.length; i++) {
      if (gap[i] < 0) continue;
      gap[i] = Math.min(gap[i], (c[i][0] - x) ** 2 + (c[i][1] - y) ** 2 + (c[i][2] - z) ** 2);
      if (gap[i] > most) [most, next] = [gap[i], i];
    }
  }
  return order;
}

/** Gives every twig its turn to go, and makes a list of triangles for each distance. The points are shared by all of them. */
function levels(p: Piece): THREE.BufferGeometry[] {
  const { pos, mat, idx, n } = p;
  const lod = new Float32Array(n * 4);
  const turn = new Float32Array(n);
  const tubes: { a: number; rows: number; seg: number; /** 2 for the trunk, 1 for a bough. */ thick: number; w: number }[] = [];
  const leaves: { a: number; c: number[] }[] = [];
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const put = (i: number, c: number[], w: number): void => {
    lod.set([c[0], c[1], c[2], w], i * 4);
    turn[i] = w;
  };
  for (let t = 0; t < idx.length;) {
    const a = idx[t];
    if (mat[a] === LEAF) {
      const c = [0, 1, 2].map((k) => (pos[a * 3 + k] + pos[a * 3 + 3 + k]) / 2);
      leaves.push({ a, c });
      t += 6;
      continue;
    }
    if (mat[a] !== BARK) {
      t += 3;
      continue;
    }
    // One branch: rings of points, one after the other.
    const seg = idx[t + 2] - a - 2;
    let last = a;
    while (t < idx.length && idx[t] === last && mat[idx[t]] === BARK && idx[t + 2] - idx[t] - 2 === seg) {
      last += seg + 1;
      t += seg * 6;
    }
    // Only the thin ones go. Trunk and boughs stay. A pine has nothing between its trunk and the thin ones.
    const rows = (last - a) / (seg + 1) + 1;
    const thick = rows > 7 ? 2 : seg > 4 ? 1 : 0;
    const w = thick ? 0 : 0.1 + rnd() * 0.55;
    tubes.push({ a, rows, seg, thick, w });
    for (let q = 0; q < rows; q++) {
      const from = a + q * (seg + 1);
      const c = [0, 0, 0];
      for (let i = 0; i < seg; i++) for (let k = 0; k < 3; k++) c[k] += pos[(from + i) * 3 + k] / seg;
      for (let i = 0; i <= seg; i++) put(from + i, c, w);
    }
  }
  spread(leaves.map((l) => l.c)).forEach((k, i) => {
    for (let j = 0; j < 4; j++) put(leaves[k].a + j, leaves[k].c, 0.01 + (0.99 * (i + 0.5)) / leaves.length);
  });
  const whole = geometryOf(p);
  whole.setAttribute('aLod', new THREE.BufferAttribute(lod, 4));
  return STEPS.map((step, i) => {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(whole.attributes)) g.setAttribute(name, a);
    const list: number[] = [];
    // Nobody can see from further away how round a branch is, and all this wood is most of what a tree costs.
    for (let t = 0; t < idx.length; t += 3) if (turn[idx[t]] <= step && (!i || mat[idx[t]] !== BARK)) list.push(idx[t], idx[t + 1], idx[t + 2]);
    if (i) for (const { a, rows, seg, thick, w } of tubes) {
      if (w > step) continue;
      const [cols, high] = [[3, 3, 3, 3, 3], [4, 3, 3, 3, 3], [8, 6, 5, 4, 4]][thick].map((n) => Math.min(n, seg)).concat([[2, 2, 2, 2, 2], [5, 4, 3, 2, 2], [8, 7, 5, 4, 3]][thick]).filter((_, k) => k % 5 === Math.min(i, 5) - 1);
      const at = (row: number, col: number): number => a + Math.round((row / (high - 1)) * (rows - 1)) * (seg + 1) + Math.round((col / cols) * seg);
      for (let y = 0; y < high - 1; y++) for (let x = 0; x < cols; x++) list.push(at(y, x), at(y, x + 1), at(y + 1, x + 1), at(y, x), at(y + 1, x + 1), at(y + 1, x));
    }
    g.setIndex(list);
    return g;
  });
}
const shapes = new Map<TreeKind, THREE.BufferGeometry[]>();
const shapesOf = (kind: TreeKind): THREE.BufferGeometry[] => {
  let s = shapes.get(kind);
  if (!s) shapes.set(kind, (s = levels(modelOf('trees')[kind])));
  return s;
};

interface Standing extends Tree {
  matrix: THREE.Matrix4;
  /** Where it is drawn right now: which lists, and which place in each. */
  at: { set: Drawn; slot: number }[];
  /** How far the top is bent, as a slope, how fast that changes, and how much the leaves shake. */
  sway: [number, number];
  pace: [number, number];
  shake: number;
  gone: boolean;
  /** Where it lies, once somebody has knocked it over. */
  lies: THREE.Matrix4 | null;
}
/** How thick the trunk of each kind is, compared with an oak, and how high a stump is that is as thick as one. */
const THICK: Record<TreeKind, number> = { oak: 1, ash: 0.57, sapling: 0.25, pine: 0.7 };
export const STUMP = 0.55;
/** At most so many stumps are drawn. */
const STUMPS = 80;
/** The same two distances for every tree in a list: where it takes over, and where the next one does. */
const band = (n: number, from: number, to: number): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(new Float32Array(n * 2).map((_, i) => (i % 2 ? to : from)), 2);
interface Drawn { mesh: THREE.InstancedMesh; sway: THREE.InstancedBufferAttribute; light: THREE.InstancedBufferAttribute; count: number }

/**
 * Trees with real bark and thousands of leaves. Each one loses twigs bit by bit as the camera moves away, so it is the same
 * tree at any distance. Call `tick` once for every picture, and `shake` when somebody runs into one. `load.ts` has to have
 * loaded the land first.
 */
export class Trees {
  readonly group = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly eye = { value: new THREE.Vector3() };
  private readonly fine: { value: number };
  private readonly all: Standing[];
  private readonly live = new Set<Standing>();
  private readonly sets = new Map<TreeKind, Drawn[]>();
  private readonly materials: THREE.Material[];
  private wait = 0;
  private readonly look = new THREE.Vector3();
  private readonly spot = new THREE.Vector3();

  /**
   * `fine` is the distance in metres up to which a tree keeps all of its twigs, and `reach` is where the last trees are drawn.
   * `tint` is a colour that all leaves are multiplied with.
   */
  constructor(trees: Tree[], { fine = 24, reach = 700, tint = '#ffffff' }: { fine?: number; reach?: number; tint?: THREE.ColorRepresentation } = {}) {
    this.fine = { value: fine };
    this.reach = reach;
    const up = new THREE.Vector3(0, 1, 0);
    this.all = trees.map((t) => ({
      ...t, matrix: new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), new THREE.Quaternion().setFromAxisAngle(up, t.yaw), new THREE.Vector3(t.size, t.size, t.size)),
      at: [], sway: [0, 0], pace: [0, 0], shake: 0, gone: false, lies: null,
    }));
    const uniforms = {
      uTime: this.time, uEye: this.eye, uFine: this.fine, uReach: { value: reach }, uLeaf: { value: pictureOf('leaf') }, uBarkC: { value: pictureOf('bark_c') }, uBarkN: { value: pictureOf('bark_n') },
      uSun: { value: SUN_DIR }, uTint: { value: new THREE.Color(tint) },
    };
    const material = this.bark(uniforms);
    const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    depth.onBeforeCompile = (s) => {
      vertex(s, uniforms);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAGMENT}`).replace('#include <map_fragment>', `${SHOW} if (vKind > 20.5 && vKind < 21.5 && textureLod(uLeaf, vU, 1.5).a < 0.42) discard;`);
    };
    this.materials = [material, depth];
    for (const kind of new Set(trees.map((t) => t.kind))) {
      const most = this.all.filter((t) => t.kind === kind).length;
      this.sets.set(kind, shapesOf(kind).map((shape, i) => {
        // The points are shared with every other wood, but each has its own list of trees.
        const g = new THREE.BufferGeometry();
        for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a);
        g.setIndex(shape.index);
        const own = (name: string, size: number): THREE.InstancedBufferAttribute => {
          const a = new THREE.InstancedBufferAttribute(new Float32Array(most * size), size);
          a.setUsage(THREE.DynamicDrawUsage);
          g.setAttribute(name, a);
          return a;
        };
        const [sway, light] = [own('aSway', 4), own('aLight', 2)];
        g.setAttribute('aBand', band(most, starts(i, fine), starts(i + 1, fine)));
        const mesh = new THREE.InstancedMesh(g, material, most);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.customDepthMaterial = depth;
        mesh.name = kind;
        mesh.castShadow = i < (quality.fine ? 4 : 3);
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.count = 0;
        this.group.add(mesh);
        return { mesh, sway, light, count: 0 };
      }));
    }
  }
  private readonly reach: number;
  private stumps: Drawn | null = null;

  private bark(uniforms: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
    // The passes of film.ts read something else from the alpha, so soft edges are only for the plain picture.
    const soft = !quality.film;
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide, alphaToCoverage: soft });
    m.customProgramCacheKey = () => `tree${soft}`;
    m.onBeforeCompile = (s) => {
      vertex(s, uniforms);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform vec3 uSun, uTint; float gLeaf;\n${FRAGMENT}`)
        .replace('#include <color_fragment>', /* glsl */ `
          ${SHOW}
          gLeaf = step(20.5, vKind) * step(vKind, 21.5);
          if (gLeaf > 0.5) {
            vec4 t = texture2D(uLeaf, vU);
            // Small far-off leaves would wear away to nothing, so they get a little fatter instead.
            vec2 z = vU * vec2(1024.0, 512.0); float lod = max(0.0, 0.5 * log2(max(dot(dFdx(z), dFdx(z)), dot(dFdy(z), dFdy(z)))));
            // Needles stand close together, so they would grow into one solid sheet.
            float a = t.a * (1.0 + lod * (vU.x < 0.5 ? 0.28 : 0.05));
            ${soft ? 'a = clamp((a - 0.45) / max(fwidth(a), 0.0001) + 0.5, 0.0, 1.0); if (a < 0.05) discard; diffuseColor.a = a;' : 'if (a < 0.45) discard;'}
            vec3 c = t.rgb * t.rgb; c *= vU.x < 0.5 ? (vHue > 0.80 ? vec3(2.6, 0.80, 0.25) : mix(vec3(0.50, 0.95, 0.22), vec3(1.55, 1.20, 0.20), vHue)) : vec3(0.70, 1.15, 0.80);
            diffuseColor.rgb = c * (0.35 + 0.75 * vAo) * uTint;
            // Snow lies on the outside of the crown, and thickest along the middle of every twig.
            if (vSnow > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.66, 0.70), smoothstep(0.35, 0.85, vAo * 0.42 + vTop * 0.25 + 0.48 - abs(fract(vU.x * 2.0) - 0.5) * 1.1 + (vHue - 0.5) * 0.15) * 0.92);
          } else if (vKind > 21.5) diffuseColor.rgb = vec3(0.52, 0.36, 0.18) * (0.6 + 0.5 * vAo);
          else { vec3 c = texture2D(uBarkC, vU).rgb; diffuseColor.rgb = c * c * mix(vec3(1.15), vec3(0.75, 0.62, 0.50), vHue) * (0.55 + 0.45 * smoothstep(0.0, 0.5, vHigh)); }`)
        .replace('#include <normal_fragment_begin>', /* glsl */ `#include <normal_fragment_begin>
          // Leaves are lit as part of the whole crown, whichever way each one is turned.
          if (gLeaf > 0.5) normal = normalize(vNormal);
          else if (vKind < 20.5) {
            vec3 n = texture2D(uBarkN, vU).xyz * 2.0 - 1.0; vec3 q = -vViewPosition, dx = dFdx(q), dy = dFdy(q); vec2 a = dFdx(vU), b = dFdy(vU);
            vec3 T = normalize(dx * b.y - dy * a.y + 1e-6), B = normalize(-dx * b.x + dy * a.x + 1e-6); normal = normalize(normal + (T * n.x + B * n.y) * 0.8);
          }`)
        .replace('#include <emissivemap_fragment>', /* glsl */ `if (gLeaf > 0.5) {
          vec3 L = normalize((viewMatrix * vec4(uSun, 0.0)).xyz), V = normalize(vViewPosition); float through = pow(max(dot(-V, L), 0.0), 3.0) * 0.40 * ${Math.max(0.01, quality.leaves).toFixed(2)} + 0.06;
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.3, 1.25, 0.5) * through * vAo * vAo * 2.2 * vL.x;
        }`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= vL.x; reflectedLight.directSpecular *= vL.x; reflectedLight.indirectDiffuse *= vL.y; reflectedLight.indirectSpecular *= vL.y;');
    };
    return m;
  }

  /** `t` is the time in seconds, for the wind. */
  tick(t: number, dt: number, camera: THREE.Camera): void {
    this.time.value = t;
    const eye = this.eye.value.setFromMatrixPosition(camera.matrixWorld);
    const way = camera.getWorldDirection(new THREE.Vector3());
    this.wait -= dt;
    if (this.wait <= 0 || way.dot(this.look) < 0.985 || eye.distanceTo(this.spot) > STRIDE) this.sort(eye, way, camera);
    for (const tree of this.live) this.swing(tree, dt);
  }

  /** Puts every tree that may be in the picture into the list for its distance. */
  private sort(eye: THREE.Vector3, way: THREE.Vector3, camera: THREE.Camera): void {
    this.wait = 0.2;
    this.look.copy(way);
    this.spot.copy(eye);
    // The picture is seen until the next look, so a little more than fits into it is drawn.
    const wide = camera instanceof THREE.PerspectiveCamera ? Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2)) * Math.hypot(1, camera.aspect)) + 0.25 : Math.PI;
    const least = Math.cos(Math.min(Math.PI, wide));
    for (const list of this.sets.values()) for (const d of list) d.count = 0;
    for (const t of this.all) {
      t.at.length = 0;
      if (t.gone) continue;
      const [x, y, z] = [t.x - eye.x, t.y + 5 * t.size - eye.y, t.z - eye.z];
      const far = Math.hypot(x, z);
      if (far > this.reach) continue;
      // The crown is wide, so a tree counts from a point behind it.
      const back = 9 * t.size;
      if (far > ROUND) {
        const [a, b, c] = [x + way.x * back, y + way.y * back, z + way.z * back];
        if (a * way.x + b * way.y + c * way.z < least * Math.hypot(a, b, c)) continue;
      }
      this.sets.get(t.kind)!.forEach((set, i) => {
        if (far + SLACK < starts(i, this.fine.value) || far - SLACK > starts(i + 1, this.fine.value) * BLEND) return;
        const slot = set.count++;
        t.at.push({ set, slot });
        set.mesh.setMatrixAt(slot, t.lies ?? t.matrix);
        set.light.setXY(slot, ...(t.light ?? [1, 1]));
      });
      this.write(t);
    }
    for (const list of this.sets.values()) for (const d of list) {
      d.mesh.count = d.count;
      d.mesh.visible = d.count > 0;
      for (const a of [d.mesh.instanceMatrix, d.sway, d.light]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, d.count * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }

  private write(t: Standing): void {
    const [c, s] = [Math.cos(t.yaw), Math.sin(t.yaw)];
    for (const { set, slot } of t.at) set.sway.setXYZW(slot, c * t.sway[0] - s * t.sway[1], s * t.sway[0] + c * t.sway[1], t.shake, t.snow ? 1 : 0);
  }

  /** A trunk that was hit swings back and forth, and slowly comes to rest. */
  private swing(t: Standing, dt: number): void {
    dt = Math.min(dt, 0.05);
    const spring = 60 / t.size;
    for (const k of [0, 1] as const) {
      t.pace[k] -= (t.sway[k] * spring + t.pace[k] * 1.7) * dt;
      t.sway[k] += t.pace[k] * dt;
    }
    t.shake = Math.max(0, t.shake - dt * (0.25 + t.shake * 1.3));
    if (t.shake < 0.002 && Math.hypot(...t.sway) < 0.0006 && Math.hypot(...t.pace) < 0.004) {
      t.sway = [0, 0];
      t.pace = [0, 0];
      this.live.delete(t);
    }
    this.write(t);
    for (const { set } of t.at) set.sway.needsUpdate = true;
  }

  /** Somebody has hit the tree nearest to this place, `hard` m/s fast and in the direction (dx, dz). It answers which tree that was. */
  shake(x: number, z: number, dx: number, dz: number, hard: number): Tree | null {
    let best: Standing | null = null;
    let near = 1.6;
    for (const t of this.all) {
      const d = Math.hypot(t.x - x, t.z - z);
      if (!t.gone && d < near) [best, near] = [t, d];
    }
    if (!best) return null;
    const l = Math.hypot(dx, dz) || 1;
    const much = Math.min(1, hard / 22);
    best.pace[0] += (dx / l) * much * 0.5;
    best.pace[1] += (dz / l) * much * 0.5;
    best.shake = Math.min(1.4, best.shake + much * 1.3);
    this.live.add(best);
    return best;
  }

  /** Takes a tree away, or puts it back. The number is its place in the list that this began with. */
  hide(i: number, gone = true): void {
    this.all[i].gone = gone;
    this.wait = 0;
  }

  /** Lays a tree somewhere else, or puts it back with null. The number is its place in the list that this began with. */
  lay(i: number, m: THREE.Matrix4 | null): void {
    const t = this.all[i];
    const was = t.lies;
    t.lies = m;
    if (!was !== !m) {
      this.cut();
      this.wait = 0;
    }
    for (const { set, slot } of t.at) {
      set.mesh.setMatrixAt(slot, m ?? t.matrix);
      set.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  /** Lets the leaves of one tree tremble. */
  rustle(i: number, much: number): void {
    const t = this.all[i];
    t.shake = Math.min(1.4, t.shake + much);
    this.live.add(t);
  }
  /** Draws a stump where each fallen tree stood. */
  private cut(): void {
    this.stumps ??= this.stubs();
    const { mesh, light } = this.stumps;
    let n = 0;
    for (const t of this.all) {
      if (!t.lies || n >= STUMPS) continue;
      const wide = t.size * THICK[t.kind];
      const high = t.size * (0.5 + THICK[t.kind] * 0.5);
      mesh.setMatrixAt(n, new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.yaw), new THREE.Vector3(wide, high, wide)));
      light.setXY(n++, ...(t.light ?? [1, 1]));
    }
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = light.needsUpdate = true;
  }
  private stubs(): Drawn {
    const g = geometryOf(modelOf('trees').stump);
    // All of a stump is always there, and no wind moves it.
    g.setAttribute('aLod', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4), 4));
    const [sway, light] = [4, 2].map((n) => new THREE.InstancedBufferAttribute(new Float32Array(STUMPS * n), n));
    g.setAttribute('aSway', sway);
    g.setAttribute('aLight', light);
    g.setAttribute('aBand', band(STUMPS, -1, 1e9));
    const mesh = new THREE.InstancedMesh(g, this.materials[0], STUMPS);
    mesh.customDepthMaterial = this.materials[1];
    mesh.name = 'stump';
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return { mesh, sway, light, count: 0 };
  }

  dispose(): void {
    this.stumps?.mesh.dispose();
    this.stumps?.mesh.geometry.dispose();
    for (const list of this.sets.values()) for (const d of list) {
      d.mesh.dispose();
      // Only what belongs to this wood goes. The points of the trees are kept for the next one.
      d.mesh.geometry.deleteAttribute('position');
      for (const name of Object.keys(d.mesh.geometry.attributes)) if (!['aSway', 'aLight', 'aBand'].includes(name)) d.mesh.geometry.deleteAttribute(name);
      d.mesh.geometry.setIndex(null);
      d.mesh.geometry.dispose();
    }
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}
