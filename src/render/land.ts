import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noise, rng } from '../sim/noise';
import { BOOST, buildBoosts, isDouble } from '../sim/boosts';
import type { Cliff } from '../sim/cliffs';
import { landmarks, type Prop, type PropKind } from '../sim/props';
import { WATER_Y, type Track } from '../sim/track';
import type { V3 } from '../sim/vec';
import { dome, ORDER, GREY } from './dome';
import { Kit } from './kit';
import { holed } from './plunge';
import { blades, fadeAt, grassy, plantGeometry, plantMaterial } from './plants';
import { LAYER, quality, wetness } from './surface';
import { boulderGeometry, cliffGeometry, mesaGeometry, noiseTile, rockGlsl, rockMaterial, Shade, shadeWith, type Stone, SUN_DIR, withLight } from './rock';

/** The colours of the ground. Two of them are the darkest and the lightest that a kind gets, as red, green and blue. */
export interface Soil {
  grass: [string, string];
  dirt: [string, string];
  /** The loose ridges between the wheel lines. */
  loose: string;
  mud: [string, string];
  pool: string;
  shore: string;
  /** How much of the mud is under water. */
  wet: number;
  /** How bright the rock is, and how far plants grow over it, from 0 to 1. */
  stone: string;
  moss: number;
  /** Other masks than those of the track. */
  masks?: Float32Array;
}
const SOIL: Soil = {
  grass: ['0.25,0.47,0.07', '0.55,0.70,0.13'], dirt: ['0.80,0.44,0.21', '0.97,0.65,0.37'], loose: '1.0,0.74,0.46', mud: ['0.27,0.13,0.06', '0.50,0.27,0.13'],
  pool: '0.17,0.13,0.10', shore: '0.80,0.60,0.36', wet: 0, stone: '1.0', moss: 0,
};

