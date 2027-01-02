import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { shoreRocks } from '../sim/maps/killard/draw';
import type { Way } from '../sim/maps/map';
import { SHAPES, type Ridge } from '../sim/maps/killard/rocks';
import { ANGUS, BOUNDS, cover, HOME, HOUSES, LANES, offPad, PAD, PALMS, STATION, WALL } from '../sim/maps/killard/survey';
import { clamp, lerp, noise, rng } from '../sim/noise';
import type { Race } from '../sim/race';
import { WATER_Y, type Sample, type Track } from '../sim/track';
import { coastLines } from './coast';
import { Cows } from './cows';
import type { Particles } from './fx';
import { clock } from './hell';
import data from './killardfar.json';
import { Kit, type XYZ } from './kit';
import { roadKinds } from './rally';
import { fadeAt, Leaves, plantMaterial } from './plants';
import { noiseTile, rockGlsl, rockMaterial, shadeWith, SUN_DIR } from './rock';
import { buildPiste, type TileLook } from './snow';
import { LAYER, wetness } from './surface';
import { groundGlsl } from './water';

/** A clear summer day by the Irish Sea. */
export const KILLARD = {
  haze: '#b9d5e4', fog: [420, 4300] as [number, number], sun: ['#fff0d2', 4.1] as [string, number],
  above: '#b4d2f2', below: '#7f8f5e', ambient: 1.35, shine: 0.6, bloom: 0.16, garage: 1, shafts: 0.3, heat: 0,
};

/** Green fields that are all a little different, rough grass on the headland, sand, grey rock with weed on it, and the roads. */
export function killardGround(track: Track): TileLook {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const masks = new Float32Array(track.masks.length);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const k = (i * (nz + 1) + j) * 4;
    const [sand, rock, rough, dry] = cover(i * cell - halfX, j * cell - halfZ);
    masks.set([track.masks[k], sand, rock, clamp(dry * 0.75 + rough * 0.25, 0, 1)], k);
  }
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  mat.customProgramCacheKey = () => 'killard';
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
        float way = smoothstep(0.38, 0.62, vMask.x + (n1 - 0.5) * 0.3);
        float tar = way * smoothstep(0.4, 0.6, vRoad.x + (n1 - 0.5) * 0.3), loose = way * smoothstep(0.35, 0.65, vRoad.y + (n1 - 0.5) * 0.4), stoneWay = way * smoothstep(0.35, 0.65, vRoad.z + (n1 - 0.5) * 0.3);
        float worn = way * (1.0 - max(tar, max(loose, stoneWay)));
        float sand = smoothstep(0.42, 0.60, vMask.y + (n1 - 0.5) * 0.35), soft = smoothstep(0.35, 0.65, vRoad.w) * way;
        sand = max(sand, soft);
        float hgt = 0.0; vec3 bend = vec3(0.0);
        float r = max(smoothstep(0.40, 0.60, vMask.z + (n1 - 0.5) * 0.4), smoothstep(0.30, 0.44, steep + (n2 - 0.5) * 0.16)) * (1.0 - sand * (1.0 - smoothstep(0.2, 0.35, steep)));
        r = max(r * (1.0 - way), stoneWay);
        vec3 hGrass, hRoad, hSand;
        vec4 dGrass = surface(${LAYER.grass}.0, p * 0.17, r < 1.0, hGrass), dRoad = surface(${LAYER.gravel}.0, p * 1.1, tar + loose + worn > 0.0, hRoad), dSand = surface(${LAYER.sand}.0, p * 0.24, sand > 0.0, hSand);
        // Grass: each field as green or as dry as the real one, with clover and bare places in it.
        vec3 lush = mix(vec3(0.20,0.37,0.10), vec3(0.34,0.50,0.15), n2 * 0.5 + big * 0.5), pale = mix(vec3(0.42,0.44,0.19), vec3(0.60,0.57,0.29), n2 * 0.5 + n1 * 0.5);
        vec3 col = mix(lush, pale, smoothstep(0.30, 0.95, vMask.w + (big - 0.5) * 0.5 + (n1 - 0.5) * 0.25));
        col *= (1.0 + dGrass.w * 0.65) * hGrass;
        vec3 earth = mix(vec3(0.33,0.25,0.16), vec3(0.50,0.39,0.26), n2);

        // Dry sand above, dark and smooth where the tide has just left it.
        float wet = (1.0 - smoothstep(2.5, 3.9, vW.y + (big - 0.5) * 1.4)) * sand;
        vec3 beach = mix(vec3(0.74,0.63,0.44), vec3(0.88,0.79,0.60), n1 * 0.5 + big * 0.5) * (1.0 + dSand.w * 0.25) * hSand;
        beach = mix(beach, vec3(0.43,0.36,0.26) * (0.9 + 0.2 * n1), wet * 0.85);
        col = mix(col, beach, sand);

        float wob = (fb(p * 0.07) - 0.5) * 1.8, ruts = 0.0, lane = vA + wob * 0.5;
        for (int i = 0; i < 3; i++) { float c = 0.85 + float(i) * 1.85; ruts = max(ruts, 1.0 - smoothstep(0.22, 0.75, abs(abs(lane) - c))); }
        // On grass and sand the road is where others have driven before.
        col = mix(col, mix(col * 0.80, earth, 0.62 * (0.35 + 0.65 * ruts)), worn * (1.0 - sand));
        col *= 1.0 - ruts * way * sand * 0.20;
        vec3 grit = mix(vec3(0.38,0.30,0.21), vec3(0.58,0.48,0.35), n2 * 0.6 + n1 * 0.4) * (1.0 + dRoad.w * 0.9) * hRoad;
        vec2 pebble = stones(p * 3.2, stepFlat() * 3.2);
        grit *= mix(0.80, 1.08, smoothstep(0.02, 0.22, pebble.x)) * (0.82 + pebble.y * 0.36) * (1.0 - ruts * 0.12);
        col = mix(col, grit, loose);

        // Grey rock with black and brown weed near the water, and yellow lichen above.
        float weed = 0.0;
        if (r + fwidth(r) > 0.0) {
          float tone = smoothstep(0.12, 0.72, dot(rockFace(rockColour(vW, up, hgt), vW, up, length(vViewPosition), bend), vec3(0.4, 0.4, 0.2)));
          vec3 rock = mix(vec3(0.17,0.165,0.155), vec3(0.50,0.475,0.43), tone);
          rock = mix(rock, vec3(0.62,0.49,0.17), smoothstep(0.60, 0.70, fb(p * 0.8 + 3.0)) * smoothstep(3.6, 4.8, vW.y) * 0.22);
          weed = (1.0 - smoothstep(2.3, 3.3, vW.y + (n1 - 0.5) * 1.6)) * (1.0 - stoneWay * 0.7);
          rock = mix(rock, mix(vec3(0.085,0.080,0.045), vec3(0.24,0.20,0.08), n2), weed * 0.85);
          rock *= 1.0 - ruts * stoneWay * 0.14;
          col = mix(col, rock, r);
        }
        // Old tarmac with patches.
        vec3 black = mix(vec3(0.285,0.290,0.300), vec3(0.40,0.40,0.40), n1 * 0.45 + n2 * 0.55) * (1.0 + dRoad.w * 0.30) * mix(vec3(1.0), hRoad, 0.35);
        black *= (1.0 - smoothstep(0.60, 0.61, fb(floor(p * 0.22) * 3.7)) * 0.10) * (1.0 - ruts * 0.08);
        col = mix(col, black, tar);
        // The field of concrete at the radar station: slabs with tar between them, cracks with grass in them, oil and rust.
        vec2 q = p - vec2(${PAD.x.toFixed(1)}, ${PAD.z.toFixed(1)}), past = abs(q) - vec2(${PAD.half[0].toFixed(1)}, ${PAD.half[1].toFixed(1)});
        float pad = 1.0 - smoothstep(0.2, 1.1, max(past.x, past.y) + (n2 - 0.5) * 1.6);
        if (pad > 0.0) {
          vec2 cell = q / 6.0, id = floor(cell), side = abs(fract(cell) - 0.5) * 6.0;
          float own = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453), joint = smoothstep(2.90, 2.96, max(side.x, side.y));
          float crack = (1.0 - smoothstep(0.0, 0.016, abs(fb(p * 0.55 + own * 9.0) - 0.5))) * step(0.8, own) * (1.0 - smoothstep(25.0, 90.0, length(vViewPosition)));
          vec3 slab = mix(vec3(0.47,0.45,0.395), vec3(0.60,0.575,0.51), own * 0.5 + n1 * 0.5) * (0.90 + 0.20 * n2) * (1.0 + dRoad.w * 0.22);
          slab = mix(slab, vec3(0.34,0.33,0.30), smoothstep(0.56, 0.74, fb(p * 0.19 + 5.0)) * 0.6);
          slab = mix(slab, vec3(0.16,0.155,0.15), smoothstep(0.68, 0.76, fb(p * 0.42 + 11.0)) * 0.7);
          slab = mix(slab, vec3(0.13,0.13,0.125), joint * 0.85);
          slab = mix(slab, mix(vec3(0.15,0.14,0.11), vec3(0.24,0.33,0.12), smoothstep(0.5, 0.62, n1)), crack * 0.9);
          slab *= 1.0 - ruts * way * 0.20;
          col = mix(col, slab, pad); sand *= 1.0 - pad; r *= 1.0 - pad; tar = max(tar, pad);
        }
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.45));
        float gloss = max(wet * 0.55, weed * r * 0.5);
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.28, gloss);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        float close = 1.0 - smoothstep(70.0, 220.0, length(vViewPosition));
        vec2 tilt = mix(mix(dGrass.yz * 0.8, dSand.yz * 0.7 * (1.0 - wet * 0.6), sand), dRoad.yz * mix(0.9, 0.28, tar), max(tar, loose));
        normal = normalize(normal + (viewMatrix * vec4((vec3(tilt.x, 0.0, tilt.y) * (1.0 - r) + bend * 0.9 * r) * close, 0.0)).xyz);
        normal = dent(-vViewPosition, normal, hgt, r * 0.5);
      `);
    wetness(s, 'gloss * 0.4');
    shadeWith(s);
  };
  return { mat, name: 'aRoad', size: 4, data: roadKinds(track, [['tar', 'concrete'], ['dirt', 'shingle'], ['rock'], ['sand', 'wetsand', 'ford']]), masks };
}

/** The sea on a calm day. It follows the camera to the horizon, gets green where it is shallow, and breaks softly on the shore. */
function sea(track: Track, ground: THREE.Texture, phone: boolean): THREE.Mesh {
  const [round, rings] = phone ? [72, 34] : [112, 52];
  const [pos, idx]: number[][] = [[], []];
  for (let j = 0; j <= rings; j++) for (let i = 0; i < round; i++) {
    const far = j ? 3 * 860 ** ((j - 1) / (rings - 1)) : 0;
    pos.push(Math.cos((i / round) * Math.PI * 2) * far, 0, Math.sin((i / round) * Math.PI * 2) * far);
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < round; i++) {
    const [a, b] = [j * round + i, j * round + ((i + 1) % round)];
    idx.push(a, b, a + round, b, b + round, a + round);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const [hx, hz, y] = [track.world.halfX - 3, track.world.halfZ - 3, WATER_Y].map((n) => n.toFixed(2));
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uT: clock, uTile: { value: noiseTile() }, uSun: { value: SUN_DIR }, uGround: { value: ground } },
    vertexShader: /* glsl */ `
      varying vec3 vW; varying float vH; uniform float uT;
      #include <fog_pars_vertex>
      ${groundGlsl(track.world)}
      float swell(vec2 p){ return sin(dot(p, vec2(0.050, 0.021)) + uT * 0.85) * 0.15 + sin(dot(p, vec2(-0.031, 0.067)) + uT * 1.05) * 0.11 + sin(dot(p, vec2(0.115, -0.083)) - uT * 1.5) * 0.07; }
      void main(){
        vec3 w = position + vec3(cameraPosition.x, 0.0, cameraPosition.z);
        vec2 edge = abs(w.xz) - vec2(${hx}, ${hz});
        float open = max(edge.x, edge.y) > 0.0 ? 1.0 : smoothstep(0.4, 2.4, ${y} - groundAt(w.xz));
        vH = swell(w.xz) * open;
        w.y = ${y} + vH * (1.0 - smoothstep(300.0, 900.0, length(position.xz)));
        vW = w;
        vec4 mvPosition = viewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vW; varying float vH; uniform vec3 uSun; uniform sampler2D uTile; uniform float uT;
      #include <common>
      #include <fog_pars_fragment>
      ${groundGlsl(track.world)}
      float lace(vec2 p){ return texture2D(uTile, p * 0.045).g * 0.6 + texture2D(uTile, p * 0.11 + 0.3).g * 0.4; }
      float wave(vec2 p){ return texture2D(uTile, p * 0.021 + uT * vec2(0.010, 0.006)).r + 0.5 * texture2D(uTile, p * 0.057 - uT * vec2(0.012, -0.015)).r + 0.22 * texture2D(uTile, p * 0.17 + uT * vec2(-0.03, 0.02)).r; }
      void main(){
        vec2 p = vW.xz, edge = abs(p) - vec2(${hx}, ${hz});
        float depth = max(edge.x, edge.y) > 0.0 ? 6.0 : vW.y - groundAt(p), far = length(cameraPosition - vW), e = 0.35;
        float a = wave(p); vec2 s = vec2(a - wave(p + vec2(e, 0.0)), a - wave(p + vec2(0.0, e)));
        vec3 n = normalize(vec3(s.x, 0.17 + far * 0.0008, s.y)), v = normalize(cameraPosition - vW);
        // Sand shines through where it is shallow. Further out it is a deep blue with darker patches of weed.
        vec3 col = mix(vec3(0.20,0.47,0.44), vec3(0.035,0.235,0.300), smoothstep(0.1, 2.6, depth));
        col = mix(col, vec3(0.010,0.105,0.185), smoothstep(2.0, 7.5, depth));
        col *= 0.90 + 0.25 * smoothstep(0.35, 0.65, texture2D(uTile, p * 0.0031 + uT * 0.0006).r) + vH * 0.35;
        vec3 r = reflect(-v, n); r.y = abs(r.y);
        vec3 sky = mix(vec3(0.60,0.77,0.87), vec3(0.10,0.33,0.68), smoothstep(0.0, 0.55, r.y));
        col = mix(col, sky, min(0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 4.5), 0.62));
        col += vec3(1.0,0.94,0.80) * pow(max(dot(r, uSun), 0.0), 260.0) * 1.6;
        float bubbles = 1.0 - mix(lace(p + uT * vec2(0.4, 0.2)), lace(p * 1.3 - uT * vec2(0.3, 0.3) + 9.0), 0.5) * 1.5;
        float lap = sin(uT * 0.8 + texture2D(uTile, p * 0.011).r * 15.0);
        float much = 0.95 * (1.0 - smoothstep(0.02, 0.50 + lap * 0.28, depth));
        // Two lines of small breakers come in.
        much = max(much, 0.72 * (1.0 - smoothstep(0.9, 2.6, depth)) * smoothstep(0.82, 0.98, sin(depth * 4.2 + uT * 0.9 + texture2D(uTile, p * 0.008).r * 5.0)));
        much = max(much, smoothstep(0.24, 0.36, vH + (a - 0.86) * 0.25) * 0.4);
        float foam = smoothstep(1.0 - much, 1.26 - much, bubbles + 0.14) * (1.0 - smoothstep(500.0, 1500.0, far) * 0.6);
        col = mix(col, vec3(0.86,0.92,0.93), foam * 0.9);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 1.5;
  return mesh;
}

