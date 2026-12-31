import * as THREE from 'three';
import { HOTEL, WALL } from '../sim/maps/turini';
import { noise, rng } from '../sim/noise';
import type { Track } from '../sim/track';
import { dome } from './dome';
import { Kit, type XYZ } from './kit';
import { Leaves, plain, plantGeometry } from './plants';
import { noiseTile, rockGlsl, shadeWith, SUN_DIR } from './rock';
import type { TileLook } from './snow';
import { LAYER, wetness } from './surface';
import { join } from './weld';

/** The two rally stages in the winter. `alps` is tarmac with snow and ice on it, and `forest` is snow everywhere. */
export type Winter = 'alps' | 'forest';

/** Clear cold mornings with a low sun. */
export const WINTER: Record<Winter, { haze: string; fog: [number, number]; sun: [string, number]; above: string; below: string; ambient: number; shine: number; bloom: number; garage: number; shafts: number; heat: number }> = {
  alps: { haze: '#b9c9dc', fog: [180, 1500], sun: ['#ffdcae', 4.1], above: '#9fbfec', below: '#a39c92', ambient: 1.25, shine: 0.6, bloom: 0.2, garage: 1, shafts: 0.4, heat: 0 },
  forest: { haze: '#d3d9e6', fog: [120, 1150], sun: ['#ffd2a4', 3.7], above: '#a4c0ee', below: '#c4d0e6', ambient: 1.3, shine: 0.45, bloom: 0.22, garage: 1, shafts: 0.45, heat: 0 },
};

/** A pale winter sky. Around it stand sharp white peaks, or low hills full of dark trees. */
export function winterSky(what: Winter): THREE.Group {
  const g = new THREE.Group();
  const alps = what === 'alps';
  g.add(dome(/* glsl */ `varying vec3 vD; uniform vec3 uSun; uniform sampler2D uTile;
    float tile(float a, float row, float lod){ return textureLod(uTile, vec2(a, row), lod).r; }
    // How high a row of mountains reaches, as the slope of the view.
    float ridge(float a, float k){
      ${alps
    ? 'float big = tile(a * 2.0 + k * 0.31, 0.13 + k * 0.27, 3.0), sharp = 1.0 - abs(tile(a * 7.0, 0.41 + k * 0.2, 1.0) - 0.5) * 3.4; return 0.02 + smoothstep(0.30, 0.68, big) * (0.30 - k * 0.07) + sharp * 0.035 + (tile(a * 31.0, 0.7, 0.0) - 0.5) * 0.022;'
    : 'float big = tile(a * 1.0 + k * 0.31, 0.13 + k * 0.27, 4.0); return 0.012 + smoothstep(0.30, 0.70, big) * (0.105 - k * 0.028) + (textureLod(uTile, vec2(a * 90.0, 0.3 + k * 0.2), 0.0).b - 0.5) * 0.007;'}
    }
    void main(){
      vec3 d = normalize(vD); float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
      float a = atan(d.z, d.x) / 6.2831853, tall = d.y / max(length(d.xz), 0.001);
      float low = pow(max(dot(normalize(d.xz + 1e-5), normalize(uSun.xz)), 0.0), 3.0);
      vec3 haze = mix(${alps ? 'vec3(0.74,0.81,0.90)' : 'vec3(0.82,0.85,0.91)'}, vec3(1.0,0.87,0.72), low * 0.85);
      vec3 c = mix(haze, vec3(0.47,0.65,0.88), smoothstep(0.02, 0.32, h));
      c = mix(c, vec3(0.17,0.38,0.72), smoothstep(0.24, 0.9, h));
      vec2 q = d.xz / (h + 0.18) * 0.09;
      float veil = texture2D(uTile, q + (texture2D(uTile, q * 0.7).r - 0.5) * 0.12).r * 0.6 + texture2D(uTile, q * vec2(3.1, 2.1) + 0.4).r * 0.4;
      c = mix(c, mix(vec3(0.95,0.96,1.0), vec3(1.0,0.90,0.76), low), smoothstep(0.48, 0.74, veil) * 0.6 * smoothstep(0.03, 0.2, h));
      c += vec3(1.0,0.80,0.50) * (pow(s, 6.0) * 0.18 + pow(s, 60.0) * 0.4) + vec3(1.0,0.95,0.82) * smoothstep(0.9975, 0.9984, s) * 2.0;
      for (int i = 0; i < 3; i++) {
        float k = 2.0 - float(i), top = ridge(a, k), on = 1.0 - smoothstep(top - 0.0015, top + 0.0015, tall);
        ${alps
    ? `float fold = texture2D(uTile, vec2(a * 23.0 + tall * 1.3, tall * 1.1 + k * 0.4)).r, wall = smoothstep(0.52, 0.60, fold + (top - tall) * 0.5);
        vec3 land = mix(vec3(0.93,0.96,1.0), vec3(0.42,0.46,0.56), wall * 0.8);
        land *= mix(vec3(0.72,0.80,0.98), vec3(1.05,0.98,0.90), smoothstep(0.44, 0.56, texture2D(uTile, vec2(a * 11.0 - tall * 0.9, tall * 0.5)).r));
        land = mix(land, vec3(0.20,0.27,0.30), smoothstep(0.10, 0.03, tall + (fold - 0.5) * 0.06) * 0.7);
        land = mix(land, haze, 0.16 + k * 0.24);`
    : `vec3 land = mix(vec3(0.15,0.22,0.25), vec3(0.74,0.81,0.90), smoothstep(0.52, 0.66, texture2D(uTile, vec2(a * 40.0, tall * 6.0 + k)).r) * 0.55);
        land = mix(land, haze, 0.28 + k * 0.24);`}
        c = mix(c, land, on);
      }
      // From up in the mountains people look down into a valley full of mist.
      c = mix(c, haze * 0.96, ${alps ? 'smoothstep(-0.03, -0.34, d.y) * 0.9' : 'smoothstep(0.004, -0.04, d.y)'});
      gl_FragColor = vec4(pow(c, vec3(1.2)), 1.0);
      #include <colorspace_fragment>
    }`, { uSun: { value: SUN_DIR }, uTile: { value: noiseTile() } }));
  return g;
}