/** The ground. It is drawn from the same heights that the physics uses, so wheels touch what you see. */
export function buildGround(track: Track, shade: Shade, soil = SOIL): THREE.Group {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  mat.customProgramCacheKey = () => `ground${soil.grass}${soil.wet}`;
  const masks = soil.masks ?? track.masks;
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying float vA; varying vec4 vMask; varying vec3 vW; varying vec3 vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aMask; vL = aLight; vA = aAcross; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vA; varying vec2 vL; varying vec4 vMask; varying vec3 vW; varying vec3 vN;\n${rockGlsl(true)}`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz;
        float n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.045);
        vec3 sand = mix(vec3(0.80,0.31,0.11), vec3(0.96,0.52,0.22), n1*0.6 + big*0.5);
        vec3 grass = mix(vec3(${soil.grass[0]}), vec3(${soil.grass[1]}), n2*0.55 + big*0.5);
        // Bare rock on anything steep.
        vec3 up = normalize(vN);
        measure(vW, up);
        float r = smoothstep(0.2, 0.34, 1.0 - up.y + (n2 - 0.5) * 0.12);
        float shore = vMask.w * (1.0 - r);
        float mud = smoothstep(0.35, 0.65, vMask.y + (n1 - 0.5) * 0.35);

        // The close-up textures. Where two kinds of ground meet, the higher parts of one stick out through the other.
        float green = vMask.z + (n1 - 0.5) * 0.55 + (n2 - 0.5) * 0.25, worn = vMask.x + (n1 - 0.5) * 0.4;
        // How high they stick out moves the edges by 0.11 and 0.125 at the most.
        bool open = mud < 1.0 && (r > 0.0 || worn < 0.685);
        vec3 hGrass, hSand, hRoad;
        vec4 dGrass = surface(${LAYER.grass}.0, p * 0.42, open && green > 0.35, hGrass), dSand = surface(${LAYER.sand}.0, p * 0.17, shore > 0.0 || (open && green < 0.69), hSand), dRoad = surface(${LAYER.earth}.0, p * 0.3, mud > 0.0 || worn > 0.275, hRoad);
        float g = smoothstep(0.46, 0.58, green + (dGrass.x - 0.5) * 0.22);
        float road = smoothstep(0.4, 0.56, worn + (dRoad.x - 0.5) * 0.25);
        sand *= (1.0 + dSand.w * 0.85) * hSand;
        grass *= (1.0 + dGrass.w * 1.1) * hGrass;
        vec3 col = mix(sand, grass, g * 0.93);

        float hgt = 0.0;
        vec3 bend = vec3(0.0), rock = vec3(0.0);
        if (r + fwidth(r) > 0.0) rock = rockFace(rockColour(vW, up, hgt), vW, up, length(vViewPosition), bend) * vec3(${soil.stone});
        ${soil.moss ? `rock = mix(rock, grass * 0.85, ${soil.moss.toFixed(2)} * smoothstep(0.45, 0.62, fb(vec2(p.x + p.y, vW.y * 0.4) * 0.3) * 0.6 + n2 * 0.25 + up.y * 0.35));` : ''}
        col = mix(col, rock, r);

        // Packed dirt road, with two darker worn lines and loose edges.
        vec3 dirt = mix(vec3(${soil.dirt[0]}), vec3(${soil.dirt[1]}), n1 * 0.7 + n2 * 0.3);
        // Worn wheel lines, which wander a little, and a ridge of loose dirt between them.
        float wob = (fb(p * 0.07) - 0.5) * 2.6;
        float ruts = 0.0;
        for (int i = 0; i < 4; i++) { float c = 0.9 + float(i) * 2.15; ruts = max(ruts, 1.0 - smoothstep(0.22, 0.72, abs(abs(vA + wob * 0.5) - c))); }
        // Dust has settled between the stones, and wheels have packed it hard.
        float dusty = clamp(0.35 + ruts * 0.45 + (n2 - 0.5) * 1.2, 0.0, 0.6);
        dirt *= mix((1.0 + dRoad.w * 0.95) * mix(vec3(1.0), hRoad, 0.6), vec3(1.0 + dRoad.w * 0.4), dusty);
        float tread = 0.72 + 0.28 * step(0.45, vn(p * 6.5));
        dirt = mix(dirt, dirt * vec3(0.70,0.60,0.52), ruts * tread * (0.45 + 0.55 * n1));
        dirt = mix(dirt, vec3(${soil.loose}), (1.0 - ruts) * smoothstep(0.62, 0.8, n2) * 0.5);
        col = mix(col, dirt, road * (1.0 - r * 0.6));
        vec3 mudc = mix(vec3(${soil.mud[0]}), vec3(${soil.mud[1]}), n2) * (1.0 - ruts * 0.35) * (1.0 + dRoad.w * 0.9) * hRoad;
        // Water fills the low parts of the mud, and stones stick out at its edge. The mud around it is dark and wet.
        float pool = fb(p * 0.16 + 4.0) - (dRoad.x - 0.4) * 0.05 + ${soil.wet.toFixed(3)} * (0.35 + ruts);
        float puddle = mud * smoothstep(0.605, 0.625, pool);
        mudc *= 1.0 - 0.4 * smoothstep(0.53, 0.6, pool);
        col = mix(col, mudc, mud);
        col = mix(col, vec3(${soil.pool}), puddle);

        // Wet sand beside the river, and a pale river bed below it.
        col = mix(col, vec3(${soil.shore}) * (1.0 + dSand.w * 0.8) * hSand, shore * 0.85);
        float damp = shore * (1.0 - smoothstep(0.1, 0.65, vW.y - ${WATER_Y.toFixed(2)} + (n1 - 0.5) * 0.5));
        col *= 1.0 - damp * 0.32;
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.45));
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.55, max(mud, damp * 0.8)); roughnessFactor = mix(roughnessFactor, 0.04, puddle);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        // Slopes in the world. They fade out far away, where they would only flicker.
        float close = 1.0 - smoothstep(70.0, 220.0, length(vViewPosition));
        vec2 tilt = mix(mix(dSand.yz * 0.8, dGrass.yz * 1.0, g), dRoad.yz * 0.95, max(road, mud));
        vec3 wn = mix(vec3(tilt.x, 0.0, tilt.y), bend * 0.9, r) * close * (1.0 - puddle);
        normal = normalize(normal + (viewMatrix * vec4(wn, 0.0)).xyz);
        normal = normalize(mix(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, puddle * 0.9));
        normal = dent(-vViewPosition, normal, hgt, r * 0.4);
      `)
      // Still water mirrors far more than dirt does. Seen from low down it already mirrors nearly everything.
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nradiance *= 1.0 + puddle * 6.0 * saturate(dot(geometryNormal, geometryViewDir));');
    wetness(s, 'puddle');
    shadeWith(s);
  };
  const group = new THREE.Group();
  const C = 58;
  const at = (ix: number, iz: number): number => track.heights[ix * (track.world.nz + 1) + iz];
  for (let cx = 0; cx < track.world.nx; cx += C) {
    for (let cz = 0; cz < track.world.nz; cz += C) {
      const w = Math.min(C, track.world.nx - cx);
      const h = Math.min(C, track.world.nz - cz);
      const pos: number[] = [];
      const nor: number[] = [];
      const mask: number[] = [];
      const across: number[] = [];
      const light: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i <= w; i++) {
        for (let j = 0; j <= h; j++) {
          const ix = cx + i;
          const iz = cz + j;
          pos.push(ix * track.world.cell - track.world.halfX, at(ix, iz), iz * track.world.cell - track.world.halfZ);
          const hx = at(Math.min(track.world.nx, ix + 1), iz) - at(Math.max(0, ix - 1), iz);
          const hz = at(ix, Math.min(track.world.nz, iz + 1)) - at(ix, Math.max(0, iz - 1));
          const l = Math.hypot(hx, 4, hz);
          nor.push(-hx / l, 4 / l, -hz / l);
          const k = (ix * (track.world.nz + 1) + iz) * 4;
          mask.push(masks[k], masks[k + 1], masks[k + 2], masks[k + 3]);
          across.push(track.across[k / 4]);
          const [x, y, z] = pos.slice(-3);
          light.push(shade.sun(x, y + 0.5, z), shade.sky(x, y, z));
          if (i < w && j < h) {
            const a = i * (h + 1) + j;
            const b = a + h + 1;
            // This is the same diagonal that the physics uses for each square.
            idx.push(a, a + 1, b, b, a + 1, b + 1);
          }
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('aMask', new THREE.Float32BufferAttribute(mask, 4));
      geo.setAttribute('aLight', new THREE.Float32BufferAttribute(light, 2));
      geo.setAttribute('aAcross', new THREE.Float32BufferAttribute(across, 1));
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.renderOrder = ORDER.ground;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
  return group;
}

/** A ring of far-off things in six slices, so that the slices behind the camera cost nothing. */
function ring(parts: THREE.BufferGeometry[], mat: THREE.Material): THREE.Group {
  const slices = new Map<number, THREE.BufferGeometry[]>();
  const c = new THREE.Vector3();
  for (const g of parts) {
    g.computeBoundingBox();
    g.boundingBox!.getCenter(c);
    const k = Math.floor((Math.atan2(c.z, c.x) / (Math.PI * 2) + 0.5) * 5.999);
    slices.get(k)?.push(g) ?? slices.set(k, [g]);
  }
  const all = new THREE.Group();
  for (const some of slices.values()) all.add(new THREE.Mesh(mergeGeometries(some), mat));
  return all;
}

/** Clouds made of white lumps. */
function buildClouds(r: () => number): THREE.Group {
  const puffs: THREE.BufferGeometry[] = [];
  // The triangles of a lump share their corners, so that it is round and costs a sixth of the work.
  const ball = mergeVertices(new THREE.IcosahedronGeometry(1, 3).deleteAttribute('uv').deleteAttribute('normal'));
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + r() * 0.2;
    const d = 850 + r() * 350;
    const base = 170 + r() * 230;
    const size = 24 + r() * 34;
    // A row of lumps makes one flat base, and two towers rise from it.
    const towers = [-0.42 + r() * 0.2, 0.2 + r() * 0.25].map((t) => ({ t, high: 0.45 + r() * 0.55 }));
    for (let k = 0; k < 13; k++) {
      const row = k < 5;
      const w = towers[k % 2];
      const up = row ? 0 : (1 + Math.floor((k - 5) / 2)) / 4;
      const t = row ? (k / 4) * 1.7 - 0.85 + (r() - 0.5) * 0.2 : w.t + (r() - 0.5) * 0.5 * (1.2 - up);
      const s = size * (row ? 0.95 - Math.abs(t) * 0.5 : (1 - up * 0.42) * (0.72 + r() * 0.3));
      const g = ball.clone().scale(s * 1.15, s * 0.85, s);
      const p = g.attributes.position;
      const lift = up * size * 1.45 * w.high;
      for (let v = 0; v < p.count; v++) {
        const [x, y, z] = [p.getX(v), p.getY(v), p.getZ(v)];
        const lump = 1 + noise(x / 9 + k * 7 + i, y / 9 + z / 11) * 0.16;
        // Everything below the base is pressed flat.
        const h = y * lump + lift;
        p.setXYZ(v, x * lump, h < 0 ? h * 0.22 : h, z * lump);
      }
      g.computeVertexNormals();
      puffs.push(g.translate(Math.cos(a) * d - Math.sin(a) * t * size * 2.1, base, Math.sin(a) * d + Math.cos(a) * t * size * 2.1));
    }
  }
  return ring(
    puffs,
    new THREE.ShaderMaterial({
      uniforms: { uSun: { value: SUN_DIR }, uTile: { value: noiseTile() }, uGrey: GREY },
      vertexShader: 'varying vec3 vN, vP; void main(){ vN = normal; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `varying vec3 vN, vP; uniform vec3 uSun; uniform sampler2D uTile; uniform float uGrey;
        void main(){
          // Noise breaks up the round lumps, and the sun comes through where they are thin.
          vec2 p = vec2(atan(vP.z, vP.x) * 900.0, vP.y);
          float a = texture2D(uTile, p * 0.0022).r, b = texture2D(uTile, p * 0.0075 + 0.3).r;
          vec3 n = normalize(normalize(vN) + vec3(a - 0.5, (b - 0.5) * 1.4, a - b) * 0.9);
          float l = smoothstep(-0.75, 0.85, dot(n, uSun) * 0.75 + n.y * 0.45);
          vec3 d = normalize(vP);
          float glow = pow(max(dot(d, uSun), 0.0), 6.0);
          vec3 c = mix(vec3(0.42,0.56,0.76), vec3(0.86,0.91,0.98), smoothstep(0.0, 0.55, l));
          c = mix(c, vec3(1.0,0.985,0.95), smoothstep(0.45, 1.0, l)) + vec3(1.0,0.75,0.4) * glow * 0.25;
          // Low clouds are far away, so the haze takes them.
          c = mix(vec3(0.66,0.84,0.95), c, smoothstep(0.08, 0.30, d.y) * 0.45 + 0.55);
          c = mix(c, vec3(0.17,0.21,0.25) * (0.75 + 0.45 * l), uGrey);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
}

/** Blue sky, puffy clouds and far-off mesas, so that the canyon does not end at its walls. */
export function buildSky(mesa = true, track?: Track): THREE.Group {
  const g = new THREE.Group();
  g.add(dome(/* glsl */ `
    varying vec3 vD; uniform vec3 uSun; uniform sampler2D uTile;
    // How thick the clouds are at a place on a flat ceiling far above.
    float cloud(vec2 p){
      vec2 q = p + (vec2(texture2D(uTile, p * 1.7).r, texture2D(uTile, p * 1.7 + 0.4).r) - 0.5) * 0.05;
      float big = texture2D(uTile, q * 0.45).r, n = big * 0.5 + texture2D(uTile, q * 1.3 + 0.2).r * 0.27 + texture2D(uTile, q * 3.1 + 0.6).r * 0.14 + texture2D(uTile, q * 7.3).r * 0.09;
      return smoothstep(0.52, 0.80, n + (big - 0.5) * 0.35);
    }
    void main(){ vec3 d = normalize(vD); float h = max(d.y, 0.0);
      vec3 c = mix(vec3(0.62,0.83,0.95), vec3(0.04,0.33,0.86), pow(smoothstep(0.0, 0.62, h), 0.72));
      float low = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0), 2.0) * (1.0 - smoothstep(0.0, 0.5, h));
      c = mix(c, vec3(1.0,0.86,0.62), low * 0.75);
      float s = max(dot(d, uSun), 0.0);
      c += vec3(1.0,0.82,0.5) * (pow(s, 7.0) * 0.16 + pow(s, 90.0) * 0.5) + vec3(1.0,0.95,0.8) * smoothstep(0.9988, 0.9994, s) * 2.0;
      ${quality.fine ? /* glsl */ `
      vec2 p = d.xz / (h + 0.14) * 0.16;
      float thick = cloud(p);
      // The side towards the sun is bright, and the middle of a thick cloud is grey.
      float shade = clamp(thick - cloud(p + normalize(uSun.xz) * 0.022), -0.5, 0.5);
      vec3 puff = mix(vec3(0.60,0.68,0.80), vec3(1.0,0.985,0.95), clamp(0.72 + shade * 1.1 - thick * 0.42, 0.0, 1.0)) + vec3(1.0,0.75,0.45) * pow(s, 5.0) * 0.35 * (1.0 - thick * 0.6);
      c = mix(c, puff, thick * 0.94 * smoothstep(0.03, 0.20, h));` : ''}
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`, { uSun: { value: SUN_DIR }, uTile: { value: noiseTile() } }));
  const r = rng(5);
  // Better pictures have soft clouds in the sky itself.
  if (!quality.fine) g.add(buildClouds(r));
  if (!mesa) return g;
  const mesas: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + r() * 0.2;
    const d = 680 + r() * 480;
    const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
    const [w, h] = [45 + r() ** 1.5 * 110, 55 + r() * 105];
    mesas.push(mesaGeometry(i * 1.7, 56).scale(w, h, w * (0.55 + r() * 0.5)).rotateY(r() * 6).translate(x, -12, z));
    // What is left of a wall that once stood beside it.
    for (let k = 0; k < (i % 3 ? 1 : 2); k++) {
      const b = r() * 6.3;
      const f = 0.12 + r() * 0.16;
      mesas.push(mesaGeometry(i * 1.7 + k + 40, 24).scale(w * f, h * (0.5 + r() * 0.45), w * f * 0.8).rotateY(r() * 6).translate(x + Math.cos(b) * w * 1.9, -12, z + Math.sin(b) * w * 1.9));
    }
  }
  g.add(ring(mesas, rockMaterial(0.16, true)));
  const plain = new THREE.Mesh(new THREE.RingGeometry(300, 1500, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#cf6a35', roughness: 1 }));
  if (track?.chasm) holed(plain.material, track.chasm);
  plain.position.y = -12;
  g.add(plain);
  return g;
}

/** How far a batch reaches, how many shapes a map with `few` of them has, and which kinds throw no shadow. */
interface Batching { patch?: number; shapes?: number; flat?: string[]; /** How far away each kind is still drawn, in metres. */ far?: (kind: string) => number }

/** All the scenery, drawn in batches. Each batch covers one patch of land, so anything out of view is skipped. */
export function buildScenery(props: Prop[], shade: Shade, light: boolean, few = false, rock: Stone = few ? 'snow' : 'sand', make: (kind: PropKind, variant: number, phone: boolean) => THREE.BufferGeometry = plantGeometry, skip: string[] = [], { patch = light ? 200 : 160, shapes = 2, flat = [], far = () => Infinity }: Batching = {}): { group: THREE.Group; hide: (index: number) => void; lay: (index: number, m: THREE.Matrix4) => void; restore: () => void; tick: (t: number) => void } {
  const group = new THREE.Group();
  const wind = { value: 0 };
  // Things that are drawn up to the same distance share a material.
  const materials = new Map<string, THREE.Material>();
  const material = (kind: string): THREE.Material => {
    const hard = ['rock', 'stack', 'ledge'].includes(kind);
    const key = `${hard} ${far(kind)}`;
    if (!materials.has(key)) materials.set(key, fadeAt(hard ? rockMaterial(1, false, rock) : plantMaterial(wind), far(kind)));
    return materials.get(key)!;
  };
  const where = new Map<number, { mesh: THREE.InstancedMesh; slot: number }>();
  const batches = new Map<string, number[]>();
  props.forEach((p, i) => {
    if (skip.includes(p.kind)) return;
    // Phones draw fewer kinds of tree and bush, in bigger batches.
    const v = p.kind === 'fence' ? 0 : light && p.kind !== 'rock' ? (p.variant === 4 ? 4 : 2 + (p.variant % 2)) : p.variant;
    const key = `${p.kind}|${few ? (p.kind.startsWith('post-') ? 0 : v % shapes) : v}|${Math.floor(p.x / patch)}|${Math.floor(p.z / patch)}`;
    batches.get(key)?.push(i) ?? batches.set(key, [i]);
  });
  const geos = new Map<string, THREE.BufferGeometry>();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const [key, list] of batches) {
    const [kind, v] = key.split('|');
    const gk = `${kind}|${v}`;
    if (!geos.has(gk)) geos.set(gk, kind === 'rock' ? boulderGeometry(Number(v), light) : make(kind as PropKind, Number(v), light));
    const lit = list.flatMap((i) => [shade.sun(props[i].x, props[i].y + 1.5, props[i].z), shade.sky(props[i].x, props[i].y + 1, props[i].z)]);
    const mesh = new THREE.InstancedMesh(withLight(geos.get(gk)!, lit), material(kind), list.length);
    mesh.name = kind;
    list.forEach((i, slot) => {
      const p = props[i];
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.scale, p.scale, p.scale));
      mesh.setMatrixAt(slot, m);
      where.set(i, { mesh, slot });
    });
    mesh.castShadow = !flat.includes(kind);
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  const hidden = new Map<number, THREE.Matrix4>();
  const lay = (i: number, to: THREE.Matrix4): void => {
    const w = where.get(i);
    if (!w) return;
    if (!hidden.has(i)) {
      const old = new THREE.Matrix4();
      w.mesh.getMatrixAt(w.slot, old);
      hidden.set(i, old);
    }
    w.mesh.setMatrixAt(w.slot, to);
    w.mesh.instanceMatrix.needsUpdate = true;
  };
  return {
    group,
    tick: (t) => (wind.value = t),
    restore: () => {
      for (const [i, old] of hidden) {
        const w = where.get(i)!;
        w.mesh.setMatrixAt(w.slot, old);
        w.mesh.instanceMatrix.needsUpdate = true;
      }
      hidden.clear();
    },
    hide: (i) => lay(i, new THREE.Matrix4().makeScale(0, 0, 0)),
    lay,
  };
}

/** The stone stacks along the canyon walls. */
export function buildCliffScenery(cliffs: Cliff[], shade: Shade, light: boolean, fine = false): THREE.Group {
  const group = new THREE.Group();
  const mat = rockMaterial();
  const batches = new Map<string, Cliff[]>();
  for (const c of cliffs) {
    const key = `${c.variant}|${Math.floor(c.x / 200)}|${Math.floor(c.z / 200)}`;
    batches.get(key)?.push(c) ?? batches.set(key, [c]);
  }
  const geos = Array.from({ length: 6 }, (_, v) => cliffGeometry(v, light, fine));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const list of batches.values()) {
    const lit = list.flatMap((c) => {
      // Look from the front face, which is the side that people see.
      const [x, z] = [c.x + Math.sin(c.yaw) * c.sz, c.z + Math.cos(c.yaw) * c.sz];
      const sun = [-0.4, 0.2, 0.8].reduce((n, t) => n + shade.sun(x, c.y + c.sy * t, z, 3) / 3, 0);
      return [sun, 0.35 + 0.65 * shade.sky(x, c.y + c.sy * 0.2, z)];
    });
    const mesh = new THREE.InstancedMesh(withLight(geos[list[0].variant], lit), mat, list.length);
    list.forEach((c, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(c.x, c.y, c.z), q.setFromAxisAngle(up, c.yaw), new THREE.Vector3(c.sx, c.sy, c.sz))));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

/** A broken stone: a lump that has been cut flat in a few places, so that every face catches the light its own way. */
function pebbleShape(): THREE.BufferGeometry {
  const r = rng(77);
  const g = new THREE.IcosahedronGeometry(1, 1).deleteAttribute('uv').deleteAttribute('normal');
  const p = g.attributes.position;
  const cuts = Array.from({ length: 9 }, () => ({ n: new THREE.Vector3(r() - 0.5, r() - 0.4, r() - 0.5).normalize(), d: 0.62 + r() * 0.2 }));
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const { n, d } of cuts) v.addScaledVector(n, Math.min(0, d - v.dot(n)));
    p.setXYZ(i, v.x * 0.25, v.y * 0.16, v.z * 0.19);
  }
  // No two faces share a corner, so each is lit as a whole.
  g.computeVertexNormals();
  return g;
}

/** Grass tufts, flowers and pebbles. They are too small to matter to a wheel, so they are only for show. */
export function buildClutter(track: Track, amount: number, reach: number, lush = false): { group: THREE.Group; tick: (eye: THREE.Vector3) => void } {
  const r = rng(321);
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  // The last ones grow out of the ground, so that nobody sees them appear. Where few are drawn, all of a patch that is drawn anyway stay.
  const near = reach < 100;
  mat.onBeforeCompile = (s) => {
    grassy(s);
    if (!near) s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed *= 1.0 - smoothstep(${(reach * 0.75).toFixed(1)}, ${reach.toFixed(1)}, distance(instanceMatrix[3].xz, cameraPosition.xz));`);
  };
  mat.customProgramCacheKey = () => `clutter ${near ? 0 : reach}`;
  const paint = (g: THREE.BufferGeometry, low: string, high: string, h: number): THREE.BufferGeometry => {
    const p = g.attributes.position;
    const c = new THREE.Color();
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) c.set(low).lerp(new THREE.Color(high), Math.min(1, Math.max(0, p.getY(i) / h))).toArray(col, i * 3);
    g.deleteAttribute('uv');
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  };
  const tuft = blades(18, 0.62, near ? 0.03 : 0.016, 0.75, '#4f8a16', '#cfe650', 4);
  const spikes = blades(30, 0.95, 0.022, 0.85, '#4c9420', '#c4ee58', 9);
  const pebble = paint(pebbleShape(), '#8d5740', '#e0b08c', 0.12);
  /** Stones are not all of one kind. */
  const kinds = ['#ffffff', '#ffe4d2', '#d6d9e0', '#fff4de', '#eabfa9', '#cfc2ba'].map((c) => new THREE.Color(c));
  const spots: Record<'grass' | 'stone' | 'spikes', THREE.Matrix4[]> = { grass: [], stone: [], spikes: [] };
  const put = (kind: keyof typeof spots, x: number, z: number, s: number): void => {
    spots[kind].push(new THREE.Matrix4().compose(
      new THREE.Vector3(x, track.heightAt(x, z), z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.3), new THREE.Vector3(s, s, s),
    ));
  };
  // Pebbles and spiky plants along the water's edge.
  for (let i = 0; i < (track.river.length ? amount * 0.6 : 0); i++) {
    const p = track.river[Math.floor(r() * track.river.length)];
    const [x, z] = [p.x + (r() - 0.5) * 60, p.z + (r() - 0.5) * 60];
    if (Math.abs(x) > track.world.halfX - 4 || Math.abs(z) > track.world.halfZ - 4) continue;
    const over = track.heightAt(x, z) - WATER_Y;
    if (over < -0.25 || over > 1.3 || track.maskAt(x, z, 0) > 0.3) continue;
    if (over > 0.05 && r() < 0.14) put('spikes', x, z, 0.8 + r() * 0.8);
    else if (r() < 0.75) put('stone', x, z, 0.6 + r() * r() * 2.4);
  }
  for (let i = 0; i < amount * 6 && spots.grass.length + spots.stone.length < amount * 1.2; i++) {
    const p = track.main.samples[Math.floor(r() * track.main.samples.length)];
    const from = r() < 0.35 ? track.branches[Math.floor(r() * track.branches.length)] : null;
    const q = from ? from.samples[Math.floor(r() * from.samples.length)] : p;
    const side = (r() < 0.5 ? -1 : 1) * (q.half - 1.5 + r() * r() * 34);
    const x = q.x - q.tz * side + (r() - 0.5) * 3;
    const z = q.z + q.tx * side + (r() - 0.5) * 3;
    if (Math.abs(x) > track.world.halfX - 4 || Math.abs(z) > track.world.halfZ - 4) continue;
    const y = track.heightAt(x, z);
    if (y < WATER_Y + 0.2 || Math.abs(track.heightAt(x + 1.5, z) - y) > 1.4 || Math.abs(track.heightAt(x, z + 1.5) - y) > 1.4) continue;
    const green = track.maskAt(x, z, 2) > 0.5;
    const road = track.maskAt(x, z, 0);
    if (green && road > 0.4) continue;
    const s = green ? 0.8 + r() * 0.9 : 0.5 + r() * 1.3;
    put(green ? 'grass' : 'stone', x, z, s);
  }
  // Grit on the sand beside the roads.
  for (let i = 0; i < (lush ? 60000 : 0); i++) {
    const { samples } = track.routes[Math.floor(r() * track.routes.length)];
    const q = samples[Math.floor(r() * samples.length)];
    const side = (r() < 0.5 ? -1 : 1) * (q.half - 1 + r() * r() * 30);
    const [x, z] = [q.x - q.tz * side + (r() - 0.5) * 3, q.z + q.tx * side + (r() - 0.5) * 3];
    if (Math.abs(x) > track.world.halfX - 4 || Math.abs(z) > track.world.halfZ - 4 || track.maskAt(x, z, 0) > 0.4 || track.maskAt(x, z, 2) > 0.5) continue;
    const y = track.heightAt(x, z);
    if (y > WATER_Y + 0.2 && Math.abs(track.heightAt(x + 1.5, z) - y) < 1.4 && Math.abs(track.heightAt(x, z + 1.5) - y) < 1.4) put('stone', x, z, 0.1 + r() * 0.24);
  }
  const patch = lush ? 50 : 100;
  for (const [geo, list] of [[tuft, spots.grass], [spikes, spots.spikes], [pebble, spots.stone]] as const) {
    // Split into patches, so that the ones behind the camera cost nothing.
    const patches = new Map<string, THREE.Matrix4[]>();
    for (const m of list) {
      const key = `${Math.floor(m.elements[12] / patch)},${Math.floor(m.elements[14] / patch)}`;
      patches.get(key)?.push(m) ?? patches.set(key, [m]);
    }
    for (const ms of patches.values()) {
      const mesh = new THREE.InstancedMesh(geo, mat, ms.length);
      ms.forEach((m, i) => mesh.setMatrixAt(i, m));
      // The others get white, because with and without a colour of their own they would need two different shaders.
      ms.forEach((_, i) => mesh.setColorAt(i, kinds[geo === pebble ? Math.floor(r() * kinds.length) : 0]));
      mesh.receiveShadow = true;
      mesh.castShadow = lush;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }
  return {
    group,
    tick: (eye) => {
      for (const c of group.children as THREE.InstancedMesh[]) c.visible = c.boundingSphere!.distanceToPoint(eye) < reach;
    },
  };
}

/** The boost strips: bright blue arrows that run along the road, and orange ones in pairs on a double strip. They follow the ground, so that they never float. */
export function buildStrips(track: Track): { group: THREE.Group; tick: (t: number) => void } {
  // A map may have none.
  if (!buildBoosts(track).length) return { group: new THREE.Group(), tick: () => {} };
  const mark = (g: THREE.PlaneGeometry, top: number): THREE.PlaneGeometry => g.setAttribute('two', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(isDouble(top) ? 1 : 0), 1));
  const parts = buildBoosts(track).map((b) => {
    const g = new THREE.PlaneGeometry(BOOST.half * 2, BOOST.length, 8, 26);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [side, along] = [p.getX(i), p.getY(i)];
      const x = b.x + b.tx * along - b.tz * side;
      const z = b.z + b.tz * along + b.tx * side;
      p.setXYZ(i, x, track.floorAt(x, b.y + 1, z) + 0.09, z);
    }
    g.deleteAttribute('normal');
    return mark(g, b.top);
  });
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uT: { value: 0 } },
    vertexShader: 'attribute float two; varying vec2 vU; varying float vTwo; void main(){ vU = uv; vTwo = two; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `varying vec2 vU; varying float vTwo; uniform float uT;
      void main(){
        float x = abs(vU.x - 0.5) * 2.0;
        float a = fract(vU.y * 4.0 + x * 0.5 - uT * 2.2);
        float one = smoothstep(0.42, 0.5, a) * (1.0 - smoothstep(0.88, 0.96, a));
        float pair = smoothstep(0.2, 0.26, a) * (1.0 - smoothstep(0.44, 0.5, a)) + smoothstep(0.62, 0.68, a) * (1.0 - smoothstep(0.86, 0.92, a));
        float arrow = mix(one, pair, vTwo) * (1.0 - smoothstep(0.74, 0.8, x));
        float rim = smoothstep(0.86, 0.92, x);
        vec3 c = mix(mix(vec3(0.0,0.16,0.55), vec3(0.45,0.07,0.0), vTwo), mix(vec3(0.1,1.0,1.9), vec3(2.0,0.75,0.05), vTwo), arrow);
        c = mix(c, mix(vec3(1.0,1.9,2.2), vec3(2.3,1.7,0.7), vTwo), max(rim, arrow * smoothstep(0.7, 0.9, a)));
        gl_FragColor = vec4(c, 0.72 + 0.28 * max(arrow, rim));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
  mesh.renderOrder = 1;
  // A curtain of light along both edges, because a flat strip is hard to see from behind a vehicle.
  const curtains = buildBoosts(track).flatMap((b) => [-1, 1].map((edge) => {
    const g = new THREE.PlaneGeometry(BOOST.length, 1, 13, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [along, up] = [p.getX(i), p.getY(i) + 0.5];
      const x = b.x + b.tx * along - b.tz * edge * BOOST.half;
      const z = b.z + b.tz * along + b.tx * edge * BOOST.half;
      p.setXYZ(i, x, track.floorAt(x, b.y + 1, z) + 0.05 + up * 2.1, z);
    }
    g.deleteAttribute('normal');
    return mark(g, b.top);
  }));
  const glow = new THREE.Mesh(mergeGeometries(curtains), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: mat.uniforms,
    vertexShader: mat.vertexShader,
    fragmentShader: /* glsl */ `varying vec2 vU; varying float vTwo; uniform float uT;
      void main(){
        float ends = smoothstep(0.0, 0.08, vU.x) * smoothstep(1.0, 0.92, vU.x);
        float pulse = 0.75 + 0.25 * sin(vU.x * 16.0 - uT * 13.0);
        gl_FragColor = vec4(mix(mix(vec3(0.7,1.2,1.4), vec3(1.5,1.0,0.4), vTwo), mix(vec3(0.05,0.65,1.3), vec3(1.4,0.4,0.02), vTwo), smoothstep(0.0, 0.35, vU.y)), pow(max(1.0 - vU.y, 0.0), 1.7) * 0.85 * ends * pulse);
        #include <colorspace_fragment>
      }`,
  }));
  glow.renderOrder = 2;
  const group = new THREE.Group();
  group.add(mesh, glow);
  return { group, tick: (t) => (mat.uniforms.uT.value = t) };
}

/** Water that falls. Its picture is as wide as the fall, and `uT` is the time. */
export function fallMaterial(dark = '0.05, 0.42, 0.66', light = '0.28, 0.74, 0.88'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide, depthWrite: false, uniforms: { uT: { value: 0 }, uTile: { value: noiseTile() } },
    vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `varying vec2 vU; uniform float uT; uniform sampler2D uTile;
      void main(){
        // Two sheets of water fall at different speeds, and break up into white as they drop.
        float y = pow(max(1.0 - vU.y, 0.0), 0.7);
        float a = texture2D(uTile, vec2(vU.x * 0.42, -y * 0.20 + uT * 0.16)).r, b = texture2D(uTile, vec2(vU.x * 0.95 + 0.3, -y * 0.16 + uT * 0.25)).b;
        float s = a * 0.55 + b * 0.45;
        float side = min(vU.x, 1.0 - vU.x) * 2.0;
        vec3 c = mix(vec3(${dark}), vec3(${light}), smoothstep(0.25, 0.55, s));
        c = mix(c, vec3(0.96, 1.0, 1.0), smoothstep(0.50, 0.68, s + y * 0.16));
        gl_FragColor = vec4(c, smoothstep(0.0, 0.10, side - (s - 0.35) * 0.35) * smoothstep(0.0, 0.03, vU.y + s * 0.02));
        #include <colorspace_fragment>
      }`,
  });
}