/** The land around the map: the fields behind it, the hills towards Strangford, and the shore of the Ards across the mouth of the lough. */
function beyond(track: Track): THREE.Mesh {
  const { reach, cell } = data;
  const n = (reach * 2) / cell + 1;
  const raw = new Int16Array(Uint8Array.from(atob(data.heights), (c) => c.charCodeAt(0)).buffer);
  const { halfX, halfZ } = track.world;
  const at = (i: number, j: number): XYZ => {
    const [x, z] = [i * cell - reach, j * cell - reach];
    const inside = Math.min(halfX - Math.abs(x), halfZ - Math.abs(z));
    return [x, raw[j * n + i] / 10 - (inside > 0 ? 9 : 0), z];
  };
  const [pos, col]: number[][] = [[], []];
  const c = new THREE.Color();
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) {
    const four = [at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1)];
    if (four.every(([x, , z]) => Math.abs(x) < halfX && Math.abs(z) < halfZ) || four.every((p) => p[1] < 1)) continue;
    // Each square is a field or two of its own colour.
    const tone = 0.5 + 0.5 * noise(i * 5.31 + 0.3, j * 7.77 + 0.6);
    c.set('#4f7a2b').lerp(new THREE.Color(tone > 0.72 ? '#a79a55' : '#7d9a45'), tone).multiplyScalar(0.72);
    for (const k of [0, 1, 2, 2, 1, 3]) { pos.push(...four[k]); const low = four[k][1] < 4; col.push(...(low ? [0.30, 0.27, 0.20] : [c.r, c.g, c.b])); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** The white tower with a red top on Angus Rock. It is the real one, more than twice as high so that people can see it from the headland. */
function lighthouse(): THREE.Group {
  const k = new Kit();
  const r = rng(4);
  for (let i = 0; i < 26; i++) {
    const [a, far] = [r() * 6.28, r() ** 0.6 * 46];
    k.add(new THREE.DodecahedronGeometry(5 + r() * 9, 1).scale(1.5, 0.3 + r() * 0.16, 1).rotateY(r() * 3), r() < 0.5 ? '#5a5750' : '#47443c', 'matte', new THREE.Matrix4().setPosition(Math.cos(a) * far * 1.6, 0.2, Math.sin(a) * far));
  }
  k.cyl(5.4, 5, [0, 4, 0], '#8b8880', 'matte', [0, 0, 0], 20);
  k.cyl(4.1, 23, [0, 17, 0], '#f2f1ea', 'matte', [0, 0, 0], 24, 3.1);
  k.cyl(3.1, 6, [0, 31.5, 0], '#c42a22', 'matte', [0, 0, 0], 24, 2.95);
  k.cyl(4.1, 0.6, [0, 34.7, 0], '#e9e7df', 'matte', [0, 0, 0], 20);
  for (let i = 0; i < 12; i++) k.cyl(0.09, 1.7, [Math.cos(i * 0.5236) * 3.9, 35.8, Math.sin(i * 0.5236) * 3.9], '#3a3f42', 'matte', [0, 0, 0], 4);
  k.add(new THREE.TorusGeometry(3.9, 0.1, 5, 24).rotateX(Math.PI / 2), '#3a3f42', 'matte', new THREE.Matrix4().setPosition(0, 36.6, 0));
  k.cyl(0.9, 2.2, [0, 36, 0], '#dfe3e2', 'matte', [0, 0, 0], 10);
  k.box([1.3, 2.4, 0.5], [0, 7.6, 4.2], '#2a3136');
  for (const y of [14, 21]) k.box([0.8, 1.3, 0.4], [0, y, 3.95 - (y - 6) * 0.04], '#2a3136');
  const g = k.build();
  g.position.set(ANGUS.x, WATER_Y, ANGUS.z);
  return g;
}

/** The radar station of the RAF: a Type 80 with its huge dish on a steel gantry, two height finders that nod, blocks of raw concrete, a fence, and the pillboxes that are still there. */
function radar(track: Track): { group: THREE.Group; tick: (t: number) => void } {
  const group = new THREE.Group();
  const spot = (x: number, z: number): XYZ => [PAD.x + x, track.heightAt(PAD.x + x, PAD.z + z), PAD.z + z];
  const put = (k: Kit, { x, z, yaw }: { x: number; z: number; yaw: number }): void => { const g = k.build(); g.position.set(PAD.x + x, PAD.y, PAD.z + z); g.rotation.y = yaw; group.add(g); };
  const [steel, concrete, dark, edge] = ['#59635c', '#99958a', '#76736a', '#aeaa9e'];
  const beam = (k: Kit, a: XYZ, b: XYZ, r: number, colour = steel): void => {
    const [u, v] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const way = v.clone().sub(u);
    k.add(new THREE.CylinderGeometry(r, r, way.length(), 6), colour, 'matte', new THREE.Matrix4().compose(u.add(v).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize()), new THREE.Vector3(1, 1, 1)));
  };
  /** A block of concrete that was cast in boards: a plinth, seams, buttresses, a roof slab that stands out, steel doors and slits with louvres. */
  const bunker = (k: Kit, [w, h, l]: readonly number[], doors: [x: number, side: number][]): Kit => {
    k.box([w, h, l], [0, h / 2 - 0.05, 0], concrete, 'matte', [0, 0, 0], 0.03).box([w + 0.5, 0.6, l + 0.5], [0, 0.1, 0], dark).box([w + 0.9, 0.42, l + 0.9], [0, h + 0.1, 0], edge).box([w - 0.6, 0.3, l - 0.6], [0, h + 0.4, 0], '#57564f');
    for (let y = 1.1; y < h - 0.2; y += 0.95) k.box([w + 0.03, 0.045, l + 0.03], [0, y, 0], dark);
    const n = Math.max(1, Math.round(w / 3.6));
    for (const s of [-1, 1]) {
      for (let i = 0; i <= n; i++) k.box([0.42, h - 0.1, 0.34], [(i / n - 0.5) * (w - 0.5), h / 2, s * (l / 2 + 0.1)], '#a39f94');
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n - 0.5) * (w - 0.5);
        if (doors.some(([at, side]) => side === s && Math.abs(at - x) < 1.9)) continue;
        k.box([1.7, 0.75, 0.1], [x, h * 0.68, s * (l / 2 + 0.03)], '#1e2424', 'matte', [0, 0, 0], 0);
        for (let j = 0; j < 4; j++) k.box([1.7, 0.05, 0.16], [x, h * 0.68 - 0.3 + j * 0.2, s * (l / 2 + 0.06)], '#4d5751', 'matte', [0.5, 0, 0], 0);
        // Rain has run down from every slit for seventy years.
        for (const o of [-0.6, 0.1, 0.55]) k.box([0.16, h * 0.4, 0.02], [x + o, h * 0.36, s * (l / 2 + 0.015)], '#6b6253', 'matte', [0, 0, 0], 0);
      }
    }
    for (const [x, s] of doors) k.box([2.5, 2.9, 0.3], [x, 1.45, s * (l / 2 + 0.06)], edge).box([1.9, 2.5, 0.34], [x, 1.3, s * (l / 2 + 0.08)], '#3c4b40').box([0.05, 2.5, 0.38], [x, 1.3, s * (l / 2 + 0.08)], '#20282b').box([1.9, 0.07, 0.4], [x, 1.5, s * (l / 2 + 0.07)], '#7c4a2c');
    return k;
  };
  const H = 11.4;
  const { dish: under, ops, power, north, south, guard, box1, box2, box3 } = STATION;
  const roof = under.size[1] + 0.5;
  const base = bunker(new Kit(), under.size, [[-3.4, 1], [3.4, -1]]);
  // Four legs of lattice that lean in, a deck with a rail around it, and stairs up to it.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    base.box([1.5, 0.7, 1.5], [sx * 4.3, roof + 0.2, sz * 3.7], dark);
    for (const [ox, oz] of [[0, 0], [0.75, 0], [0, 0.75], [0.75, 0.75]]) beam(base, [sx * (4.6 - ox), roof, sz * (4 - oz)], [sx * (3.3 - ox * 0.6), H - 0.3, sz * (3.1 - oz * 0.6)], 0.085);
    for (let i = 0; i < 6; i++) {
      const leg = (t: number, ox: number, oz: number): XYZ => [sx * lerp(4.6 - ox, 3.3 - ox * 0.6, t), lerp(roof, H - 0.3, t), sz * lerp(4 - oz, 3.1 - oz * 0.6, t)];
      beam(base, leg(i / 6, 0, 0), leg((i + 1) / 6, 0.75, 0), 0.045); beam(base, leg(i / 6, 0, 0.75), leg((i + 1) / 6, 0, 0), 0.045);
      beam(base, leg(i / 6, 0.75, 0), leg((i + 1) / 6, 0.75, 0.75), 0.045); beam(base, leg(i / 6, 0.75, 0.75), leg((i + 1) / 6, 0, 0.75), 0.045);
    }
  }
  for (const s of [-1, 1]) {
    beam(base, [-4, roof + 0.4, s * 3.6], [3.1, H - 0.5, s * 3], 0.1); beam(base, [4, roof + 0.4, s * 3.6], [-3.1, H - 0.5, s * 3], 0.1);
    beam(base, [s * 4.2, roof + 0.4, -3.4], [s * 3.2, H - 0.5, 2.8], 0.1); beam(base, [s * 4.2, roof + 0.4, 3.4], [s * 3.2, H - 0.5, -2.8], 0.1);
  }
  base.box([9.4, 0.28, 8.6], [0, H - 0.2, 0], '#4f5852').box([9.5, 0.5, 0.2], [0, H - 0.35, 4.3], steel).box([9.5, 0.5, 0.2], [0, H - 0.35, -4.3], steel);
  for (const y of [0.55, 1.1]) for (const s of [-1, 1]) { beam(base, [-4.7, H + y, s * 4.25], [4.7, H + y, s * 4.25], 0.04, '#c9b44a'); beam(base, [s * 4.7, H + y, -4.25], [s * 4.7, H + y, 4.25], 0.04, '#c9b44a'); }
  for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) beam(base, [i * 1.566 - 4.7, H, s * 4.25], [i * 1.566 - 4.7, H + 1.1, s * 4.25], 0.04, '#c9b44a');
  for (const s of [-0.5, 0.5]) beam(base, [-7, 0.1, 5.9 + s], [4, H - 0.2, 5.1 + s], 0.09);
  for (let i = 0; i < 26; i++) { const t = (i + 0.5) / 26; base.box([0.34, 0.06, 1.05], [lerp(-7, 4, t), lerp(0.1, H - 0.2, t), lerp(5.9, 5.1, t)], '#4f5852'); }
  // The pipe with the cables goes up through the middle.
  base.cyl(0.85, H - roof, [0, (H + roof) / 2, 0], '#6d756c', 'matte', [0, 0, 0], 14).cyl(2.7, 0.6, [0, H + 0.2, 0], '#646d66', 'matte', [0, 0, 0], 28);
  put(base, under);
  // The dish: a wide bent mesh on a frame, and the long feed in front of it.
  const dish = new Kit();
  const [W, T] = [12.4, 8];
  const face = (u: number, v: number): XYZ => [u * W, 1.1 + (v + 1) * T * 0.5, -1.9 + u * u * 3.1 + v * v * 0.75];
  const wires: number[] = [];
  const wire = (a: XYZ, b: XYZ): void => void wires.push(...a, ...b);
  for (let i = 0; i <= 44; i++) for (let j = 0; j < 8; j++) wire(face(i / 22 - 1, j / 4 - 1), face(i / 22 - 1, (j + 1) / 4 - 1));
  for (let j = 0; j <= 20; j++) for (let i = 0; i < 22; i++) wire(face(i / 11 - 1, j / 10 - 1), face((i + 1) / 11 - 1, j / 10 - 1));
  for (let i = 0; i <= 12; i++) {
    const u = i / 6 - 1;
    for (let j = 0; j < 4; j++) beam(dish, face(u, j / 2 - 1), face(u, (j + 1) / 2 - 1), 0.1, '#7f8a81');
    const back = (v: number): XYZ => { const [x, y, z] = face(u, v); return [x, y, z - 1.25 + Math.abs(u) * 0.7]; };
    beam(dish, back(-0.75), back(0.75), 0.07, '#6f7a70');
    for (const v of [-0.75, 0, 0.75]) beam(dish, back(v), face(u, v * 1.2), 0.05, '#6f7a70');
    if (i < 12) for (const v of [-0.75, 0.75]) { const [x, y, z] = face(u + 1 / 6, v); beam(dish, back(v), [x, y, z - 1.25 + Math.abs(u + 1 / 6) * 0.7], 0.08, '#6f7a70'); }
  }
  for (const v of [-1, 0, 1]) for (let i = 0; i < 12; i++) beam(dish, face(i / 6 - 1, v), face((i + 1) / 6 - 1, v), v ? 0.11 : 0.07, '#8a948a');
  // The cabin with the transmitter turns with it.
  dish.box([5.4, 2.5, 4.2], [0, 1.3, -1.6], '#6b766e', 'matte', [0, 0, 0], 0.05).box([5.6, 0.16, 4.4], [0, 2.6, -1.6], '#4f5852').box([1, 1.9, 0.1], [-1.6, 1.2, -3.72], '#3d4842').box([1.3, 0.7, 0.1], [1.2, 1.7, -3.72], '#1e2424');
  for (const x of [-2.2, -0.7, 0.8, 2.2]) dish.box([0.07, 2.4, 4.24], [x, 1.3, -1.6], '#59635c');
  beam(dish, [-1.6, 0.6, 0], [-1.6, 1.5, 6.1], 0.14); beam(dish, [1.6, 0.6, 0], [1.6, 1.5, 6.1], 0.14);
  dish.box([7.4, 0.5, 0.55], [0, 1.9, 6.2], '#c9c5b6');
  const turns = dish.build();
  // The mesh itself is thin enough to look through.
  const mesh = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)), new THREE.LineBasicMaterial({ color: '#a3aca2' }));
  turns.add(mesh);
  turns.position.set(PAD.x + under.x, PAD.y + H + 0.5, PAD.z + under.z);
  group.add(turns);
  // The height finders are tall and narrow, and nod.
  const nods: THREE.Group[] = [];
  for (const at of [north, south]) {
    const { x, z, yaw } = at;
    const top = at.size[1];
    const foot = bunker(new Kit(), at.size, [[0, 1]]).cyl(1.2, 1.4, [0, top + 0.9, 0], '#56625a');
    for (const s of [-1, 1]) beam(foot, [s * 1.1, top + 0.6, 0], [s * 1.1, top + 3.4, 0], 0.17);
    put(foot, at);
    const k = new Kit();
    for (let i = 0; i <= 10; i++) { const y = i * 0.72 - 3.6; for (let j = 0; j < 4; j++) beam(k, [j * 0.5 - 1, y, y * y * 0.07 + (j - 2) ** 2 * 0.06], [j * 0.5 - 0.5, y, y * y * 0.07 + (j - 1) ** 2 * 0.06], 0.045, '#8a948a'); }
    for (const s of [-1, 0, 1]) for (let i = 0; i < 10; i++) { const [y, y2] = [i * 0.72 - 3.6, i * 0.72 - 2.88]; beam(k, [s, y, y * y * 0.07 + s * s * 0.24], [s, y2, y2 * y2 * 0.07 + s * s * 0.24], 0.06, '#8a948a'); }
    beam(k, [0, 0, 0], [0, -0.3, 2.9], 0.07); k.box([0.5, 0.5, 0.7], [0, -0.3, 2.9], '#c9c5b6').box([2.3, 0.5, 0.7], [0, 0, -0.5], '#56625a');
    const g = k.build();
    g.position.set(PAD.x + x, PAD.y + top + 3.4, PAD.z + z);
    g.rotation.order = 'YXZ';
    g.rotation.y = yaw;
    group.add(g);
    nods.push(g);
  }
  // Below ground was the rest of it. Above it stand the operations block with its vents, and the power house with three chimneys.
  const main = bunker(new Kit(), ops.size, [[-9, -1], [6.2, -1], [0, 1]]);
  for (const x of [-11, -4, 3]) main.box([2.2, 1.6, 2.2], [x, 5.9, 1.4], '#8d897e').box([2.5, 0.2, 2.5], [x, 6.8, 1.4], edge).box([1.7, 0.9, 2.26], [x, 5.9, 1.4], '#2a3131', 'matte', [0, 0, 0], 0);
  main.box([8, 2.2, 5], [10, 6, -1], concrete).box([8.6, 0.35, 5.6], [10, 7.2, -1], edge);
  beam(main, [13, 7.3, -1], [13, 16, -1], 0.09); beam(main, [11.9, 13.6, -1], [14.1, 13.6, -1], 0.05); beam(main, [12.2, 15, -1], [13.8, 15, -1], 0.05);
  // A wall against blasts stands before each door.
  for (const x of [-9, 6.2]) main.box([4, 2.4, 0.5], [x, 1.15, -8], concrete);
  put(main, ops);
  const engines = bunker(new Kit(), power.size, [[-3.6, -1], [3.6, -1]]);
  for (const x of [-4.5, 0, 4.5]) engines.cyl(0.34, 3.4, [x, 7, 1.6], '#4a4038', 'matte', [0, 0, 0], 10).cyl(0.46, 0.2, [x, 8.6, 1.6], '#332c27', 'matte', [0, 0, 0], 10);
  for (const x of [-9.6, -12]) engines.cyl(1, 4.4, [x, 1.5, 0], '#7a5f45', 'matte', [Math.PI / 2, 0, 0], 16).box([0.4, 1, 3.4], [x, 0.3, 0], concrete);
  put(engines, power);
  put(bunker(new Kit(), guard.size, [[0, 1]]), guard);
  // The square pillboxes stand there to this day, painted by people from the village.
  for (const [i, at] of [box1, box2, box3].entries()) {
    const k = new Kit().box([4.2, 2.9, 4.2], [0, 1.1, 0], ['#8f8c82', '#9a958a'][i % 2], 'matte', [0, 0, 0], 0.06).box([4.7, 0.4, 4.7], [0, 2.7, 0], '#a5a196');
    for (const a of [0, 1, 2, 3]) k.box([1.5, 0.45, 0.14], [Math.sin(a * 1.5708) * 2.08, 1.6, Math.cos(a * 1.5708) * 2.08], '#15181a', 'matte', [0, a * 1.5708, 0], 0);
    for (const [s, colour] of [[-1.2, '#d94f8a'], [-0.4, '#2aa7c9'], [0.5, '#f0b429'], [1.3, '#5bb04a']] as const) k.ball(0.55, [s, 0.75, 2.02], colour, 'matte', [1, 1, 0.14]);
    put(k, at);
  }
  // A fence of bent concrete posts and wire goes around it, open where the track goes through.
  const fence = new Kit();
  const line: number[] = [];
  const [hx, hz] = PAD.half;
  const corners: [number, number][] = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz], [-hx, -hz]];
  for (let c = 0; c < 4; c++) {
    const [[x0, z0], [x1, z1]] = [corners[c], corners[c + 1]];
    const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 4);
    const [ox, oz] = [Math.sign(z1 - z0), -Math.sign(x1 - x0)];
    let last: XYZ | null = null;
    for (let i = 0; i <= n; i++) {
      const [x, y, z] = spot(lerp(x0, x1, i / n), lerp(z0, z1, i / n));
      if (track.edgeAt(x, z) < 3) { last = null; continue; }
      const at: XYZ = [x - PAD.x, y - PAD.y, z - PAD.z];
      fence.box([0.2, 2.9, 0.2], [at[0], at[1] + 1.1, at[2]], '#a29e92');
      beam(fence, [at[0], at[1] + 2.5, at[2]], [at[0] + ox * 0.5, at[1] + 3.05, at[2] + oz * 0.5], 0.09, '#a29e92');
      if (last) {
        for (const h of [0.25, 0.9, 1.55, 2.2, 2.5]) line.push(last[0], last[1] + h, last[2], at[0], at[1] + h, at[2]);
        for (const t of [0.3, 0.6, 1]) line.push(last[0] + ox * 0.5 * t, last[1] + 2.5 + 0.55 * t, last[2] + oz * 0.5 * t, at[0] + ox * 0.5 * t, at[1] + 2.5 + 0.55 * t, at[2] + oz * 0.5 * t);
        for (let m = 0; m < 9; m++) for (const [u, v] of [[0.25, 2.5], [2.5, 0.25]]) line.push(lerp(last[0], at[0], m / 9), last[1] + u, lerp(last[2], at[2], m / 9), lerp(last[0], at[0], (m + 1) / 9), at[1] + v, lerp(last[2], at[2], (m + 1) / 9));
      }
      last = at;
    }
  }
  put(fence, { x: 0, z: 0, yaw: 0 });
  const wireFence = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3)), new THREE.LineBasicMaterial({ color: '#8b918d', transparent: true, opacity: 0.55 }));
  wireFence.position.set(PAD.x, PAD.y, PAD.z);
  group.add(wireFence);
  return {
    group,
    // The real dish turned four times a minute.
    tick: (t) => { turns.rotation.y = t * 0.42; nods.forEach((g, i) => (g.rotation.x = -0.25 + Math.sin(t * 1.3 + i * 2) * 0.3)); },
  };
}