/** What the road of a stage is made of at every corner of the land: how much there is of each of four kinds, from 0 to 1. Each kind may have several names. */
export function roadKinds(track: Track, kinds: string[][]): Float32Array {
  const out = new Float32Array(track.heights.length * 4);
  const n = track.grounds.length;
  track.grounds.forEach((g, i) => kinds.forEach((names, at) => {
    if (names.includes(g)) for (let k = 0; k < track.heights.length; k++) out[k * 4 + at] += track.mix[k * n + i] / 255;
  }));
  return out;
}

/** Snow, the floor of the wood where it has gone, grey rock on what is steep, and the road. The land keeps in `wet` how much snow lies on it. */
export function winterGround(track: Track): TileLook {
  const { half } = track.main.samples[0];
  const alps = track.map.look === 'alps';
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  mat.customProgramCacheKey = () => `winter${half}${alps}`;
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask, aRoad; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying float vA; varying vec4 vMask, vRoad; varying vec3 vW, vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aMask; vRoad = aRoad; vL = aLight; vA = aAcross; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vA; varying vec2 vL; varying vec4 vMask, vRoad; varying vec3 vW, vN;\n${rockGlsl(true)}`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz; vec3 up = normalize(vN);
        measure(vW, up);
        float n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.045), steep = 1.0 - up.y;
        float cover = smoothstep(0.42, 0.60, vMask.w + (n1 - 0.5) * 0.45 + (n2 - 0.5) * 0.2);
        float way = smoothstep(0.40, 0.60, vMask.x + (n1 - 0.5) * 0.25);
        float tar = vRoad.x, ice = smoothstep(0.35, 0.65, vRoad.z + (n1 - 0.5) * 0.5), grit = smoothstep(0.35, 0.65, vRoad.w + (n1 - 0.5) * 0.4), soft = smoothstep(0.35, 0.65, vRoad.y);
        vec3 hSnow, hRoad, hGrass;
        vec4 dSnow = surface(${LAYER.snow}.0, p * 0.13, true, hSnow), dRoad = surface(${LAYER.gravel}.0, p * 1.5, way * (tar + grit) > 0.0, hRoad), dGrass = surface(${LAYER.grass}.0, p * 0.17, cover < 1.0, hGrass);
        vec3 white = (1.0 + dSnow.w * 0.3) * hSnow * mix(vec3(0.64,0.74,0.88), vec3(0.87,0.91,0.96), n1 * 0.5 + big * 0.5);
        // Brown grass, dead leaves and needles.
        vec3 bare = mix(vec3(0.30,0.24,0.15), vec3(0.45,0.42,0.22), n2 * 0.45 + big * 0.5);
        bare = mix(bare, vec3(0.22,0.29,0.13), smoothstep(0.50, 0.64, fb(p * 0.09 + 5.0)) * 0.7) * (1.0 + dGrass.w * 0.6) * hGrass;
        vec3 col = mix(bare, white, cover);

        // Grey rock, with snow on its ledges where there is snow.
        float hgt = 0.0; vec3 bend = vec3(0.0);
        float r = smoothstep(0.24, 0.38, steep + (n2 - 0.5) * 0.14) * (1.0 - way);
        if (r + fwidth(r) > 0.0) {
          float tone = dot(rockFace(rockColour(vW, up, hgt), vW, up, length(vViewPosition), bend), vec3(0.4, 0.4, 0.2));
          col = mix(col, mix(vec3(0.27,0.26,0.27), vec3(0.72,0.69,0.65), smoothstep(0.12, 0.72, tone)), r * mix(1.0, 0.8, cover));
        }

        float wob = (fb(p * 0.07) - 0.5) * 1.8, ruts = 0.0, lane = vA + wob * 0.5;
        for (int i = 0; i < 3; i++) { float c = 0.85 + float(i) * 1.85; ruts = max(ruts, 1.0 - smoothstep(0.22, 0.75, abs(abs(lane) - c))); }
        // Tarmac: grey, dark where it is wet, with seams and mended places. Slush lies along its edges.
        vec3 black = mix(vec3(0.265,0.275,0.295), vec3(0.385,0.390,0.400), n1 * 0.45 + n2 * 0.55) * (1.0 + dRoad.w * 0.32) * mix(vec3(1.0), hRoad, 0.4);
        float mend = smoothstep(0.60, 0.61, fb(floor(p * 0.22) * 3.7)) * 0.07;
        float damp = max(smoothstep(0.50, 0.62, big * 0.7 + n1 * 0.3 + ruts * 0.03) * 0.5, ${alps ? 'soft' : '0.0'});
        black *= (1.0 - mend) * mix(1.0, 0.50, damp) * (1.0 - ruts * 0.07);
        float slush = smoothstep(${(half - 1.7).toFixed(2)}, ${(half - 0.2).toFixed(2)}, vA + (n1 - 0.5) * 2.2) * smoothstep(0.15, 0.55, vMask.w);
        black = mix(black, mix(vec3(0.50,0.52,0.55), vec3(0.80,0.84,0.89), n2), slush * 0.85);
        // Rolled snow: grey blue lines where the tyres go, and grit between them.
        vec3 rolled = mix(vec3(0.55,0.65,0.80), vec3(0.72,0.79,0.89), n1 * 0.6 + n2 * 0.3) * (1.0 + dSnow.w * 0.15);
        rolled = mix(rolled, vec3(0.42,0.51,0.66), ruts * 0.55);
        rolled = mix(rolled, vec3(0.46,0.42,0.38), smoothstep(0.56, 0.70, n2 * 0.6 + big * 0.4) * 0.35);
        // Deep snow that no plough has touched has only a few loose tracks in it.
        ${alps ? '' : 'rolled = mix(rolled, white * (1.0 - ruts * 0.10), soft * 0.9);'}
        // Gravel, with paler lines where the tyres have pushed it aside.
        vec3 loose = mix(vec3(0.36,0.30,0.24), vec3(0.58,0.50,0.41), n2 * 0.6 + n1 * 0.4) * (1.0 + dRoad.w * 0.9) * hRoad;
        vec2 pebble = stones(p * 6.0, stepFlat() * 6.0);
        loose *= mix(0.80, 1.08, smoothstep(0.02, 0.22, pebble.x)) * (0.80 + pebble.y * 0.40);
        loose = mix(loose, vec3(0.66,0.59,0.50), ruts * 0.55);
        vec3 glass = mix(vec3(0.24,0.52,0.70), vec3(0.58,0.80,0.90), n2 * 0.7 + n1 * 0.3);
        glass = mix(glass, vec3(0.86,0.93,0.98), (1.0 - smoothstep(0.0, 0.035, stones(p * 0.42, stepFlat() * 0.42).x)) * 0.45);
        float slick = ice * way;
        col = mix(col, mix(mix(mix(rolled, black, smoothstep(0.35, 0.65, tar + (n1 - 0.5) * 0.5)), loose, grit), glass, ice * 0.8), way);
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.45));
        float gloss = max(slick * 0.9, way * tar * damp * (1.0 - slush) * 0.6);
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.15, gloss);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        float close = 1.0 - smoothstep(70.0, 220.0, length(vViewPosition));
        vec2 tilt = mix(mix(dGrass.yz * 0.8, dSnow.yz * 0.95, cover), mix(dSnow.yz * 0.45, dRoad.yz * mix(0.28, 0.9, grit), max(tar, grit)), way) * (1.0 - slick * 0.8);
        normal = normalize(normal + (viewMatrix * vec4((vec3(tilt.x, 0.0, tilt.y) * (1.0 - r) + bend * 0.9 * r) * close, 0.0)).xyz);
        normal = dent(-vViewPosition, normal, hgt, r * 0.4);
      `);
    wetness(s, 'gloss * 0.5');
    shadeWith(s);
  };
  return { mat, name: 'aRoad', size: 4, data: roadKinds(track, [['tar', 'wet'], ['wet', 'deep'], ['ice'], ['gravel']]) };
}