/** The start arch, the flags on the big jumps, the stone arch and the waterfall. */
export function buildDressing(track: Track): { group: THREE.Group; foot: V3; tick: (t: number) => void } {
  const group = new THREE.Group();
  const marks = landmarks(track);
  for (const at of marks.arches) {
    const k = new Kit();
    const W = at.half;
    for (const x of [-W, W]) {
      k.box([0.9, 7.2, 0.9], [x, 3.2, 0], '#8a5630', 'matte', [0, 0, 0], 0.1);
      k.box([1.3, 0.7, 1.3], [x, 0.2, 0], '#6d4124');
    }
    const n = 24;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 3; j++) {
        const t0 = (i + 0.5) / n;
        const x = (t0 * 2 - 1) * W;
        const y = 6.4 + Math.sin(t0 * Math.PI) * 1.7 + j * 0.72;
        k.box([(W * 2) / n + 0.02, 0.74, 0.5], [x, y, 0], (i + j) % 2 ? '#e8352c' : '#fbf6ec', 'paint', [0, 0, 0], 0.02);
      }
    }
    const arch = k.build();
    arch.position.set(at.x, at.y, at.z);
    arch.rotation.y = at.yaw;
    group.add(arch);
    // A chequered line on the ground.
    const line = new Kit();
    const tiles = Math.round((W - 1.6) * 2);
    for (let i = 0; i < tiles; i++) for (let j = 0; j < 2; j++) line.box([1, 0.04, 1], [i - (tiles - 1) / 2, 0, j - 0.5], (i + j) % 2 ? '#2b2a2b' : '#fbf6ec', 'matte', [0, 0, 0], 0.01);
    const lm = line.build(false);
    lm.position.copy(arch.position).y += 0.1;
    lm.rotation.y = arch.rotation.y;
    group.add(lm);
  }

  // Flags mark both sides of a take-off, and arrow boards show where the road splits.
  const flagMat = new THREE.MeshStandardMaterial({ color: '#ffd21f', side: THREE.DoubleSide, roughness: 0.7 });
  const flags: THREE.Mesh[] = [];
  const flagGeo = new THREE.PlaneGeometry(1.5, 0.95, 8, 1).translate(0.75, 0, 0);
  for (const p of marks.poles) {
    const pole = new Kit().cyl(0.07, 3.2, [0, 1.6, 0], '#fbf6ec', 'paint').build();
    pole.position.set(p.x, p.y, p.z);
    const flag = new THREE.Mesh(flagGeo.clone(), flagMat);
    flag.position.y = 2.7;
    pole.add(flag);
    flags.push(flag);
    group.add(pole);
  }
  for (const s of marks.signs) {
    const sign = new Kit();
    for (const x of [-1.7, 1.7]) sign.box([0.22, 3, 0.22], [x, 1.1, 0], '#8a5630');
    sign.box([4.4, 1.5, 0.16], [0, 2.4, 0], '#ffc414', 'paint');
    for (const side of [-1, 1]) for (const up of [-1, 1]) for (const o of [0, 0.62]) {
      sign.box([0.62, 0.2, 0.06], [side * (0.83 + o), 2.4 + up * 0.2, -0.1], '#2b2a2b', 'matte', [0, 0, side * up * -0.75], 0.02);
    }
    const mesh = sign.build();
    mesh.position.set(s.x, s.y, s.z);
    mesh.rotation.y = s.yaw;
    group.add(mesh);
  }

  // The river pours off the plateau.
  const top = 44;
  const fall = fallMaterial();
  const edgeZ = ((): number => {
    for (let z = -100; z > -190; z -= 2) if (track.heightAt(195, z) > 30) return z;
    return -140;
  })();
  const y1 = Math.min(top, track.heightAt(195, edgeZ - 8) + 1);
  const curve = new THREE.PlaneGeometry(15, 1, 1, 14);
  const cp = curve.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const t = cp.getY(i) + 0.5;
    cp.setXYZ(i, cp.getX(i) + 195, 1 + (y1 - 1) * t, edgeZ + 16 - 20 * t * t * t);
  }
  const water = new THREE.Mesh(curve, fall);
  water.renderOrder = 2;
  group.add(water);

  return {
    group,
    foot: { x: 195, y: WATER_Y, z: edgeZ + 16 },
    tick: (t) => {
      fall.uniforms.uT.value = t;
      flags.forEach((f, i) => {
        const p = f.geometry.attributes.position;
        for (let v = 0; v < p.count; v++) p.setZ(v, Math.sin(t * 7 + i - p.getX(v) * 3) * 0.16 * p.getX(v));
        p.needsUpdate = true;
      });
    },
  };
}