/** Everything that is merged into one mesh for each patch of land, so that what is behind the camera costs nothing. */
class Patches {
  private readonly all = new Map<string, THREE.BufferGeometry[]>();
  add(x: number, z: number, geo: THREE.BufferGeometry): void {
    const key = `${Math.floor(x / 240)},${Math.floor(z / 240)}`;
    this.all.get(key)?.push(geo) ?? this.all.set(key, [geo]);
  }
  build(mat: THREE.Material): THREE.Mesh[] {
    return [...this.all.values()].map((list) => {
      const mesh = new THREE.Mesh(mergeGeometries(list), mat);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      return mesh;
    });
  }
}
/** Triangles in one colour each. */
function soup(pos: number[], colour: (i: number) => THREE.Color): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const col = new Float32Array(pos.length);
  for (let i = 0; i < pos.length / 9; i++) for (let k = 0; k < 3; k++) colour(i).toArray(col, i * 9 + k * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/** The white house on the Killard road, as it really looks: roughcast walls, a slate roof with red edges, a porch of its own, palms in the garden and a wall of grey stones. */
function home(track: Track): THREE.Group {
  const k = new Kit();
  const [l, w] = HOME.half;
  const { eaves, ridge } = HOME;
  const r = rng(19);
  const [white, slate, terra, brick, black, glass, wood] = ['#f1eee6', '#474c55', '#b4603f', '#9a4a34', '#1d1f21', '#26323a', '#a8642c'];
  const y0 = track.heightAt(HOME.x, HOME.z);
  const down = (x: number, z: number): number => track.heightAt(HOME.x + x, HOME.z + z) - y0;
  const turn = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  /** A house with two gables, whose ridge lies along X when it is not turned. */
  const gabled = (half: number, wide: number, low: number, top: number): THREE.BufferGeometry => {
    const s = new THREE.Shape([[-wide, -1.4], [wide, -1.4], [wide, low], [0, top], [-wide, low]].map(([a, b]) => new THREE.Vector2(a, b)));
    return new THREE.ExtrudeGeometry(s, { depth: half * 2, bevelEnabled: false }).translate(0, 0, -half).rotateY(Math.PI / 2);
  };
  /** Both sides of a roof, in rows of slates, with a red edge over each gable. */
  const roof = (half: number, wide: number, low: number, top: number, put: THREE.Matrix4): void => {
    const pitch = Math.atan2(top - low, wide);
    const long = Math.hypot(top - low, wide) + 0.35;
    const rows = Math.round(long / 0.34);
    for (const s of [-1, 1]) for (let i = 0; i < rows; i++) {
      const at = (i + 0.5) / rows * long;
      const m = (len: number, x: number, thick: number, lift: number, deep: number): THREE.Matrix4 => put.clone().multiply(turn(x, top + 0.1 - at * Math.sin(pitch) + lift, s * at * Math.cos(pitch), s * (pitch - 0.05))).multiply(new THREE.Matrix4().makeScale(len, thick, deep));
      const tone = new THREE.Color(slate).multiplyScalar(0.88 + r() * 0.24).getStyle();
      k.add(new THREE.BoxGeometry(1, 1, 1), tone, 'matte', m(half * 2 + 0.36, 0, 0.07, 0, long / rows + 0.05));
      for (const e of [-1, 1]) k.add(new THREE.BoxGeometry(1, 1, 1), terra, 'matte', m(0.2, e * (half + 0.2), 0.16, 0.02, long / rows + 0.05));
    }
    k.add(new THREE.BoxGeometry(half * 2 + 0.5, 0.14, 0.3), terra, 'matte', put.clone().multiply(turn(0, top + 0.17, 0)));
  };
  k.add(gabled(l, w, eaves, ridge), white, 'matte');
  roof(l, w, eaves, ridge, new THREE.Matrix4());
  k.box([l * 2 + 0.06, 0.5, w * 2 + 0.06], [0, 0.05, 0], '#a9a59b');
  // Gutters and pipes are black.
  for (const s of [-1, 1]) { k.box([l * 2 + 0.3, 0.13, 0.15], [0, eaves - 0.16, s * (w + 0.3)], black); for (const e of [-1, 1]) k.cyl(0.05, eaves, [e * (l - 0.2), eaves / 2, s * (w + 0.1)], black, 'matte', [0, 0, 0], 6); }
  /** A window with a white frame, a bar and a sill. `side` is the wall that it is in: the road is at 'e'. */
  const window = (side: 'e' | 'w' | 'n' | 's', along: number, y: number, wide: number, high: number): void => {
    const [x, z, yaw] = { e: [l, along, Math.PI / 2], w: [-l, along, -Math.PI / 2], s: [along, w, 0], n: [along, -w, Math.PI] }[side];
    const at = turn(x, y, z, 0, yaw);
    const part = (size: XYZ, pos: XYZ, colour: string, finish: 'matte' | 'glass' = 'matte'): void => void k.add(new THREE.BoxGeometry(...size), colour, finish, at.clone().multiply(turn(...pos)));
    part([wide + 0.2, high + 0.2, 0.08], [0, 0, 0.02], '#fbfaf6');
    part([wide, high, 0.06], [0, 0, 0.05], glass, 'glass');
    part([0.06, high, 0.05], [0, 0, 0.08], '#fbfaf6'); part([wide, 0.06, 0.05], [0, high * 0.16, 0.08], '#fbfaf6');
    part([wide + 0.4, 0.1, 0.22], [0, -high / 2 - 0.12, 0.08], '#c9c5ba');
  };
  // The gable towards the road: one window upstairs on the left, and one below.
  window('e', 0.75, 4.25, 1.05, 1.15); window('e', -0.7, 1.55, 1.5, 1.25);
  window('s', -0.6, 1.6, 0.7, 0.9); window('s', -3.4, 1.55, 1.3, 1.2);
  for (const x of [-4, -0.5, 3.4]) window('n', x, 1.55, 1.3, 1.2);
  window('w', 0, 4.2, 1, 1.1); window('w', -1, 1.55, 1.3, 1.2);
  // The porch stands on the south side, near the road.
  const porch = turn(3.2, 0, w + 0.9, 0, Math.PI / 2);
  k.add(gabled(1.15, 1.25, 2.15, 3.2), white, 'matte', porch);
  roof(1.15, 1.25, 2.15, 3.2, porch);
  k.box([1.02, 1.98, 0.1], [3.2, 1.05, w + 2.06], '#fbfaf6').box([0.86, 1.9, 0.14], [3.2, 1.02, w + 2.07], wood).box([0.4, 0.5, 0.16], [3.2, 1.5, w + 2.08], glass, 'glass').box([1.5, 0.16, 0.7], [3.2, 0.06, w + 2.4], '#a9a59b');
  // The chimney of red brick with two pots, and an aerial on it.
  const c = l - 0.75;
  for (let i = 0; i < 9; i++) k.box([0.72, 0.2, 1.25], [c, ridge - 0.5 + i * 0.21, 0], i % 2 ? brick : '#a8553c', 'matte', [0, 0, 0], 0);
  k.box([0.9, 0.16, 1.43], [c, ridge + 1.4, 0], '#8b4431');
  for (const z of [-0.32, 0.32]) k.cyl(0.17, 0.55, [c, ridge + 1.75, z], '#c27a4e', 'matte', [0, 0, 0], 10, 0.13);
  k.cyl(0.03, 2.3, [c - 0.45, ridge + 1.9, 0.4], '#c9ccce', 'matte', [0, 0, 0], 5).box([1.5, 0.03, 0.03], [c - 0.45, ridge + 3, 0.4], '#c9ccce');
  for (let i = 0; i < 6; i++) k.box([0.03, 0.03, 0.9 - i * 0.07], [c - 1.1 + i * 0.25, ridge + 3, 0.4], '#c9ccce');
  // The wall: stones of every size with flat ones on top, and gateposts with pointed caps.
  const wx = WALL.x - HOME.x;
  const grey = ['#8d8b84', '#9b988f', '#7c7a74', '#a5a199', '#86827a'];
  for (const [from, to] of WALL.runs) for (let z = from - HOME.z; z < to - HOME.z; z += 0.62) {
    const y = down(wx, z);
    for (let i = 0; i < 4; i++) k.box([0.42 + r() * 0.1, 0.29, 0.5 + r() * 0.2], [wx, y + 0.02 + i * 0.27, z + (i % 2) * 0.3], grey[Math.floor(r() * 5)], 'matte', [0, (r() - 0.5) * 0.12, 0], 0.05);
    k.box([0.62, 0.1, 0.64], [wx, y + 1.14, z + 0.15], grey[Math.floor(r() * 5)], 'matte', [0, 0, 0], 0.02);
  }
  const post = (z: number, high: number, wide: number): void => { const y = down(wx, z); k.box([wide, high, wide], [wx, y + high / 2, z], '#a29e94', 'matte', [0, 0, 0], 0.03).box([wide + 0.14, 0.1, wide + 0.14], [wx, y + high, z], '#b3afa4'); k.add(new THREE.ConeGeometry(wide * 0.78, 0.34, 4).rotateY(Math.PI / 4), '#b3afa4', 'matte', turn(wx, y + high + 0.22, z)); };
  const gate = (from: number, to: number, colour: string, high: number): void => {
    const y = down(wx, (from + to) / 2);
    for (const h of [0.2, high * 0.5, high]) k.box([0.05, 0.05, to - from], [wx, y + h, (from + to) / 2], colour);
    for (let z = from + 0.1; z < to; z += high > 1.1 ? 0.9 : 0.14) k.box([0.03, high - 0.1, 0.03], [wx, y + high / 2 + 0.1, z], colour, 'matte', [0, 0, 0], 0);
  };
  const g = (z: number): number => z - HOME.z;
  // The big gate is at the north end, and the small one leads to the porch.
  post(g(-981.5), 1.7, 0.6); post(g(-977), 1.7, 0.6); gate(g(-981.2), g(-977.3), '#7f8a86', 1.2);
  post(g(-957), 1.45, 0.45); post(g(-955.4), 1.45, 0.45); gate(g(-956.8), g(-955.6), '#22262a', 1.05);
  // What is left of the wall where everybody flies through it.
  for (let i = 0; i < 46; i++) { const [x, z] = [wx - 1 + (r() - 0.5) * 5, g(-954.6) + r() * 15]; k.box([0.3 + r() * 0.3, 0.2 + r() * 0.15, 0.3 + r() * 0.35], [x, down(x, z) + 0.06, z], grey[Math.floor(r() * 5)], 'matte', [r(), r() * 3, r()], 0.05); }
  // A pole with wires on the verge, a caravan behind the house, and the path to the door.
  for (const z of [g(-994), g(-912)]) { const y = down(wx + 2.2, z); k.cyl(0.13, 9, [wx + 2.2, y + 4.3, z], '#5b4936', 'matte', [0, 0, 0], 8, 0.1).box([1.5, 0.1, 0.1], [wx + 2.2, y + 8.3, z], '#5b4936'); }
  for (const s of [-0.6, 0, 0.6]) k.add(new THREE.CylinderGeometry(0.018, 0.018, 82, 4).rotateX(Math.PI / 2), black, 'matte', turn(wx + 2.2 + s, (down(wx + 2.2, g(-994)) + down(wx + 2.2, g(-912))) / 2 + 8.3, g(-953)));
  const cy = down(-3, -9.5);
  k.box([5, 1.75, 2.1], [-3, cy + 1.45, -9.5], '#ece9df', 'matte', [0, 0, 0], 0.25).box([5.02, 0.22, 2.12], [-3, cy + 1.05, -9.5], '#6f8f9f').box([3.2, 0.6, 2.14], [-3.2, cy + 1.75, -9.5], glass, 'glass');
  for (const z of [-10.5, -8.5]) k.add(new THREE.CylinderGeometry(0.33, 0.33, 0.2, 14).rotateX(Math.PI / 2), black, 'matte', turn(-3, cy + 0.33, z));
  // Cabbage palms: a few bare stems, each with a ball of long stiff leaves.
  const leaf = ['#5d7a35', '#6f8c3f', '#4c682d', '#87994f'];
  for (const [px, pz, high] of PALMS) {
    const [x, z] = [px - HOME.x, pz - HOME.z];
    const y = down(x, z);
    for (let n = 0; n < 2 + Math.floor(r() * 2); n++) {
      const [a, lean, h] = [r() * 6.28, 0.25 + r() * 0.7, high * (0.72 + r() * 0.34)];
      const top = new THREE.Vector3(x + Math.cos(a) * lean, y + h, z + Math.sin(a) * lean);
      const foot = new THREE.Vector3(x, y - 0.2, z);
      k.add(new THREE.CylinderGeometry(0.1, 0.15, top.distanceTo(foot), 7), '#7d7060', 'matte', new THREE.Matrix4().compose(foot.clone().add(top).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(foot).normalize()), new THREE.Vector3(1, 1, 1)));
      for (let i = 0; i < 64; i++) {
        const [b, up] = [i * 2.39996, 1.25 - (i / 64) * 2];
        const way = new THREE.Vector3(Math.cos(b) * Math.cos(up), Math.sin(up), Math.sin(b) * Math.cos(up));
        k.add(new THREE.ConeGeometry(0.055, 1, 3).translate(0, 0.5, 0), leaf[i % 4], 'matte', new THREE.Matrix4().compose(top, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way), new THREE.Vector3(1, 1.15 + r() * 0.35, 0.5)));
      }
    }
  }
  const out = k.build();
  out.position.set(HOME.x, y0, HOME.z);
  return out;
}

