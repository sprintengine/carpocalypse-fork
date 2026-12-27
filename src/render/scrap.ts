import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOX, CAR, FOOT, isPile, PILES } from '../sim/maps/scraps';
import { noise, rng } from '../sim/noise';
import type { Prop, PropKind } from '../sim/props';
import { Kit, mat, type XYZ } from './kit';
import { plain } from './plants';
import { rockGlsl, type Shade, shadeWith } from './rock';

/** What a corner of a shape is made of. Paint takes the colour of its own copy, and rubber and glass do not rust. */
export const SKIN = { black: -1, bare: 0, paint: 1, ribs: 2, stripes: 3 } as const;
export type Skin = keyof typeof SKIN;

/**
 * Everything in the city is made of this: painted metal that rusts. It draws what would cost too many corners, which is
 * the ribs and the doors of the containers, the warning stripes, and where the rust has run down.
 */
export function scrapMaterial(dirt = 'vec3(0.62, 0.35, 0.16)'): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 });
  m.customProgramCacheKey = () => `scrap${dirt}`;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSkin; varying float vSkin; varying vec3 vP, vW, vN, vTint; varying vec2 vL;\n#ifdef USE_INSTANCING\nattribute vec2 aLight; attribute vec3 aTint;\n#endif')
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vSkin = aSkin; vP = position; vL = vec2(1.0); vTint = vec3(1.0);
        vec4 wp = vec4(transformed, 1.0); vN = objectNormal;
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp; vN = mat3(instanceMatrix) * vN; vL = aLight; vTint = aTint;
        #endif
        vW = (modelMatrix * wp).xyz; vN = mat3(modelMatrix) * vN;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vSkin; varying vec3 vP, vW, vN, vTint; varying vec2 vL;\n${rockGlsl()}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec3 wn = normalize(vN);
        float far = length(vViewPosition), painted = step(0.5, vSkin), side = step(abs(wn.x), abs(wn.z)), top = smoothstep(0.55, 0.85, wn.y);
        diffuseColor.rgb *= mix(vec3(1.0), vTint, painted * (1.0 - step(2.5, vSkin)));
        vec2 wall = mix(mix(vW.zy, vW.xy, side), vW.xz, top);
        float hgt = 0.0;
        if (vSkin > 1.5 && vSkin < 2.5) {
          // The long sides and the roof have ribs all the way. The ends are doors, with bars.
          bool end = abs(vP.z) > ${(BOX.long - 0.02).toFixed(2)};
          float at = end ? vP.x * 1.55 + 0.5 : vP.z * 2.2, up = fract(vP.y / ${BOX.high.toFixed(2)});
          float wave = fract(at), fade = (1.0 - smoothstep(0.18, 0.5, fwidth(at))) * (1.0 - top * 0.7);
          float rib = smoothstep(0.0, 0.22, wave) * (1.0 - smoothstep(0.5, 0.72, wave));
          float rim = max(end ? smoothstep(${(BOX.wide - 0.16).toFixed(2)}, ${(BOX.wide - 0.12).toFixed(2)}, abs(vP.x)) : smoothstep(${(BOX.long - 0.22).toFixed(2)}, ${(BOX.long - 0.16).toFixed(2)}, abs(vP.z)), top > 0.5 ? 0.0 : max(step(up, 0.055), step(0.945, up)));
          diffuseColor.rgb *= mix(1.0, mix(0.74, 1.05, rib), fade * (1.0 - rim)) * mix(1.0, 0.82, rim);
          if (end) diffuseColor.rgb *= 1.0 - 0.55 * (1.0 - smoothstep(0.03, 0.05, abs(abs(vP.x) - 0.45))) * (1.0 - rim) - 0.6 * (1.0 - smoothstep(0.015, 0.035, abs(vP.x)));
          // The roof stays flat, because its ribs would sparkle when people see it from the side.
          hgt = rib * 0.05 * fade * (1.0 - rim) * (1.0 - top);
        }
        if (vSkin > 2.5) diffuseColor.rgb = mix(vec3(0.02, 0.018, 0.016), vec3(0.80, 0.42, 0.02), smoothstep(0.47, 0.53, abs(fract((wall.x + wall.y) * 0.42) - 0.5) * 2.0));
        // Rust starts in patches and at the bottom, and runs down from there in long streaks.
        float big = fb(wall * 0.55 + vW.xz * 0.11), fine = fb(wall * 2.3), run = fb(vec2(wall.x * 2.6, wall.y * 0.22));
        float rust = smoothstep(0.50, 0.66, big * 0.55 + fine * 0.2 + run * 0.32 - 0.02 + (1.0 - painted) * 0.10) * step(-0.5, vSkin);
        vec3 red = mix(vec3(0.10, 0.026, 0.010), vec3(0.42, 0.125, 0.030), fine * 0.6 + big * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.80 + 0.4 * fine), red, rust * 0.88);
        // Sand, or whatever else there is, lies on everything flat.
        diffuseColor.rgb = mix(diffuseColor.rgb, ${dirt}, top * smoothstep(0.34, 0.62, fb(vW.xz * 0.5)) * 0.62);
        hgt += fine * 0.012;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.52, 0.95, max(rust, top * 0.8));')
      .replace('#include <normal_fragment_maps>', 'normal = dent(-vViewPosition, normal, hgt, 0.9);');
    shadeWith(s);
  };
  return m;
}

