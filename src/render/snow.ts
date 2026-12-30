import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noise } from '../sim/noise';
import { DOWN, TOP_Z } from '../sim/maps/snowpark';
import { GUARD, guardAt, guarded } from '../sim/course';
import { landmarks } from '../sim/props';
import type { Sample, Track } from '../sim/track';
import { ORDER } from './dome';
import { Kit } from './kit';
import { buildSky } from './land';
import { noiseTile, rockGlsl, shadeWith, type Shade } from './rock';
import { LAYER, wetness } from './surface';

/** Snow, ice, slush, mud and grass. What lies where depends on how far down the mountain it is. */
function groundMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying float vA; varying vec4 vMask; varying vec3 vW; varying vec3 vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aMask; vL = aLight; vA = aAcross; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vA; varying vec2 vL; varying vec4 vMask; varying vec3 vW; varying vec3 vN;\n${rockGlsl(true)}`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz;
        float n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.045);
        float v = (p.y - ${TOP_Z.toFixed(2)}) * ${(DOWN * 5200).toFixed(5)};
        vec3 up = normalize(vN);
        measure(vW, up);
        float steep = 1.0 - up.y;
        // The snow breaks up into patches before it is gone.
        float thaw = smoothstep(3650.0, 4650.0, v);
        float snow = 1.0 - smoothstep(-0.12, 0.12, thaw * 1.3 - 0.15 - (big * 0.6 + n1 * 0.4) - 0.02);
        snow = mix(snow, 1.0, 1.0 - smoothstep(3500.0, 3850.0, v));
        float ice = smoothstep(2150.0, 2500.0, v) * (1.0 - smoothstep(3500.0, 3800.0, v));
        // Wind leaves ripples in the snow, and the slush is full of grit.
        float road = smoothstep(0.35, 0.6, vMask.x + (n1 - 0.5) * 0.3), melt = smoothstep(3500.0, 3950.0, v + (n1 - 0.5) * 500.0);
        vec3 hSnow, hRoad, hGrass;
        vec4 dSnow = surface(${LAYER.snow}.0, p * 0.13, road * melt < 1.0, hSnow), dRoad = surface(${LAYER.gravel}.0, p * 0.42, road * melt > 0.0, hRoad), dGrass = surface(${LAYER.grass}.0, p * 0.17, snow < 1.0, hGrass);
        hRoad = mix(vec3(dot(hRoad, vec3(0.333))), hRoad, 0.45);
        vec3 white = (1.0 + dSnow.w * 0.3) * hSnow * mix(vec3(0.74,0.785,0.84), vec3(0.88,0.895,0.91), n1 * 0.6 + big * 0.5);
        vec3 grass = mix(vec3(0.25,0.29,0.13), vec3(0.47,0.47,0.25), n2 * 0.5 + big * 0.5);
        vec3 earth = mix(vec3(0.36,0.28,0.21), vec3(0.52,0.42,0.32), n1);
        vec3 bare = mix(earth, grass, smoothstep(0.3, 0.6, vMask.z + (n1 - 0.5) * 0.5));
        vec3 col = mix(bare * (1.0 + dGrass.w * 0.6) * hGrass, white, snow);

        // Grey rock on anything steep, with snow on its ledges.
        float hgt = 0.0;
        vec3 bend = vec3(0.0);
        float r = smoothstep(0.24, 0.36, steep + (n2 - 0.5) * 0.14);
        if (r + fwidth(r) > 0.0) {
          vec3 red = rockFace(rockColour(vW, up, hgt), vW, up, length(vViewPosition), bend);
          float tone = dot(red, vec3(0.4, 0.4, 0.2));
          col = mix(col, mix(vec3(0.22,0.215,0.22), vec3(0.62,0.60,0.575), smoothstep(0.02, 0.72, tone)), r);
        }

        // The road: rolled snow with fine lines, then blue ice, then brown slush and mud.
        float lines = 0.5 + 0.5 * sin(vA * 11.0);
        float wob = (fb(p * 0.07) - 0.5) * 2.6;
        float ruts = 0.0;
        for (int i = 0; i < 4; i++) { float c = 0.9 + float(i) * 2.15; ruts = max(ruts, 1.0 - smoothstep(0.25, 0.8, abs(abs(vA + wob * 0.5) - c))); }
        vec3 rolled = mix(vec3(0.58,0.635,0.70), vec3(0.72,0.76,0.80), n1 * 0.6 + lines * 0.3);
        rolled = mix(rolled, vec3(0.42,0.47,0.535), ruts * 0.45);
        float sheet = ice * smoothstep(0.36, 0.56, fb(p * 0.11 + 7.0));
        rolled = mix(rolled, mix(vec3(0.27,0.42,0.51), vec3(0.52,0.66,0.73), n2), sheet * 0.85);
        vec3 slush = mix(vec3(0.44,0.35,0.28), vec3(0.72,0.68,0.66), smoothstep(0.35, 0.7, n1 * 0.6 + n2 * 0.4));
        vec3 mud = mix(vec3(0.26,0.19,0.14), vec3(0.46,0.36,0.27), n2);
        vec3 wetRoad = mix(slush, mud, smoothstep(3900.0, 4500.0, v)) * (1.0 - ruts * 0.3) * (1.0 + dRoad.w * 0.8) * hRoad;
        vec3 way = mix(rolled, wetRoad, melt);
        col = mix(col, way, road * (1.0 - r * 0.5));
        float puddle = road * melt * smoothstep(0.58, 0.66, fb(p * 0.16 + 4.0));
        col = mix(col, vec3(0.42,0.52,0.60), puddle * 0.7);

        // A lake that is frozen over.
        float lake = smoothstep(0.4, 0.8, vMask.w) * (1.0 - r);
        if (lake > 0.0) col = mix(col, mix(vec3(0.60,0.72,0.77), mix(vec3(0.11,0.25,0.32), vec3(0.27,0.45,0.52), n1), smoothstep(0.0, 0.05, stones(p * 0.35, stepFlat() * 0.35).x)), lake);
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.45));
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.16, max(puddle, max(lake, sheet * road * (1.0 - melt))));')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        float close = 1.0 - smoothstep(70.0, 220.0, length(vViewPosition));
        vec2 tilt = mix(mix(dGrass.yz * 0.8, dSnow.yz * 0.95, snow), dRoad.yz * 0.8, road * melt);
        vec3 wn = mix(vec3(tilt.x, 0.0, tilt.y), bend * 0.9, r) * close * (1.0 - max(puddle, lake)) * (1.0 - sheet * road * 0.7);
        normal = normalize(normal + (viewMatrix * vec4(wn, 0.0)).xyz);
        normal = dent(-vViewPosition, normal, hgt, r * 0.4);
      `);
    wetness(s, 'max(puddle, max(lake * 0.7, sheet * road * (1.0 - melt) * 0.5))');
    shadeWith(s);
  };
  return mat;
}