/** The houses of Ballyhornan and the farms along the road, where they really stand: white or grey walls, slate roofs, chimneys and windows. */
function houses(track: Track, free: (x: number, z: number, r: number) => boolean): THREE.Mesh[] {
  const out = new Patches();
  const r = rng(21);
  const walls = ['#e8e4da', '#efece4', '#d9cfba', '#cfd0cc', '#e5d9c0', '#b9b2a4'].map((c) => new THREE.Color(c));
  const roofs = ['#4a4f57', '#565a60', '#3f444b', '#7a4a3c'].map((c) => new THREE.Color(c));
  const footing = new THREE.Color('#5d5a53');
  const [glass, frame] = [new THREE.Color('#232b31'), new THREE.Color('#8b3d2e')];
  for (const h of HOUSES) {
    const size = Math.hypot(h.wide, h.long) / 2;
    if (!free(h.x, h.z, size + 1) || offPad(h.x, h.z) < 16) { r(); continue; }
    // At two thirds of their size on the ground, real houses would be too low for real cars.
    const shed = h.wide * h.long < 24 || h.long > 26;
    const high = shed ? 2.7 + Math.min(2.4, h.wide * 0.18) : r() < 0.35 ? 5.2 : 3.1;
    const [w, l] = [h.wide / 2, h.long / 2];
    const [sin, cos] = [Math.sin(h.yaw), Math.cos(h.yaw)];
    const ground = [[-w, -l], [w, -l], [-w, l], [w, l]].map(([a, b]) => track.heightAt(h.x + a * cos + b * sin, h.z - a * sin + b * cos));
    const y = Math.max(...ground) + 0.15;
    const foot = Math.min(...ground) - 0.6 - y;
    const ridge = high + w * 0.72;
    const at = (a: number, u: number, b: number): number[] => [h.x + a * cos + b * sin, y + u, h.z - a * sin + b * cos];
    const pos: number[] = [];
    const tints: THREE.Color[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[], t: THREE.Color): void => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); tints.push(t, t); };
    const wall = walls[Math.floor(r() * walls.length)];
    const roof = roofs[shed && r() < 0.5 ? 3 : Math.floor(r() * 3)];
    for (const s of [-1, 1]) {
      // On a steep place it stands on a wall of stones.
      const low = Math.max(foot, -0.9);
      for (const [a, b, t] of low > foot ? [[low, high, wall], [foot, low, footing]] as const : [[foot, high, wall]] as const) {
        quad(at(s * w, a, s * l), at(s * w, a, -s * l), at(s * w, b, -s * l), at(s * w, b, s * l), t);
        quad(at(-s * w, a, s * l), at(s * w, a, s * l), at(s * w, b, s * l), at(-s * w, b, s * l), t);
      }
      pos.push(...at(-s * w, high, s * l), ...at(s * w, high, s * l), ...at(0, ridge, s * l)); tints.push(wall);
      const [e, o] = [w + 0.35, l + 0.3];
      quad(at(s * e, high - 0.25, s * o), at(s * e, high - 0.25, -s * o), at(0, ridge + 0.14, -s * o), at(0, ridge + 0.14, s * o), roof);
      quad(at(s * e, high - 0.4, -s * o), at(s * e, high - 0.4, s * o), at(0, ridge, s * o), at(0, ridge, -s * o), roof);
      if (shed) { quad(at(-1.4, 0, s * l + s * 0.03), at(1.4, 0, s * l + s * 0.03), at(1.4, 2.4, s * l + s * 0.03), at(-1.4, 2.4, s * l + s * 0.03), s > 0 ? frame : wall); continue; }
      for (let f = 0; f < (high > 4 ? 2 : 1); f++) for (let i = 0, n = Math.max(1, Math.floor(l / 1.7)); i < n; i++) {
        const b = ((i + 0.5) / n) * l * 2 - l;
        const door = !f && i === Math.floor(n / 2) && s > 0;
        const [lo, hi, half, x] = [f * 2.5 + (door ? 0 : 0.95), f * 2.5 + 2.15, door ? 0.5 : 0.6, s * (w + 0.03)];
        quad(at(x, lo, b + s * half), at(x, lo, b - s * half), at(x, hi, b - s * half), at(x, hi, b + s * half), door ? frame : glass);
      }
      // A chimney at each end.
      const [c, q] = [0.38, s * (l - 0.5)];
      for (const [a, b, a2, b2] of [[c, c, c, -c], [c, -c, -c, -c], [-c, -c, -c, c], [-c, c, c, c]]) quad(at(a, ridge - 0.8, q + b), at(a2, ridge - 0.8, q + b2), at(a2, ridge + 1, q + b2), at(a, ridge + 1, q + b), walls[5]);
    }
    out.add(h.x, h.z, soup(pos, (i) => tints[i]));
  }
  return out.build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
}