/** Gives a shape what the material reads. Colours may differ from corner to corner already. */
export function made(geo: THREE.BufferGeometry, skin: Skin = 'bare', colour = '#ffffff'): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  if (!g.attributes.color) {
    const c = new THREE.Color(colour);
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  }
  g.setAttribute('aSkin', new THREE.BufferAttribute(new Float32Array(n).fill(SKIN[skin]), 1));
  g.deleteAttribute('uv');
  return g;
}
/** A block without the side that it lies on, because nobody sees that. */
function slab(size: XYZ, at: XYZ, skin: Skin, colour?: string, cuts: XYZ = [1, 1, 1], rot?: XYZ): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(...size, ...cuts);
  const from = g.groups[3];
  g.setIndex([...g.index!.array].filter((_, i) => i < from.start || i >= from.start + from.count));
  return made(g.toNonIndexed().applyMatrix4(mat(at, rot)), skin, colour);
}

/** A car after the press: a bent slab, with what is left of its roof, its windows and its wheels. */
export function car(phone: boolean): THREE.BufferGeometry {
  const [w, l, h] = [CAR.wide * 2, CAR.long * 2, CAR.high];
  const body = slab([w, h * 0.74, l], [0, h * 0.37, 0], 'paint', '#ffffff', phone ? [1, 1, 3] : [2, 1, 5]);
  const roof = slab([w * 0.84, h * 0.38, l * 0.52], [0.03, h * 0.86, -0.18], 'paint', '#e8e8e8', phone ? [1, 1, 1] : [2, 1, 2]);
  for (const g of [body, roof]) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      // The same corner always moves the same way, so that the sheets stay joined.
      const [a, b] = [noise(x * 2.1 + 7, z * 1.7 + y), noise(z * 2.3 + 31, x * 1.9 - y * 2)];
      const end = Math.abs(z) > l * 0.45 ? 0.86 : 1;
      p.setXYZ(i, x * end + a * 0.12, y > 0.05 ? y + b * 0.13 : y, z + a * 0.10);
    }
    g.computeVertexNormals();
  }
  const out = [body, roof];
  // The dark band of the windows, and the ends of the bumpers.
  for (const x of [-1, 1]) out.push(slab([0.05, h * 0.26, l * 0.42], [x * w * 0.43, h * 0.86, -0.18], 'black', '#0d0d10'));
  for (const z of [-1.32, 1.35]) out.push(slab([w * 1.05, h * 0.62, 0.74], [0, h * 0.24, z], 'black', '#141315'));
  if (!phone) for (const z of [-1, 1]) out.push(slab([w * 0.92, 0.15, 0.12], [0, h * 0.32, z * (l / 2 + 0.02)], 'bare', '#8b8a86'));
  return mergeGeometries(out);
}
/** The car on top of a pile, which nothing has pressed flat yet, so that people see what the pile is made of. */
function wreck(phone: boolean): THREE.BufferGeometry {
  const { wide: w, long: l } = CAR;
  // A side view, pulled out sideways: the height at some places from the tail to the nose, for the body and for the cabin.
  const loft = (rows: [z: number, low: number, high: number, half: number][], skin: Skin, colour: string): THREE.BufferGeometry => {
    const pos: number[] = [];
    const quad = (...c: XYZ[]): void => [0, 1, 2, 0, 2, 3].forEach((i) => pos.push(...c[i]));
    rows.forEach(([z, y0, y1, x], i) => {
      const next = rows[i + 1];
      if (i === 0) quad([x, y0, z], [-x, y0, z], [-x, y1, z], [x, y1, z]);
      if (!next) return quad([-x, y0, z], [x, y0, z], [x, y1, z], [-x, y1, z]);
      const [z2, a0, a1, x2] = next;
      quad([-x, y1, z], [-x2, a1, z2], [x2, a1, z2], [x, y1, z]);
      quad([x, y0, z], [x, y1, z], [x2, a1, z2], [x2, a0, z2]);
      quad([-x, y0, z], [-x2, a0, z2], [-x2, a1, z2], [-x, y1, z]);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return made(g, skin, colour);
  };
  const out = [
    loft([[-l, 0.22, 0.62, w * 0.86], [-l * 0.9, 0.16, 0.74, w * 0.97], [-l * 0.3, 0.16, 0.76, w], [l * 0.35, 0.16, 0.72, w], [l * 0.92, 0.18, 0.60, w * 0.95], [l, 0.24, 0.50, w * 0.84]], 'paint', '#ffffff'),
    loft([[-l * 0.72, 0.72, 0.76, w * 0.84], [-l * 0.44, 0.72, 1.12, w * 0.74], [l * 0.12, 0.70, 1.10, w * 0.74], [l * 0.42, 0.70, 0.74, w * 0.84]], 'black', '#14161b'),
    slab([w * 1.44, 0.09, l * 0.6], [0, 1.14, -l * 0.16], 'paint', '#f4f4f4'),
  ];
  for (const x of [-1, 1]) for (const z of [-0.6, 0.62]) {
    const wheel = new THREE.CylinderGeometry(0.33, 0.33, 0.2, phone ? 7 : 12).rotateZ(Math.PI / 2).translate(x * w * 0.93, 0.26, z * l);
    out.push(made(wheel, 'black', '#171618'));
  }
  return mergeGeometries(out);
}
const container = (): THREE.BufferGeometry => slab([BOX.wide * 2, BOX.high, BOX.long * 2], [0, BOX.high / 2, 0], 'ribs');

/** The colours that paint had before the sun got to it. */
const PAINT = ['#c9862a', '#2f8f8a', '#b24a22', '#d8b25c', '#8a3a20', '#c7bda6', '#3f7f86', '#a85c2a'].map((c) => new THREE.Color(c));

/** Places copies of one shape in batches, each of which covers one patch of land, so that whatever is out of view costs nothing. */
interface Copy { m: THREE.Matrix4; tint: THREE.Color; light: [sun: number, sky: number] }
function batches(shape: THREE.BufferGeometry, material: THREE.Material, copies: Copy[], patch: number): THREE.InstancedMesh[] {
  const parts = new Map<string, Copy[]>();
  for (const c of copies) {
    const key = `${Math.floor(c.m.elements[12] / patch)}|${Math.floor(c.m.elements[14] / patch)}`;
    parts.get(key)?.push(c) ?? parts.set(key, [c]);
  }
  return [...parts.values()].map((list) => {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a);
    g.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(({ tint }) => tint.toArray())), 3));
    g.setAttribute('aLight', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((c) => c.light)), 2));
    const mesh = new THREE.InstancedMesh(g, material, list.length);
    list.forEach((c, i) => mesh.setMatrixAt(i, c.m));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  });
}