const COATS = ['#d8342c', '#2468c9', '#f0b21c', '#2f8a4e', '#ef6a1f', '#6a3fa8'];
/** Somebody in a warm coat and a hat, with both arms in the air or a flag in one hand. */
function fan(k: Kit, who: number, where: Winter | 'sand'): void {
  const desert = where === 'sand';
  const [coat, r] = [COATS[who % COATS.length], rng(who + 61)];
  const skin = ['#e8b896', '#8a5a3c', '#c98f68'][who % 3];
  if (desert) {
    // A long white robe and a red cloth on the head.
    k.cyl(0.3, 1.35, [0, 0.68, 0], '#f4efe4', 'matte', [0, 0, 0], 8, 0.2);
    k.ball(0.17, [0, 1.62, 0], who % 2 ? '#c9423a' : '#f7f3ea', 'matte', [1, 1.05, 1]);
  } else {
    for (const x of [-0.11, 0.11]) k.cyl(0.09, 0.8, [x, 0.4, 0], '#27303f', 'matte', [0, 0, 0], 6);
    k.cyl(0.24, 0.72, [0, 1.12, 0], coat, 'matte', [0, 0, 0], 8, 0.2);
    k.ball(0.17, [0, 1.69, 0], COATS[(who + 2) % COATS.length], 'matte', [1, 0.8, 1]);
  }
  k.ball(0.145, [0, 1.6, 0.045], skin);
  const up = r() < 0.75;
  for (const side of [-1, 1]) k.cyl(0.06, 0.62, [side * (up ? 0.33 : 0.3), up ? 1.66 : 1.08, 0.05], desert ? '#f4efe4' : coat, 'matte', [0, 0, side * (up ? -0.35 : 0.2)], 6);
  if (who % 3 === 0) {
    k.cyl(0.018, 1.5, [0.45, 2.3, 0.05], '#d9d2c4', 'matte', [0, 0, 0], 5);
    const cloth = (wide: number, high: number, x: number, y: number, colour: string, thick = 0.02): void => void k.box([wide, high, thick], [0.45 + x, 2.8 + y, 0.05], colour, 'matte', [0, 0, 0], 0);
    if (where === 'forest') {
      cloth(0.8, 0.5, 0.4, 0, '#1f5fae');
      cloth(0.81, 0.11, 0.4, 0, '#f7cc1c', 0.026);
      cloth(0.11, 0.51, 0.27, 0, '#f7cc1c', 0.026);
    } else if (desert) cloth(0.8, 0.5, 0.4, 0, '#1b7a43');
    else if (who % 2) for (const [i, colour] of ['#d8342c', '#f6f4ee'].entries()) cloth(0.8, 0.25, 0.4, 0.125 - i * 0.25, colour);
    else for (const [i, colour] of ['#2350a8', '#f6f4ee', '#d8342c'].entries()) cloth(0.267, 0.5, 0.133 + i * 0.267, 0, colour);
  }
}