/** One ridge of the shore, 1 m long, wide and high: some beds of hard sandstone on their edges with soft slate worn out between them. */
function ridge(seed: number, phone: boolean): THREE.BufferGeometry {
  const r = rng(seed * 31 + 3);
  const [pos, col]: number[][] = [[], []];
  const beds = phone ? 3 : 5;
  const n = phone ? 5 : 9;
  const DIP = 0.34;
  const c = new THREE.Color();
  for (let b = 0; b < beds; b++) {
    const [lo, hi] = [b / beds - 0.5, (b + 0.62 + r() * 0.36) / beds - 0.5];
    const [from, to] = [-0.5 + r() * 0.16, 0.5 - r() * 0.16];
    const most = 0.55 + r() * 0.45;
    // The top of each bed is broken into steps, where blocks have fallen out along the joints.
    let step = most;
    const tops = Array.from({ length: n + 1 }, (_, i) => { if (r() < 0.45) step = most * (0.5 + r() * 0.5); const end = Math.min(i, n - i) / n; return step * Math.min(1, 0.22 + end * 4.2); });
    const row = (i: number): number[][] => {
      const z = from + (to - from) * (i / n) + (i % n ? (r() - 0.5) * 0.05 : 0);
      const [h, j] = [tops[i], (r() - 0.5) * 0.035];
      return [[lo + j, -0.9, z], [lo + j + h * DIP, h, z], [hi + j + h * DIP, h * (0.9 + r() * 0.1), z], [hi + j, -0.9, z]];
    };
    let last = row(0);
    const shade = 0.72 + r() * 0.5;
    const face = (...t: number[][]): void => { c.set('#ffffff').multiplyScalar(shade * (0.92 + r() * 0.16)); for (const p of t) { pos.push(...p); col.push(c.r, c.g, c.b); } };
    const cap = (q: number[][], turn: boolean): void => { const [p0, p1, p2, p3] = q; if (turn) { face(p0, p2, p1); face(p0, p3, p2); } else { face(p0, p1, p2); face(p0, p2, p3); } };
    cap(last, false);
    for (let i = 1; i <= n; i++) {
      const next = row(i);
      for (let k = 0; k < 3; k++) { face(last[k], next[k], last[k + 1]); face(last[k + 1], next[k], next[k + 1]); }
      last = next;
    }
    cap(last, true);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}
/** The rocks of the shore, in one draw for each shape and patch of land. */
function shoreline(ways: readonly Way[], phone: boolean): THREE.Object3D[] {
  const shapes = Array.from({ length: SHAPES }, (_, i) => ridge(i, phone));
  const mat = rockMaterial(1, false, 'shore');
  mat.side = THREE.DoubleSide;
  const all = new Map<string, Ridge[]>();
  for (const q of shoreRocks(ways)) { const key = `${q.shape},${Math.floor(q.x / 300)},${Math.floor(q.z / 300)}`; (all.get(key) ?? all.set(key, []).get(key)!).push(q); }
  const [m, up] = [new THREE.Matrix4(), new THREE.Vector3(0, 1, 0)];
  return [...all.values()].map((list) => {
    const geo = shapes[list[0].shape].clone();
    geo.setAttribute('aLight', new THREE.InstancedBufferAttribute(new Float32Array(list.length * 2).fill(1), 2));
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((q, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(q.x, q.y - 0.15, q.z), new THREE.Quaternion().setFromAxisAngle(up, q.yaw), new THREE.Vector3(q.wide, q.high, q.long))));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  });
}