/** All the piles of cars and containers. Every car lies a little askew, and has a colour of its own. */
export function buildPiles(props: Prop[], shade: Shade, material: THREE.Material, phone: boolean): THREE.InstancedMesh[] {
  const r = rng(63);
  const [cars, whole, boxes]: Copy[][] = [[], [], []];
  const [spot, turn, one] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)];
  for (const p of props) {
    if (!isPile(p.kind)) continue;
    const box = p.kind.startsWith('box');
    const size = box ? BOX : CAR;
    const count = PILES[p.kind];
    const at = (dx: number, y: number, dz: number, yaw: number, tilt = 0): THREE.Matrix4 => new THREE.Matrix4().compose(
      spot.set(p.x + dx, p.y + y, p.z + dz), turn.setFromEuler(new THREE.Euler(tilt, p.yaw + yaw, tilt * 0.6, 'YXZ')), one);
    // More of them lie below, dug into the heap, because one side of the pile is lower than the other.
    for (let i = -Math.ceil(FOOT / size.high); i < count; i++) {
      const loose = box ? (i ? 0.05 : 0) : 0.13;
      const y = i * size.high;
      const high = p.y + y + size.high;
      (box ? boxes : i === count - 1 ? whole : cars).push({
        m: at((r() - 0.5) * loose * 3, y, (r() - 0.5) * loose * 3, (r() - 0.5) * loose * 2, box ? 0 : (r() - 0.5) * 0.05),
        tint: PAINT[Math.floor(r() * PAINT.length)].clone().multiplyScalar(0.75 + r() * 0.4),
        light: [shade.sun(p.x, high, p.z), shade.sky(p.x, high - size.high / 2, p.z) * Math.min(1, 0.55 + 0.45 * (Math.max(0, i + 1) / count))],
      });
    }
  }
  const patch = phone ? 220 : 160;
  return [...batches(car(phone), material, cars, patch), ...batches(wreck(phone), material, whole, patch), ...batches(container(), material, boxes, patch)];
}