/** One of the hotels at the pass, with a steep roof full of snow, balconies and shutters. Its front looks along Z. */
function hotel(k: Kit): void {
  const { wide: w, high: h, deep: d } = HOTEL;
  k.box([w * 2, h + 3, d * 2], [0, (h - 3) / 2, 0], '#e6d6ba', 'matte', [0, 0, 0], 0);
  k.box([w * 2 + 0.1, 1.4 + 3, d * 2 + 0.1], [0, (1.4 - 3) / 2, 0], '#8b8378', 'matte', [0, 0, 0], 0);
  const [rise, over] = [4.2, 1.1];
  const long = Math.hypot(d + over, rise);
  const lean = Math.atan2(rise, d + over);
  for (const side of [-1, 1]) {
    const at = (up: number): XYZ => [0, h + rise / 2 - 0.3 + up, (side * (d + over)) / 2];
    k.box([w * 2 + over * 2, 0.24, long], at(0), '#6d4630', 'matte', [side * lean, 0, 0], 0);
    k.box([w * 2 + over * 2 - 0.2, 0.34, long - 0.1], at(0.3), '#f3f7fc', 'matte', [side * lean, 0, 0], 0);
    k.add(new THREE.BufferGeometry().setFromPoints([[-1, 0], [1, 0], [0, 1]].map(([z, y]) => new THREE.Vector3(side * w, h + y * rise - 0.3, z * side * -(d + 0.2)))), '#7b5138');
    k.box([1, 1.9, 1], [side * w * 0.55, h + rise - 0.4, -1.4], '#9a5f48', 'matte', [0, 0, 0], 0);
  }
  for (const y of [2.5, 5.0]) for (let i = -2; i <= 2; i++) {
    const x = i * 2.7;
    k.box([1.1, 1.35, 0.1], [x, y, d + 0.02], i % 2 ? '#2f3b4c' : '#ffd890', 'matte', [0, 0, 0], 0);
    for (const s of [-1, 1]) k.box([0.42, 1.45, 0.1], [x + s * 0.8, y, d + 0.05], '#3f7a56', 'matte', [0, 0, 0], 0);
  }
  k.box([w * 2 - 1.2, 0.14, 1.1], [0, 3.75, d + 0.55], '#6d4630', 'matte', [0, 0, 0], 0);
  k.box([w * 2 - 1.2, 0.1, 0.1], [0, 4.6, d + 1.05], '#6d4630', 'matte', [0, 0, 0], 0);
  for (let i = -9; i <= 9; i++) k.box([0.1, 0.8, 0.06], [i * 0.74, 4.2, d + 1.05], '#7b5138', 'matte', [0, 0, 0], 0);
  k.box([1.5, 2.3, 0.14], [0, 0.95, d + 0.05], '#5a3423', 'matte', [0, 0, 0], 0);
}