/** How many squares of ground one tile has each way, and how many of them the coarse version joins into one. */
const TILE = 50;
export const COARSE = 5;
/** How many tiles each way are drawn as one, as long as they are coarse. */
const BLOCK = 4;

/** Another look for the ground. `masks` can stand in for those of the track. `data` has `size` numbers for every corner of the land, and the shader reads them as `name`. `own` are the pictures that nothing else uses. */
export interface TileLook { mat: THREE.Material; name: string; size: number; data: Float32Array; masks?: Float32Array; own?: THREE.Texture[] }

/**
 * The ground of a big map, in tiles. Those that `hidden` says yes to are left out. Every tile has a coarse version, and the tiles near the camera get a fine one while
 * the camera moves along. So a long map costs no more to draw than a small one.
 */
export function buildTiles(track: Track, shade: Shade, reach: number, casts: boolean, look?: TileLook, hidden?: (track: Track, x: number, z: number, high: number) => boolean): { group: THREE.Group; tick: (eye: THREE.Vector3, all?: boolean) => void } {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const mat = look?.mat ?? groundMaterial();
  const group = new THREE.Group();
  group.userData.own = look?.own;
  const at = (ix: number, iz: number): number => track.heights[Math.min(nx, Math.max(0, ix)) * (nz + 1) + Math.min(nz, Math.max(0, iz))];
  const make = (cx: number, cz: number, step: number): THREE.BufferGeometry => {
    // The land may end within a square of the coarse version, which is narrower then.
    const [w, h] = [Math.ceil(Math.min(TILE, nx - cx) / step), Math.ceil(Math.min(TILE, nz - cz) / step)];
    const skirt = step > 1 ? 1 : 0;
    const [cols, rows] = [w + 1 + skirt * 2, h + 1 + skirt * 2];
    const n = cols * rows;
    const [pos, nor, mask, light, across] = [3, 3, 4, 2, 1].map((k) => new Float32Array(n * k));
    const extra = look && new Float32Array(n * look.size);
    const idx = new Uint16Array((cols - 1) * (rows - 1) * 6);
    let q = 0;
    for (let a = 0; a < cols; a++) {
      for (let b = 0; b < rows; b++) {
        const i = a * rows + b;
        const [ia, ib] = [Math.min(w, Math.max(0, a - skirt)), Math.min(h, Math.max(0, b - skirt))];
        const [ix, iz] = [Math.min(nx, cx + ia * step), Math.min(nz, cz + ib * step)];
        // The coarse version hangs down at its edges, which hides the cracks between tiles.
        const [x, y, z] = [ix * cell - halfX, at(ix, iz), iz * cell - halfZ];
        const edge = skirt && (a === 0 || b === 0 || a === cols - 1 || b === rows - 1);
        // On a cliff it reaches as far down as the land does.
        const low = edge ? Math.max(7, y - Math.min(at(ix - step, iz), at(ix + step, iz), at(ix, iz - step), at(ix, iz + step))) : 0;
        pos.set([x, y - low, z], i * 3);
        const [gx, gz] = [(at(ix + step, iz) - at(ix - step, iz)) / step, (at(ix, iz + step) - at(ix, iz - step)) / step];
        const l = Math.hypot(gx, cell * 2, gz);
        nor.set([-gx / l, (cell * 2) / l, -gz / l], i * 3);
        const k = ix * (nz + 1) + iz;
        mask.set((look?.masks ?? track.masks).subarray(k * 4, k * 4 + 4), i * 4);
        across[i] = track.across[k];
        if (look) extra!.set(look.data.subarray(k * look.size, (k + 1) * look.size), i * look.size);
        light[i * 2] = shade.sun(x, y + 0.5, z);
        light[i * 2 + 1] = shade.sky(x, y, z);
        if (a < cols - 1 && b < rows - 1) {
          const c = i + rows;
          // This is the same diagonal that the physics uses for each square.
          for (const t of [i, i + 1, c, c, i + 1, c + 1]) idx[q++] = t;
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    for (const [name, list, size] of [['position', pos, 3], ['normal', nor, 3], ['aMask', mask, 4], ['aLight', light, 2], ['aAcross', across, 1]] as const) {
      geo.setAttribute(name, new THREE.BufferAttribute(list, size));
    }
    if (look) geo.setAttribute(look.name, new THREE.BufferAttribute(extra!, look.size));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    return geo;
  };
  const show = (geo: THREE.BufferGeometry, fine: boolean): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = fine && casts;
    mesh.renderOrder = ORDER.ground;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  };
  /** Whether nobody can ever see a tile. */
  const under = (cx: number, cz: number): boolean => {
    if (!hidden) return false;
    let high = -Infinity;
    for (let ix = cx; ix <= Math.min(nx, cx + TILE); ix++) for (let iz = cz; iz <= Math.min(nz, cz + TILE); iz++) high = Math.max(high, at(ix, iz));
    return hidden(track, (cx + TILE / 2) * cell - halfX, (cz + TILE / 2) * cell - halfZ, high);
  };
  /** `index` lists the corners of all the coarse tiles of a block, and those of this one start at `from`. */
  interface Tile { cx: number; cz: number; x: number; z: number; index: THREE.BufferAttribute; from: number; corners: THREE.TypedArray; fine: THREE.Mesh | null }
  const tiles: Tile[] = [];
  for (let bx = 0; bx < nx; bx += TILE * BLOCK) {
    for (let bz = 0; bz < nz; bz += TILE * BLOCK) {
      const spots: [number, number][] = [];
      for (let cx = bx; cx < Math.min(nx, bx + TILE * BLOCK); cx += TILE) for (let cz = bz; cz < Math.min(nz, bz + TILE * BLOCK); cz += TILE) if (!under(cx, cz)) spots.push([cx, cz]);
      if (!spots.length) continue;
      const parts = spots.map(([cx, cz]) => make(cx, cz, COARSE));
      const block = mergeGeometries(parts);
      const index = block.index!;
      let from = 0;
      spots.forEach(([cx, cz], i) => {
        const { count } = parts[i].index!;
        tiles.push({ cx, cz, x: (cx + TILE / 2) * cell - halfX, z: (cz + TILE / 2) * cell - halfZ, index, from, corners: index.array.slice(from, from + count), fine: null });
        from += count;
      });
      show(block, false);
    }
  }
  /** Shows the fine version of a tile, or goes back to the coarse one, whose triangles have no size in the meantime. */
  const refine = (t: Tile, fine: boolean): void => {
    if (fine) t.index.array.fill(0, t.from, t.from + t.corners.length);
    else t.index.array.set(t.corners, t.from);
    t.index.needsUpdate = true;
    if (fine) t.fine = show(make(t.cx, t.cz, 1), true);
    else if (t.fine) {
      group.remove(t.fine);
      t.fine.geometry.dispose();
      t.fine = null;
    }
  };
  const half = (TILE * cell) / 2;
  return {
    group,
    tick: (eye, all = false) => {
      const far = (t: { x: number; z: number }): number => Math.hypot(Math.max(0, Math.abs(t.x - eye.x) - half), Math.max(0, Math.abs(t.z - eye.z) - half));
      let next: Tile | null = null;
      for (const t of tiles) {
        const d = far(t);
        if (t.fine && d > reach + 90) {
          refine(t, false);
        } else if (!t.fine && d < reach) {
          if (all) refine(t, true);
          else if (!next || d < far(next)) next = t;
        }
      }
      // One tile for each frame is enough to keep up with the fastest vehicle, and it causes no hitch.
      if (next) refine(next, true);
    },
  };
}

/** How high the far mountains are above the valley, `far` metres from the middle of the sky. Ridges branch off from ridges, as water and ice carve them. */
function peak(x: number, z: number, far: number): number {
  const [u, v] = [x + noise(x * 0.004, z * 0.004) * 60, z + noise(x * 0.004 + 40, z * 0.004) * 60];
  let [h, much, scale, last] = [0, 1, 0.0034, 1];
  for (let i = 0; i < 6; i++) {
    const ridge = Math.max(0, 1 - Math.abs(noise(u * scale + i * 17.3, v * scale - i * 9.1)) * 1.15) ** 1.5;
    h += ridge * much * last;
    // A small ridge only shows high up on a big one, and the valleys stay smooth.
    [last, much, scale] = [Math.min(1, Math.max(0, ridge * 1.3)), much * 0.5, scale * 2.13];
  }
  return THREE.MathUtils.smoothstep(far, 700, 1230) * (h * 225 + 5);
}

/** Blue sky with a ring of snowy mountains a long way off. It stays around the camera. */
export function buildAlps(): THREE.Group {
  const g = buildSky(false);
  const [round, out] = [420, 34];
  const pos = new Float32Array((round + 1) * (out + 1) * 3);
  const idx: number[] = [];
  for (let i = 0; i <= round; i++) for (let k = 0; k <= out; k++) {
    const [a, far] = [((i % round) / round) * Math.PI * 2, 700 + (k / out) * 740];
    const [x, z] = [Math.cos(a) * far, Math.sin(a) * far];
    const n = i * (out + 1) + k;
    pos.set([x, peak(x, z, far) - 230, z], n * 3);
    if (i < round && k < out) idx.push(n, n + out + 1, n + 1, n + 1, n + out + 1, n + out + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // The ring is closed, so the last row has to be lit like the first.
  geo.setIndex(idx).computeVertexNormals();
  const nor = geo.attributes.normal;
  for (let k = 0; k <= out; k++) {
    const [p, q] = [k, round * (out + 1) + k];
    const n = new THREE.Vector3().fromBufferAttribute(nor, p).add(new THREE.Vector3().fromBufferAttribute(nor, q)).normalize();
    nor.setXYZ(p, n.x, n.y, n.z);
    nor.setXYZ(q, n.x, n.y, n.z);
  }
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, fog: false, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'alps';
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: noiseTile() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP, vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vP, vN; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', /* glsl */ `
        // Snow stays where it is not too steep, and bare rock shows on the rest. The noise is stretched down the slopes, where snow slides.
        vec3 up = normalize(vN); vec2 way = normalize(vP.xz), at = vec2(dot(vP.xz, vec2(-way.y, way.x)), vP.y * 0.45 + length(vP.xz) * 0.25);
        float n1 = texture2D(uTile, at * 0.0042).r, n2 = texture2D(uTile, at * 0.017 + 0.3).r, n3 = texture2D(uTile, at * vec2(0.060, 0.030) + 0.7).r;
        float rough = (n1 - 0.5) * 0.30 + (n2 - 0.5) * 0.34 + (n3 - 0.5) * 0.26;
        float snow = smoothstep(0.50, 0.64, up.y + rough + clamp(vP.y * 0.0007, -0.2, 0.12));
        vec3 rock = mix(vec3(0.085, 0.085, 0.092), vec3(0.22, 0.205, 0.195), clamp(n2 * 0.6 + n3 * 0.6 - 0.1, 0.0, 1.0));
        // Woods cover the foot of the mountains.
        rock = mix(rock, vec3(0.045, 0.060, 0.050), smoothstep(-60.0, -170.0, vP.y + (n2 - 0.5) * 120.0));
        diffuseColor.rgb = mix(rock, vec3(0.60, 0.63, 0.67), snow * smoothstep(-210.0, -110.0, vP.y + (n2 - 0.5) * 90.0));`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(vec3(n2 - 0.5, 0.0, n3 - 0.5) * 1.1, 0.0)).xyz);')
      // The air between here and there is blue, and thickest in the valleys.
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.44, 0.55, 0.66), clamp(0.20 + 0.50 * smoothstep(40.0, -230.0, vP.y), 0.0, 1.0));');
  };
  g.add(new THREE.Mesh(geo, mat));
  const valley = new THREE.Mesh(new THREE.CircleGeometry(1480, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#b3c0ca' }));
  valley.position.y = -420;
  g.add(valley);
  return g;
}

const MARK = { none: '#ff7a12', red: '#ee2a22', black: '#1d1e24', park: '#ff7a12', cut: '#ffd21f' };

/** The colours of the bridges: the outside, the top of the rail, its inside, the road and the bottom. */
/** Without a colour for them, the map draws the legs itself. */
export interface Planks { side: string; cap: string; rail: string; road: string; under: string; leg?: string; post?: string }
/** Another look for the bridges. The shader reads `aDeck`: how far right of the middle, the edge of the road, and two numbers from `kinds`. The edge is 0 off the road. `sink` is how much lower a corner is drawn, where two bridges lie in each other. */
export interface DeckLook { mat: THREE.Material; kinds: (p: Sample) => [number, number]; sink?: (p: Sample, x: number, z: number) => number }
const WOOD: Planks = { side: '#8a5630', cap: '#f1f6fc', rail: '#a5693c', road: '#d9e6f4', under: '#6d4124', leg: '#7d4d2a' };

/**
 * The start and the finish, a coloured arch over every road that people can choose, and the bridges. The road on a bridge
 * can have a colour of its own at every sample.
 */
export function buildPiste(track: Track, planks = WOOD, paint?: (p: Sample) => THREE.Color, deck?: DeckLook, bridges = true): THREE.Group {
  const group = new THREE.Group();
  const { arches, gates } = landmarks(track);
  for (const g of track.map.arena ? [] : [...arches.map((a) => ({ ...a, mark: 'none' as const })), ...gates]) {
    const k = new Kit();
    const W = g.half;
    const colour = ('colour' in g && g.colour) || MARK[g.mark];
    const line = g.mark === 'none';
    for (const x of [-W, W]) {
      k.box([0.9, 7.2, 0.9], [x, 3.2, 0], planks.post ?? '#8a5630', 'matte', [0, 0, 0], 0.1);
      k.box([1.5, 2, 1.5], [x, 0.7, 0], colour, 'paint', [0, 0, 0], 0.3);
    }
    if (line) {
      const n = Math.round(W * 2);
      for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) k.box([(W * 2) / n, 0.8, 0.5], [((i + 0.5) / n) * W * 2 - W, 6.3 + j * 0.8, 0], (i + j) % 2 ? '#23242a' : '#c9c5bb', 'paint', [0, 0, 0], 0.02);
    } else k.box([W * 2 + 1.4, 1.7, 0.6], [0, 6.7, 0], colour, 'paint', [0, 0, 0], 0.12);
    k.box([W * 2 + 1.8, 0.3, 1], [0, line ? 7.75 : 7.7, 0], '#f6faff', 'matte', [0, 0, 0], 0.12);
    const mesh = k.build();
    mesh.position.set(g.x, g.y, g.z);
    mesh.rotation.y = g.yaw;
    group.add(mesh);
  }
  for (const d of bridges ? track.decks : []) {
    const { side: outside, cap, rail, road, under } = planks;
    // The outline of the bridge, seen along the road, and the colour of each side of it.
    // Each corner is on the left or on the right, a little way in from the edge.
    const line: [number, number, number, string][] = d.rails
      ? [[-1, 0, -0.9, outside], [-1, 0, 0.9, cap], [-1, 0.4, 0.9, rail], [-1, 0.4, 0, road], [1, 0.4, 0, rail], [1, 0.4, 0.9, cap], [1, 0, 0.9, outside], [1, 0, -0.9, under]]
      : [[-1, 0, -0.9, outside], [-1, 0, 0, road], [1, 0, 0, outside], [1, 0, -0.9, under]];
    const [pos, col, way]: number[][] = [[], [], []];
    for (let i = 1; i < d.samples.length; i++) {
      // A rail on a part of the bridge stands on the outline.
      const own = (['left', 'right'] as const).filter((q) => guarded(d.samples, i, q)).flatMap((q) => {
        const to = q === 'left' ? -1 : 1;
        const four: typeof line = [[to, 0, 0, outside], [to, 0, GUARD, cap], [to, 0.4, GUARD, rail], [to, 0.4, 0, rail]];
        return four.slice(1).map((c, j) => [four[j], c, q] as const);
      });
      const sides = [...line.map((c, j) => [c, line[(j + 1) % line.length], null] as const), ...own];
      sides.forEach(([[side, inset, up, colour], [side2, inset2, up2], own]) => {
        // Such a rail rises slowly from the road.
        const [h, h2] = own ? [guardAt(d.samples, i - 1, own) / GUARD, guardAt(d.samples, i, own) / GUARD] : [1, 1];
        const point = (p: Sample, to: number, less: number, u: number): number[] => {
          const s = to * (p.half + 0.6 - less);
          const [x, z] = [p.x - p.tz * s, p.z + p.tx * s];
          return [x, p.y + s * (p.tilt ?? 0) + u + (u === 0 ? 0.02 : 0) - (deck?.sink?.(p, x, z) ?? 0), z];
        };
        const [a, b, c, e] = [point(d.samples[i - 1], side, inset, up * h), point(d.samples[i], side, inset, up * h2), point(d.samples[i - 1], side2, inset2, up2 * h), point(d.samples[i], side2, inset2, up2 * h2)];
        pos.push(...a, ...b, ...c, ...c, ...b, ...e);
        const tint = (colour === road && paint ? paint(d.samples[i]).clone() : new THREE.Color(colour)).multiplyScalar(i % 2 ? 1 : 0.94);
        for (let q = 0; q < 6; q++) col.push(tint.r, tint.g, tint.b);
        if (!deck) return;
        for (const [p, to, less] of [[d.samples[i - 1], side, inset], [d.samples[i], side, inset], [d.samples[i - 1], side2, inset2], [d.samples[i - 1], side2, inset2], [d.samples[i], side, inset], [d.samples[i], side2, inset2]] as const) {
          const edge = p.half + 0.6 - less;
          way.push(to * edge, colour === road ? edge : 0, ...deck.kinds(p));
        }
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    if (deck) geo.setAttribute('aDeck', new THREE.Float32BufferAttribute(way, 4));
    const mesh = new THREE.Mesh(geo, deck?.mat ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    const { leg } = planks;
    if (!leg) continue;
    const legs = new Kit();
    for (const p of d.piers) legs.cyl(0.55, p.high - p.low, [p.x, (p.low + p.high) / 2, p.z], leg);
    if (d.piers.length) group.add(legs.build());
  }
  return group;
}