/** The things that fly to pieces: tyres at the edge of the road, heaps of tyres, and drums. */
export function scrapGeometry(kind: PropKind, _: number, phone: boolean): THREE.BufferGeometry {
  const k = new Kit();
  const round = phone ? 9 : 14;
  /** A tyre, seen as four slanted rings. */
  const tyre = (m: THREE.Matrix4, colour: string, R = 0.62, half = 0.17): void => {
    const lathe = new THREE.LatheGeometry([[R * 0.55, -half], [R * 0.9, -half], [R, half * -0.45], [R, half * 0.45], [R * 0.9, half], [R * 0.55, half]].map(([x, y]) => new THREE.Vector2(x, y)), round);
    k.add(lathe, colour, 'matte', m);
  };
  if (kind === 'tyre') tyre(mat([0, 0.08, 0], [0, 0, Math.PI / 2]), '#f0e2c0', 0.72, 0.2);
  else if (kind === 'tyres') {
    const r = rng(9);
    for (const [x, z, n] of [[0, 0, 3], [1.15, 0.5, 2], [0.2, 1.25, 1]]) for (let i = 0; i < n; i++) tyre(mat([x + (r() - 0.5) * 0.16, 0.17 + i * 0.34, z + (r() - 0.5) * 0.16]), ['#2b2827', '#35302d', '#241f1e'][i]);
  } else if (kind === 'drums') {
    for (const [x, z, colour] of [[0, 0, '#c4641c'], [0.95, 0.25, '#2f7f7a'], [0.35, 0.95, '#d0a03a']] as const) {
      k.cyl(0.42, 1.2, [x, 0.6, z], colour, 'matte', [0, 0, 0], round);
      if (!phone) for (const y of [0.4, 0.8]) k.cyl(0.445, 0.06, [x, y, z], '#3a2a20', 'matte', [0, 0, 0], round);
    }
  }
  return mergeGeometries(k.build().children.map((m) => plain((m as THREE.Mesh).geometry)));
}
/** A bar between two points. */
export function bar(a: XYZ, b: XYZ, wide: number, colour: string): THREE.BufferGeometry {
  const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const way = to.clone().sub(from);
  const m = new THREE.Matrix4().compose(from.clone().addScaledVector(way, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize()), new THREE.Vector3(1, 1, 1));
  return made(new THREE.BoxGeometry(wide, way.length(), wide).applyMatrix4(m), 'paint', colour);
}