/** A camel that looks at the road as if it owned it. */
function camel(k: Kit, variant: number): void {
  const [coat, dark] = [['#c8965a', '#8e6436'], ['#dcb47c', '#a07845'], ['#a87443', '#6f4a28']][variant % 3];
  k.ball(0.62, [0, 1.75, 0], coat, 'matte', [0.72, 0.78, 1.45]);
  k.ball(0.42, [0, 2.3, -0.08], dark, 'matte', [0.75, 1.05, 0.95]);
  for (const x of [-0.24, 0.24]) for (const z of [-0.62, 0.6]) {
    k.cyl(0.075, 0.85, [x, 0.42, z], coat, 'matte', [0, 0, 0], 6, 0.085);
    k.cyl(0.09, 0.75, [x, 1.15, z], coat, 'matte', [0, 0, 0], 6, 0.17);
    k.ball(0.12, [x, 0.06, z + 0.03], dark, 'matte', [1, 0.5, 1.2]);
  }
  k.cyl(0.24, 0.85, [0, 1.85, 1.05], coat, 'matte', [1.05, 0, 0], 7, 0.17);
  k.cyl(0.17, 0.95, [0, 2.42, 1.45], coat, 'matte', [0.12, 0, 0], 7, 0.13);
  k.ball(0.2, [0, 2.92, 1.62], coat, 'matte', [0.8, 0.8, 1.35]);
  k.ball(0.13, [0, 2.84, 1.92], dark, 'matte', [0.85, 0.75, 1]);
  for (const x of [-1, 1]) {
    k.ball(0.05, [x * 0.13, 3.1, 1.48], dark, 'matte', [0.6, 1.4, 0.6]);
    k.ball(0.03, [x * 0.15, 2.98, 1.75], '#1c1410');
  }
  k.cyl(0.03, 0.7, [0, 1.65, -0.98], dark, 'matte', [0.25, 0, 0], 5);
  // Some of them belong to somebody.
  if (variant % 2) {
    k.box([0.98, 0.1, 0.95], [0, 2.22, -0.05], '#b9322c', 'matte', [0, 0, 0], 0.03);
    for (const x of [-0.5, 0.5]) k.box([0.06, 0.55, 0.9], [x, 1.98, -0.05], x > 0 ? '#1f6f8c' : '#e0a92a', 'matte', [0, 0, 0], 0.02);
  }
}