/** One length of hedge, 2.5 m along z: blackthorn and hawthorn that the wind from the sea has trimmed. */
function hedgerow(seed: number, phone: boolean): THREE.BufferGeometry {
  const r = rng(seed + 60);
  const leaves = new Leaves();
  const [dark, light] = [new THREE.Color('#22390f'), new THREE.Color(['#7d9c36', '#6a8f2c', '#8f9a3e'][seed % 3])];
  for (let i = 0, n = phone ? 12 : 34; i < n; i++) {
    const a = (i / n) * Math.PI * 1.1 - 0.16 + (r() - 0.5) * 0.3;
    const d = new THREE.Vector3(Math.cos(a), Math.max(0.05, Math.sin(a)), (r() - 0.5) * 0.5).normalize();
    const at = new THREE.Vector3(Math.cos(a) * 0.95, 0.35 + Math.max(0, Math.sin(a)) * (1.15 + r() * 0.35), (((i * 7) % n) / n - 0.5) * 2.7);
    const size = (phone ? 1.5 : 0.95) * (0.8 + r() * 0.5);
    leaves.sprig(at, d, d.clone().add(new THREE.Vector3(r() - 0.5, r() - 0.3, r() - 0.5)).normalize(), new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), size, size, dark.clone().lerp(light, Math.min(1, at.y * 0.45 + r() * 0.35)), false);
  }
  return leaves.build();
}