function palm(k: Kit, out: THREE.BufferGeometry[], variant: number, phone: boolean): void {
  const r = rng(variant + 300);
  const lean = (r() - 0.5) * 0.7;
  for (let i = 0; i < 8; i++) {
    const t = i / 8;
    k.cyl(0.26 - t * 0.08, 0.78, [lean * t * t, 0.3 + i * 0.68, 0], i % 2 ? '#8b6a45' : '#7a5b3a', 'matte', [0, 0, -lean * t * 0.35], 7, 0.21 - t * 0.07);
  }
  const top = new THREE.Vector3(lean, 5.7, 0);
  const leaves = new Leaves();
  const [dark, light] = [new THREE.Color('#3f6f22'), new THREE.Color('#9fbf4a')];
  const fronds = phone ? 9 : 14;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + r() * 0.3;
    const lift = 0.25 + r() * 0.5;
    let at = top.clone();
    for (let j = 0; j < 4; j++) {
      const way = new THREE.Vector3(Math.cos(a), lift - j * 0.42, Math.sin(a)).normalize();
      at = at.clone().addScaledVector(way, 0.72);
      const wide = [0.75, 0.95, 0.8, 0.5][j];
      const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      leaves.sprig(at, new THREE.Vector3(way.x * 0.4, 0.9, way.z * 0.4).normalize(), new THREE.Vector3().crossVectors(side, way).normalize(), way, wide, 0.98, dark.clone().lerp(light, 0.2 + j * 0.15 + r() * 0.25), true);
    }
  }
  for (let i = 0; i < 6; i++) k.ball(0.1, [lean + Math.cos(i) * 0.28, 5.45 - (i % 2) * 0.15, Math.sin(i * 1.7) * 0.28], '#a5542a');
  out.push(leaves.build());
}

/** The shapes of everything that only stands beside a rally stage. All others are plants. */
export const rallyGeometry = (where: Winter | 'sand') => (kind: string, variant: number, phone: boolean): THREE.BufferGeometry => {
  const k = new Kit();
  const out: THREE.BufferGeometry[] = [];
  if (kind.startsWith('fan-')) fan(k, Number(kind.slice(4)), where);
  else if (kind === 'hotel') hotel(k);
  else if (kind === 'camel') camel(k, variant);
  else if (kind === 'palm') palm(k, out, variant, phone);
  else if (kind === 'parapet') {
    // Old blocks of stone in two rows, with a flat row on top.
    const { long, high, thick } = WALL;
    k.box([thick * 2 - 0.06, high + 0.55, long * 2 - 0.04], [0, (high - 0.13) / 2 - 0.35, 0], '#6f6a64', 'matte', [0, 0, 0], 0);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) {
      const tone = 0.5 + 0.5 * noise(i * 3.7 + 0.5, j * 5.1 + 0.4);
      k.box([thick * 2, 0.27, 0.6], [0, 0.12 + j * 0.29, (i - 2) * 0.66 + (j ? 0.06 : -0.06)], new THREE.Color('#7e776e').lerp(new THREE.Color('#b0a797'), tone), 'matte', [0, 0, 0], phone ? 0 : 0.04);
    }
    k.box([thick * 2 + 0.08, 0.13, long * 2], [0, high - 0.06, 0], '#a59d90', 'matte', [0, 0, 0], 0);
  } else if (kind === 'tent') {
    // The black goat hair tent of the desert, low and wide and open to one side.
    const roof = [[-2.9, 1.1, -2], [0, 2.3, -2.1], [2.9, 1.1, -2], [-2.9, 1.25, 1.9], [0, 2.5, 2.1], [2.9, 1.25, 1.9]];
    const sheet = (a: number, b: number, c: number): void => { k.add(new THREE.BufferGeometry().setFromPoints([a, b, c].map((i) => new THREE.Vector3(...(roof[i] as XYZ)))), '#3a2a22'); };
    for (const [a, b, c] of [[0, 3, 1], [3, 4, 1], [1, 4, 2], [4, 5, 2]]) { sheet(a, b, c); sheet(a, c, b); }
    k.box([5.8, 1.5, 0.08], [0, 0.5, -2], '#7c2f27', 'matte', [0, 0, 0], 0);
    for (const x of [-2.9, 2.9]) k.box([0.08, 1.5, 3.9], [x, 0.5, 0], x > 0 ? '#c9a15a' : '#7c2f27', 'matte', [0, 0, 0], 0);
    for (const [x, , z] of roof) k.cyl(0.05, 2.4, [x, 0.9, z], '#8b6a45', 'matte', [0, 0, 0], 5);
    k.box([4.6, 0.06, 3], [0, 0.05, 0.2], '#a8322c', 'matte', [0, 0, 0], 0);
  } else if (kind === 'scrub') {
    // A dry bush of thin grey twigs.
    const r = rng(variant + 80);
    for (let i = 0; i < (phone ? 9 : 16); i++) {
      const [a, lean, long] = [r() * 6.3, 0.35 + r() * 0.75, 0.5 + r() * 0.6];
      k.cyl(0.025, long, [Math.cos(a) * Math.sin(lean) * long * 0.5, Math.cos(lean) * long * 0.5, Math.sin(a) * Math.sin(lean) * long * 0.5], r() < 0.5 ? '#8f7f55' : '#a99a68', 'matte', [Math.sin(a) * lean, 0, -Math.cos(a) * lean], 4, 0.01);
    }
  } else return plantGeometry(kind, variant, phone);
  for (const m of k.build().children) out.push(plain((m as THREE.Mesh).geometry));
  return join(out);
};