/** Hedges and dry walls around the real fields. */
function bounds(track: Track, free: (x: number, z: number, r: number) => boolean, phone: boolean, wind: THREE.IUniform<number>): THREE.Object3D[] {
  const out = new Patches();
  const green = new Map<string, THREE.Matrix4[]>();
  const STEP = phone ? 5 : 2.5;
  const r = rng(9);
  const [leaf, pale, stone, light] = ['#2f4a1c', '#5d7a2c', '#6c6961', '#a19c8f'].map((c) => new THREE.Color(c));
  const seen = new Set<string>();
  for (const { kind, line } of BOUNDS) {
    const wall = kind === 'wall';
    for (let s = 1; s < line.length; s++) {
      const [[x0, z0], [x1, z1]] = [line[s - 1], line[s]];
      const long = Math.hypot(x1 - x0, z1 - z0);
      // Two fields share most of their edges, but only one hedge.
      const key = `${Math.round((x0 + x1) / 12)},${Math.round((z0 + z1) / 12)}`;
      if (seen.has(key) || long < 1) continue;
      seen.add(key);
      const n = Math.max(1, Math.round(long / STEP));
      const [tx, tz] = [(x1 - x0) / long, (z1 - z0) / long];
      const pos: number[] = [];
      const row = (i: number): number[][] | null => {
        const [x, z] = [lerp(x0, x1, i / n), lerp(z0, z1, i / n)];
        if (!free(x, z, 1.4)) return null;
        const y = track.heightAt(x, z);
        if (y < 3.2 || offPad(x, z) < 4 || Math.abs(track.heightAt(x + 1.5, z) - track.heightAt(x - 1.5, z)) + Math.abs(track.heightAt(x, z + 1.5) - track.heightAt(x, z - 1.5)) > 2.6) return null;
        const big = noise(x * 0.21, z * 0.21);
        const [h, w] = wall ? [1.05 + big * 0.12, 0.36] : [1.5 + big * 0.75 + r() * 0.35, 0.75 + big * 0.25 + r() * 0.2];
        return [[-w, -0.4], [-w * (wall ? 0.8 : 1.15), h * 0.55], [-w * 0.55, h], [w * 0.55, h * (wall ? 1 : 0.94 + r() * 0.1)], [w * (wall ? 0.8 : 1.15), h * 0.55], [w, -0.4]].map(([o, u]) => [x - tz * o, y + u, z + tx * o]);
      };
      let last = row(0);
      for (let i = 1; i <= n; i++) {
        const next = row(i);
        if (last && next && !wall) {
          const [p, q] = [new THREE.Vector3(...last[0]).add(new THREE.Vector3(...last[5])).multiplyScalar(0.5), new THREE.Vector3(...next[0]).add(new THREE.Vector3(...next[5])).multiplyScalar(0.5)];
          const along = q.clone().sub(p);
          const m = new THREE.Matrix4().lookAt(along, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
          m.scale(new THREE.Vector3(1, 0.85 + r() * 0.3, along.length() / 2.5)).setPosition(p.add(q).multiplyScalar(0.5).setY((p.y + q.y) / 2 + 0.3));
          const key = `${Math.floor(x0 / 160)},${Math.floor(z0 / 160)}`;
          (green.get(key) ?? green.set(key, []).get(key)!).push(m);
        }
        if (last && next) for (let k = 0; k < 5; k++) pos.push(...last[k], ...last[k + 1], ...next[k], ...next[k], ...last[k + 1], ...next[k + 1]);
        last = next;
      }
      if (pos.length) out.add((x0 + x1) / 2, (z0 + z1) / 2, soup(pos, (i) => { const t = 0.5 + 0.5 * noise(i * 1.9 + s, x0 * 0.1); return wall ? stone.clone().lerp(light, t) : leaf.clone().lerp(pale, t * (i % 10 > 2 && i % 10 < 7 ? 1 : 0.45)); }));
    }
  }
  // Near the camera the hedges have leaves.
  const reach = phone ? 90 : 210;
  const mat = fadeAt(plantMaterial(wind), reach);
  const rows = [0, 1, 2].map((i) => hedgerow(i, phone));
  const leafy = [...green].flatMap(([key, list]) => {
    const [cx, cz] = key.split(',').map((n) => (+n + 0.5) * 160);
    return rows.map((row, v) => {
      const mine = list.filter((_, i) => i % 3 === v);
      const geo = row.clone();
      geo.setAttribute('aLight', new THREE.InstancedBufferAttribute(new Float32Array(mine.length * 2).fill(1), 2));
      const mesh = new THREE.InstancedMesh(geo, mat, mine.length);
      mine.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      // The level of detail is told by the middle of the patch, while the hedges stay where they are.
      mesh.position.set(-cx, 0, -cz);
      const lod = new THREE.LOD().addLevel(mesh, 0).addLevel(new THREE.Object3D(), reach + 130);
      lod.position.set(cx, 0, cz);
      return lod;
    });
  });
  return [...out.build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide })), ...leafy];
}

/** The roads that are there in real life and not on the track. */
function lanes(track: Track): THREE.Mesh[] {
  const out = new Patches();
  const [tar, dirt] = ['#4a4b4c', '#8a7553'].map((c) => new THREE.Color(c));
  for (const { tar: hard, line } of LANES) {
    const half = hard ? 2.9 : 1.6;
    for (let s = 1; s < line.length; s++) {
      const [[x0, z0], [x1, z1]] = [line[s - 1], line[s]];
      const long = Math.hypot(x1 - x0, z1 - z0) || 1;
      const [tx, tz] = [(x1 - x0) / long, (z1 - z0) / long];
      const n = Math.max(1, Math.round(long / 3));
      const pos: number[] = [];
      for (let i = 0; i < n; i++) {
        const four = [[i, -1], [i, 1], [i + 1, -1], [i + 1, 1]].map(([k, o]) => { const [x, z] = [lerp(x0, x1, k / n) - tz * o * half, lerp(z0, z1, k / n) + tx * o * half]; return [x, track.heightAt(x, z) + 0.05, z]; });
        if (four.some(([x, , z]) => Math.abs(x) > track.world.halfX - 2 || Math.abs(z) > track.world.halfZ - 2) || track.maskAt(four[0][0], four[0][2], 0) > 0.4 || four.some(([x, , z]) => offPad(x, z) < 1 || track.edgeAt(x, z) < (cover(x, z)[0] > 0.2 ? 14 : 3)) || Math.abs(four[0][1] - four[1][1]) > half * 0.7 || Math.abs(four[0][1] - four[2][1]) > 1.6) continue;
        const [a, b, c, d] = four;
        pos.push(...a, ...b, ...c, ...c, ...b, ...d);
      }
      if (pos.length) out.add(x0, z0, soup(pos, () => (hard ? tar : dirt)));
    }
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  return out.build(mat).map((m) => { m.castShadow = false; return m; });
}

/** Everything on the headland that is not a plant or a boulder. */
export function killardThings(track: Track, ground: THREE.Texture, phone: boolean): { add: THREE.Object3D[]; cows: Cows; tick: (t: number) => void; timed: (time: number, eye: THREE.Vector3, race: Race | null, fx: Particles) => void } {
  /** Whether a place is clear of every road of the race by so many metres. */
  const free = (x: number, z: number, r: number): boolean => Math.abs(x) < track.world.halfX - 4 && Math.abs(z) < track.world.halfZ - 4 && track.edgeAt(x, z) > r;
  const station = radar(track);
  const r = rng(31);
  // The herds stand on and beside the roads, where they are in the way.
  const places: [number, number][] = [];
  const roads = track.routes.filter((q) => ['the back field', 'the long field', 'the coast path', 'the warren', 'benderg bay', 'the farm fields', 'guns island', 'over the island', 'the hay field', 'over the top', 'cow braes', 'bull field', 'benderg beach', 'the brae'].includes(q.name));
  for (const q of roads) for (let d = 60; d < q.samples.length * q.step - 60; d += 46 + r() * 40) {
    const herd = 2 + Math.floor(r() * (phone ? 2 : 4));
    const p: Sample = q.samples[Math.floor(d / q.step)];
    const lane = (r() - 0.5) * 2 * (p.half + 4);
    for (let i = 0; i < herd; i++) {
      const [o, a] = [lane + (r() - 0.5) * 11, (r() - 0.5) * 16];
      const [x, z] = [p.x - p.tz * o + p.tx * a, p.z + p.tx * o + p.tz * a];
      if (track.heightAt(x, z) > 2.8 && offPad(x, z) > 8) places.push([x, z]);
    }
  }
  const cows = new Cows(track, places, phone);
  return {
    add: [sea(track, ground, phone), beyond(track), lighthouse(), station.group, ...houses(track, free), home(track), ...bounds(track, free, phone, clock), ...shoreline(track.map.net!.ways, phone), ...lanes(track), cows.group, coastLines(track, { ways: '', edges: false, middle: '#eceae2', on: (p) => (p.mix?.[0] ?? 0) > 0.8 })],
    cows, tick: station.tick,
    timed: (time, eye, race, fx) => cows.tick(time, eye, race, fx, localStorage.getItem('blood') !== 'off'),
  };
}

/** The arches and the few bridges, in grey wood. */
export const killardPiste = (track: Track): THREE.Group => buildPiste(track, { side: '#5b564c', cap: '#dedbd0', rail: '#77705f', road: '#7d7768', under: '#3d3a33', leg: '#4f4a40' });
