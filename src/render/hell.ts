import * as THREE from 'three';
import { rng } from '../sim/noise';
import type { Sample, Track } from '../sim/track';
import { dome } from './dome';
import { lavaShape } from './plain';
import { BASALT_GLSL, noiseTile, rockGlsl, rockMaterial, type Shade, shadeWith, withLight } from './rock';
import { buildPiste, type TileLook } from './snow';
import { LAYER, surfaces, wetness } from './surface';
import { weld } from './weld';

/** The look of a volcano: crusted lava, black basalt, a wet dark road and a sky full of amber smoke. */
export const HELL = {
  haze: '#5a4034', fog: [60, 1100] as [number, number], sun: ['#ffd4ac', 3.4] as [string, number],
  /** The light from above is dim smoke, and the light from below is lava. */
  above: '#9c8a7c', below: '#ea7436', ambient: 1.25, shine: 0.75, bloom: 0.42, garage: 2.4, shafts: 0, heat: 1,
};

/** Adds light to the picture, and leaves alone what the ground wrote in the alpha for film.ts. */
export const GLOWING = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
/** All moving parts of the look share one clock. */
export const clock = { value: 0 };

/** How close every corner of the land is to the lava: 1 at its shore, and 0 from `reach` metres away. */
function warmth(track: Track, reach: number): Float32Array {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const far = new Float32Array(track.heights.length).fill(1e6);
  const row = nz + 1;
  for (let ix = 0; ix <= nx; ix++) {
    for (let iz = 0; iz <= nz; iz++) {
      const k = ix * row + iz;
      if (track.lavaAt(ix * cell - halfX, iz * cell - halfZ) > track.heights[k]) far[k] = 0;
    }
  }
  // Two sweeps over the grid, there and back, carry the distance from every corner to the next.
  const [one, two] = [cell, cell * Math.SQRT2];
  const pull = (k: number, from: number, step: number): void => void (far[from] + step < far[k] && (far[k] = far[from] + step));
  for (let ix = 0; ix <= nx; ix++) {
    for (let iz = 0; iz <= nz; iz++) {
      const k = ix * row + iz;
      if (iz) pull(k, k - 1, one);
      if (ix) pull(k, k - row, one);
      if (ix && iz) pull(k, k - row - 1, two);
      if (ix && iz < nz) pull(k, k - row + 1, two);
    }
  }
  for (let ix = nx; ix >= 0; ix--) {
    for (let iz = nz; iz >= 0; iz--) {
      const k = ix * row + iz;
      if (iz < nz) pull(k, k + 1, one);
      if (ix < nx) pull(k, k + row, one);
      if (ix < nx && iz < nz) pull(k, k + row + 1, two);
      if (ix < nx && iz) pull(k, k + row - 1, two);
    }
  }
  return far.map((d) => Math.max(0, 1 - d / reach));
}

/** How many metres it is to the edge of the nearest road, in a picture with a dot for every metre. It is below zero on the road. The land under a bridge has no road on it. */
const NEAR = 4;
function roadEdge(track: Track, decks: boolean): { map: THREE.DataTexture; at: (x: number, z: number) => number } {
  const { halfX, halfZ } = track.world;
  const [w, h] = [Math.round(halfX * 2), Math.round(halfZ * 2)];
  const out = new Uint8Array(w * h).fill(255);
  for (const { samples } of track.routes) {
    for (const p of samples) {
      if (!p.solid || (p.deck && !decks)) continue;
      const wide = p.half + NEAR;
      for (let iz = Math.max(0, Math.ceil(p.z - wide + halfZ)); iz <= Math.min(h - 1, p.z + wide + halfZ); iz++) {
        for (let ix = Math.max(0, Math.ceil(p.x - wide + halfX)); ix <= Math.min(w - 1, p.x + wide + halfX); ix++) {
          const [x, z] = [ix + 0.5 - halfX - p.x, iz + 0.5 - halfZ - p.z];
          const d = (Math.sqrt(x * x + z * z) - p.half) / NEAR;
          const k = iz * w + ix;
          const v = d < -1 ? 0 : (d + 1) * 127.5;
          if (v < out[k]) out[k] = v;
        }
      }
    }
  }
  const map = new THREE.DataTexture(out, w, h, THREE.RedFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  return { map, at: (x, z) => (out[Math.floor(z + halfZ) * w + Math.floor(x + halfX)] / 127.5 - 1) * NEAR };
}

/** Molten rock, from nearly black through red and orange to a yellow that is brighter than white. */
export const HEAT_GLSL = /* glsl */ `
vec3 heat(float h){
  vec3 c = mix(vec3(0.030, 0.008, 0.005), vec3(0.42, 0.030, 0.004), smoothstep(0.0, 0.35, h));
  c = mix(c, vec3(0.92, 0.17, 0.006), smoothstep(0.3, 0.62, h));
  return mix(c, vec3(1.55, 0.74, 0.045), smoothstep(0.6, 1.0, h));
}
`;

/** Road, ash, glowing crust, black glass and basalt, each where the track says that it is. */
export function hellGround(track: Track): TileLook {
  const kinds = track.grounds;
  const n = kinds.length;
  const at = (name: string): number => kinds.indexOf(name);
  const [ash, crust, glass] = [at('ash'), at('crust'), at('glass')];
  const warm = warmth(track, 34);
  const data = new Float32Array(track.heights.length * 4);
  for (let k = 0; k < track.heights.length; k++) {
    const part = (i: number): number => (i < 0 ? 0 : track.mix[k * n + i] / 255);
    data.set([part(ash), part(crust), part(glass), warm[k]], k * 4);
  }
  // One ground takes over from another within one step of the grid. Spreading that out hides the grid.
  const row = track.world.nz + 1;
  for (let c = 0; c < 3; c++) {
    for (const step of [1, row, 1, row]) {
      let last = data[c];
      for (let k = step; k < track.heights.length - step; k++) {
        const was = data[k * 4 + c];
        data[k * 4 + c] = (step === 1 ? last : data[(k - step) * 4 + c]) * 0.25 + was * 0.5 + data[(k + step) * 4 + c] * 0.25;
        last = was;
      }
    }
  }
  const masks = new Float32Array(data.length);
  const humps = at('humps');
  for (let k = 0; humps >= 0 && k < track.heights.length; k++) masks[k * 4] = track.mix[k * n + humps] / 255;
  // The masks of the track change from road to land within one step of the grid, which makes a zigzag. This picture is finer.
  const edges = roadEdge(track, false).map;
  const { halfX, halfZ } = track.world;
  // An arena is open ground, where a road is only a worn track without edges.
  const open = !!track.map.arena;
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  // The size of the map is written into the code, so two maps cannot share it.
  mat.customProgramCacheKey = () => `hell${halfX}x${halfZ}${open}`;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uT = clock;
    s.uniforms.uEdge = { value: edges };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask, aKind; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying float vA; varying vec4 vMask, vKind; varying vec3 vW, vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aMask; vKind = aKind; vL = aLight; vA = aAcross; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vA; varying vec2 vL; varying vec4 vMask, vKind; varying vec3 vW, vN; uniform float uT; uniform sampler2D uEdge;\n${rockGlsl(true)}${BASALT_GLSL}${HEAT_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz;
        vec3 up = normalize(vN);
        measure(vW, up);
        float far = length(vViewPosition);
        float n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.045);
        float steep = smoothstep(0.2, 0.36, 1.0 - up.y + (n2 - 0.5) * 0.12);
        float off = (texture2D(uEdge, p / vec2(${(halfX * 2).toFixed(1)}, ${(halfZ * 2).toFixed(1)}) + 0.5).r * 2.0 - 1.0) * ${NEAR.toFixed(1)};
        float rim = off + (n1 - 0.5) * 1.3 + (n2 - 0.5) * 0.5;
        float road = ${open ? '(1.0 - smoothstep(-3.5, 2.5, rim + (big - 0.5) * 6.0)) * 0.85' : '1.0 - smoothstep(0.0, 0.35, rim)'};

        float ash = vKind.x, crust = vKind.y, glass = vKind.z;
        // The edges of one ground reach into the next in tongues, so that a change can be seen coming.
        ash = smoothstep(0.38, 0.62, ash + (n1 - 0.5) * 0.7 + (n2 - 0.5) * 0.2);
        crust = smoothstep(0.38, 0.62, crust + (n1 - 0.5) * 0.7);
        glass = smoothstep(0.42, 0.58, glass + (n1 - 0.5) * 0.5);

        // Each kind of ground is only worked out where something of it shows, because most of them hide each other.
        float loose = (1.0 - steep) * ${open ? 'smoothstep(0.30, 0.46, n1 * 0.5 + big * 0.6)' : 'smoothstep(0.42, 0.6, n1 * 0.5 + big * 0.6)'};
        float hgt = 0.0; vec3 bend = vec3(0.0), col = vec3(0.0);
        float bare = (1.0 - road) * (1.0 - loose);
        if (bare + fwidth(bare) > 0.0) col = basalt(vW, up, far, hgt, bend);

        // Loose cinders lie on the flat parts of the land, with a little ash blown over them.
        vec3 hGrit, hAsh;
        vec4 dGrit = surface(${LAYER.gravel}.0, p * 0.26, steep < 1.0 || road > 0.0, hGrit), dAsh = surface(${LAYER.sand}.0, p * 0.17, ${open ? 'loose > 0.0 || ' : ''}road * ash > 0.0, hAsh);
        vec3 cinder = mix(vec3(0.085,0.072,0.072), vec3(0.18,0.15,0.14), n1 * 0.6 + big * 0.5) * (1.0 + dGrit.w * 1.1) * hGrit;
        ${open ? /* glsl */ `
        // Dust has blown over open ground, so that hills, waves and hollows can be read from far away.
        cinder = mix(vec3(0.27,0.205,0.165), vec3(0.45,0.355,0.285), clamp(n1 * 0.45 + big * 0.35 + (vW.y - 13.0) * 0.07, 0.0, 1.0)) * (1.0 + dAsh.w * 0.6 + dGrit.w * 0.4) * hAsh;
        col *= 1.5;` : ''}
        col = mix(col, cinder, loose);

        float wet = 0.0;
        if (road > 0.0) {
          mat2 flat2 = stepFlat();
          // Hard black rock, worn smooth and wet, with rubber on the racing lines.
          float wob = (fb(p * 0.05, flat2 * 0.05) - 0.5) * 3.0, lines = 0.0;
          for (int i = 0; i < 3; i++) { float c = 1.2 + float(i) * 2.7; lines = max(lines, 1.0 - smoothstep(0.12, 0.34, abs(abs(vA + wob) - c))); }
          lines *= smoothstep(0.35, 0.6, fb(p * 0.09 + 9.0, flat2 * 0.09));
          wet = smoothstep(0.34, 0.58, fb(p * 0.10 + 3.0, flat2 * 0.10) + (n2 - 0.5) * 0.12 - (dGrit.x - 0.4) * 0.16);
          vec3 slab = mix(vec3(0.105,0.100,0.104), vec3(0.185,0.174,0.176), big * 0.6 + n1 * 0.4) * (1.0 + dGrit.w * 0.45) * hGrit;
          slab *= 1.0 - lines * 0.55;
          slab *= 1.0 - wet * 0.42;

          vec3 dusty = mix(vec3(0.36,0.33,0.31), vec3(0.54,0.49,0.45), n1 * 0.5 + big * 0.5) * (1.0 + dAsh.w * 0.75) * hAsh * (1.0 - lines * 0.18);
          vec3 plate = vec3(0.17,0.12,0.105) * (1.0 + dGrit.w * 0.9) * hGrit;
          vec3 black = mix(vec3(0.10,0.075,0.13), vec3(0.17,0.12,0.22), n1);
          // Tyres and wind have cleared some of the ash, down to the dark stone.
          ash *= (0.30 + 0.70 * smoothstep(0.36, 0.54, fb(p * 0.085 + 5.0, flat2 * 0.085) + (n2 - 0.5) * 0.14)) * (1.0 - lines * 0.55);
          vec3 way = mix(slab, dusty, ash);
          // Rolling ground is banded, so that people see the humps before they feel them.
          way = mix(way, slab * vec3(1.9, 1.35, 1.0), smoothstep(0.3, 0.7, vMask.x + (n1 - 0.5) * 0.6) * 0.8);
          way = mix(way, plate, crust);
          way = mix(way, black, glass);
          col = mix(col, way, road);
        }
        // A pale worn line along both edges. People steer by it, also on a small screen.
        float edge = ${open ? '0.0' : '1.0'} * smoothstep(-1.15, -1.0, off + (n2 - 0.5) * 0.2) * (1.0 - smoothstep(-0.55, -0.4, off + (n2 - 0.5) * 0.2));
        col = mix(col, vec3(0.66,0.60,0.52), edge * (0.45 + 0.5 * smoothstep(0.3, 0.5, n2)));
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.45));

        // Thin cracks glow through the crust. The lava itself has far more light than this.
        vec3 fire = vec3(0.0);
        if (crust * road > 0.0) {
          mat2 half2 = stepFlat() * 0.5;
          vec2 q = p * 0.42 + (vec2(fb(p * 0.5, half2), fb(p * 0.5 + 11.0, half2)) - 0.5) * 1.6;
          float split = (1.0 - smoothstep(0.015, 0.13, stones(q, stepFlat() * 0.42).x)) * (0.45 + 0.55 * smoothstep(0.35, 0.65, fb(p * 0.25 + uT * 0.05, stepFlat() * 0.25)));
          fire = heat(split * 0.86) * step(0.02, split) * crust * road;
        }

        // Lava runs down the cliffs in a few places.
        // The noise is read from above, so on a wall it makes streaks that go straight down.
        float some = smoothstep(0.56, 0.68, vn(p * 0.045 + 7.0)) * smoothstep(0.02, 0.3, vKind.w) * smoothstep(0.12, 0.5, 1.0 - up.y) * (1.0 - road);
        if (some > 0.0) {
          vec3 dx = stepX, dy = stepY;
          vec2 q2 = p + (vec2(fb(vec2(vW.y * 0.35, p.x * 0.1), mat2(dx.yx * vec2(0.35, 0.1), dy.yx * vec2(0.35, 0.1))), fb(vec2(vW.y * 0.35 + 5.0, p.y * 0.1), mat2(dx.yz * vec2(0.35, 0.1), dy.yz * vec2(0.35, 0.1)))) - 0.5) * 2.4;
          float spread = 0.07 + 0.12 * vKind.w * vKind.w;
          float run = (1.0 - smoothstep(spread * 0.3, spread, abs(vn(q2 * 0.21, mat2(dx.xz, dy.xz) * 0.21 + mat2(vec2(dx.y), vec2(dy.y)) * 0.08) - 0.5))) * some;
          float flow = fb(vec2((q2.x + q2.y) * 0.8, vW.y * 0.45 + uT * 0.7), mat2((dx.x + dx.z) * 0.8, dx.y * 0.45, (dy.x + dy.z) * 0.8, dy.y * 0.45));
          fire += heat(run * clamp(0.20 + 1.0 * (flow - 0.10), 0.0, 0.78)) * smoothstep(0.02, 0.25, run);
        }

        // Everything close to the lava catches its light from below.
        float low = vKind.w * vKind.w;
        vec3 under = vec3(1.0, 0.27, 0.045) * low * (0.35 + 0.65 * (1.0 - max(up.y, 0.0))) * (0.75 + 0.35 * fb(p * 0.02 + uT * 0.06));
        fire += diffuseColor.rgb * under * 2.6 * (1.0 - road * 0.8);
      `)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        float slick = road * (1.0 - ash) * (1.0 - crust);
        roughnessFactor = mix(0.86, mix(0.52, 0.13, wet), slick);
        roughnessFactor = mix(roughnessFactor, 0.07, glass * road);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        float close = 1.0 - smoothstep(60.0, 200.0, far);
        vec2 tilt = mix(dGrit.yz * 0.9, mix(dGrit.yz * (0.30 - 0.28 * wet), dAsh.yz * 0.9, ash), road);
        tilt *= 1.0 - glass * road * 0.92;
        vec3 wn = mix(vec3(tilt.x, 0.0, tilt.y), bend, steep * (1.0 - road)) * close;
        normal = normalize(normal + (viewMatrix * vec4(wn, 0.0)).xyz);
        normal = dent(-vViewPosition, normal, hgt, steep * (1.0 - road) * 0.8);
      `)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += fire;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nradiance *= 1.0 + slick * (0.4 + wet * 2.4 + glass * 2.0);');
    wetness(s, 'slick * max(0.32 + wet * 0.6, glass)');
    // The sun is a soft glow behind the smoke, so wet rock mirrors the sky and never the sun itself.
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.04;');
    shadeWith(s);
  };
  return { mat, name: 'aKind', size: 4, data, masks, own: [edges] };
}

/** Lava with dark plates that drift on it, bright cracks between them, and more heat along the shore. */
export function hellLava(track: Track, ground: THREE.Texture, groundGlsl: string): THREE.Mesh | null {
  const geo = lavaShape(track);
  if (!geo) return null;
  const mat = new THREE.MeshBasicMaterial();
  mat.customProgramCacheKey = () => groundGlsl;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uT = clock;
    s.uniforms.uGround = { value: ground };
    s.uniforms.uTile = { value: noiseTile() };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform float uT; uniform sampler2D uTile;\n${groundGlsl}${HEAT_GLSL}
        float soft(vec2 p){ return texture2D(uTile, p).r; }
        // How far it is to the nearest crack between two cells, with bent edges.
        float cells(vec2 p, vec2 warp){ return texture2D(uTile, p + warp).g; }`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz + vec2(uT * 0.35, uT * 0.22);
        vec2 w = vec2(soft(p / 210.0 + uT * 0.0006), soft(p / 210.0 + 0.37)) - 0.5;
        vec2 w2 = vec2(soft(p / 46.0 + 0.11), soft(p / 46.0 + 0.71 - uT * 0.002)) - 0.5;
        float wide = cells(p / 520.0, w * 0.16 + w2 * 0.030), fine = cells(p / 170.0 + 0.4, w * 0.22 + w2 * 0.07);
        float zone = soft(p / 640.0 + 0.2) + (soft(p / 120.0) - 0.5) * 0.3;
        float grain = soft(p / 17.0) * 0.6 + soft(p / 5.5 + 0.3) * 0.4;
        float pulse = 0.5 + 0.5 * sin(uT * 0.7 + zone * 40.0);

        // The skin glows a dull red, and is darker and lighter in patches.
        float h = 0.27 + (zone - 0.5) * 0.7 + (grain - 0.5) * 0.30;
        // Bright rivers run between the big cells, and thin veins between the small ones.
        float river = 1.0 - smoothstep(0.0, 0.10 + 0.10 * zone, wide + (grain - 0.5) * 0.10);
        float vein = (1.0 - smoothstep(0.0, 0.09, fine + (grain - 0.5) * 0.07)) * smoothstep(0.34, 0.6, zone + 0.08 * pulse);
        h = max(h, river * (0.86 + 0.25 * grain));
        h = max(h, vein * 0.82);
        // Plates of cold crust, cracked across, with a hot rim.
        float raft = smoothstep(0.500, 0.525, soft(p / 330.0 + 0.55) + (fine - 0.3) * 0.10) * smoothstep(0.05, 0.10, fine);
        h = mix(h, 0.05 + grain * 0.13, raft);
        // Where it touches the rock it is stirred up.
        float shore = 1.0 - smoothstep(0.0, 5.0, vW.y - groundAt(vW.xz));
        h = max(h, shore * (0.55 + 0.6 * grain));
        diffuseColor.rgb = heat(clamp(h, 0.0, 1.0)) + vec3(0.05, 0.030, 0.022) * raft * grain;`);
  };
  return new THREE.Mesh(geo, mat);
}

/** Smoke that glows amber from below, and a ring of jagged black mountains. */
export function hellSky(): THREE.Group {
  const g = new THREE.Group();
  const cloud = /* glsl */ `
    float puff(vec2 p){ return texture2D(uTile, p).r * 0.55 + texture2D(uTile, p * 2.3 + 0.3).r * 0.28 + texture2D(uTile, p * 5.1 + 0.7).r * 0.17; }`;
  g.add(dome(/* glsl */ `varying vec3 vD; uniform float uT; uniform sampler2D uTile;${cloud}
    void main(){
      vec3 d = normalize(vD); float up = max(d.y, 0.0);
      // The smoke lies on a flat ceiling, so it gets smaller towards the horizon.
      vec2 p = d.xz / (up + 0.30) * 0.085 + uT * vec2(0.0007, 0.0004);
      vec2 bend = vec2(puff(p * 0.7 + 0.2), puff(p * 0.7 + 0.6)) - 0.5;
      float a = puff(p + bend * 0.05), b = puff(p * 1.9 + bend * 0.08 + 0.4 - uT * 0.0008);
      float thick = smoothstep(0.30, 0.56, a * 0.6 + b * 0.4);
      float rim = smoothstep(0.30, 0.46, a) * (1.0 - smoothstep(0.46, 0.60, a));
      vec3 glow = mix(vec3(0.60, 0.29, 0.13), vec3(0.20, 0.120, 0.082), smoothstep(0.05, 0.5, up));
      vec3 smoke = mix(vec3(0.115, 0.082, 0.070), vec3(0.038, 0.032, 0.031), smoothstep(0.05, 0.5, up));
      vec3 c = mix(glow, smoke, thick) + vec3(0.20, 0.085, 0.028) * rim * b;
      c = mix(vec3(0.34, 0.180, 0.105), c, smoothstep(0.02, 0.2, up));
      c = mix(vec3(0.102, 0.051, 0.034), c, smoothstep(-0.05, 0.03, d.y));
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`, { uT: clock, uTile: { value: noiseTile() } }));
  // The mountains: a wall all around, which the shader cuts off along a jagged line and paints as columns of rock.
  for (const [R, high, dark, seed] of [[1300, 330, 0.35, 0.13], [980, 210, 1, 0.57]] as const) {
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, high + 260, 48, 1, true).translate(0, (high - 260) / 2, 0), new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: { uTile: { value: noiseTile() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `varying vec3 vP; uniform sampler2D uTile;
        void main(){
          // The noise repeats a whole number of times around, so there is no seam.
          float a = atan(vP.z, vP.x) / 6.2831853;
          vec2 q = vec2(a, ${seed.toFixed(2)});
          float peak = textureLod(uTile, q * vec2(2.0, 1.0), 0.0).r * 0.62 + textureLod(uTile, q * vec2(6.0, 1.0) + 0.2, 1.0).r * 0.22 + textureLod(uTile, q * vec2(29.0, 1.0) + 0.4, 0.0).r * 0.05;
          float step1 = floor(a * 420.0 + textureLod(uTile, vec2(a * 9.0, 0.3), 0.0).r * 6.0);
          peak += (fract(sin(mod(step1, 420.0) * 12.99) * 437.5) - 0.5) * 0.03;
          float top = ${high.toFixed(1)} * clamp((peak - 0.16) * 1.6, 0.2, 1.0);
          if (vP.y > top) discard;
          vec2 w = vec2(a * 30.0, vP.y * 0.0022);
          float n = textureLod(uTile, w + textureLod(uTile, w * 0.6, 0.0).r * 0.1, 1.0).r * 0.6 + textureLod(uTile, w * vec2(3.0, 2.0), 1.0).r * 0.4;
          vec3 rock = mix(vec3(0.006, 0.004, 0.003), vec3(0.050, 0.032, 0.024), smoothstep(0.32, 0.68, n));
          float mist = mix(0.62, 0.10, ${dark.toFixed(2)}) + 0.75 * smoothstep(${(high * 0.42).toFixed(1)}, -30.0, vP.y + (n - 0.5) * 60.0);
          gl_FragColor = vec4(mix(rock, vec3(0.102, 0.051, 0.034) * 1.15, clamp(mist, 0.0, 1.0)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    g.add(wall);
  }
  return g;
}

/** Quads that turn to the camera but stay upright. `aAt` is where the foot is and how big it is, and `aSeed` makes each one different. */
export function upright(list: { x: number; y: number; z: number; size: number }[], r: () => number): THREE.InstancedBufferGeometry {
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('uv', quad.attributes.uv);
  geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((p) => [p.x, p.y, p.z, p.size])), 4));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(list.map(() => r())), 1));
  geo.instanceCount = list.length;
  return geo;
}
export const UPRIGHT = (wide: number): string => /* glsl */ `
  attribute vec4 aAt; attribute float aSeed; varying vec2 vU; varying float vS, vFar;
  void main(){
    vec2 away = normalize(cameraPosition.xz - aAt.xz + 1e-3);
    vec3 side = vec3(away.y, 0.0, -away.x);
    vec3 w = aAt.xyz + side * position.x * aAt.w * ${wide.toFixed(2)} + vec3(0.0, position.y * aAt.w, 0.0);
    vU = uv; vS = aSeed; vFar = distance(cameraPosition, w);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }`;

/** Places on the lava, away from its shore and from every road. */
function onLava(track: Track, count: number, clear: number, seed: number): { x: number; y: number; z: number }[] {
  const r = rng(seed);
  const { halfX, halfZ } = track.world;
  const out: { x: number; y: number; z: number }[] = [];
  const road = track.routes.flatMap((q) => q.samples.filter((_, i) => i % 5 === 0));
  for (let i = 0; i < count * 60 && out.length < count; i++) {
    const [x, z] = [(r() * 2 - 1) * halfX, (r() * 2 - 1) * halfZ];
    const y = track.lavaAt(x, z);
    if (!(y > track.heightAt(x, z) + 1.5)) continue;
    if (road.some((p) => Math.hypot(p.x - x, p.z - z) < p.half + clear) || out.some((p) => Math.hypot(p.x - x, p.z - z) < clear * 1.4)) continue;
    out.push({ x, y, z });
  }
  return out;
}

/** Fountains of fire on the lava, slow smoke above it, and sparks in the air. None of it can touch anybody. */
export function hellAir(track: Track, phone: boolean): THREE.Group {
  const group = new THREE.Group();
  const r = rng(77);
  const uniforms = { uT: clock, uTile: { value: noiseTile() } };
  // An arena has less lava than a long road through it, and too much smoke would hide the other side.
  const open = !!track.map.arena;
  const spouts = onLava(track, open ? 9 : phone ? 12 : 22, 16, 5).map((p) => ({ ...p, y: p.y - 0.4, size: 15 + r() * 20 }));
  const fire = new THREE.Mesh(upright(spouts, r), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...GLOWING, vertexShader: UPRIGHT(0.85),
    fragmentShader: /* glsl */ `varying vec2 vU; varying float vS, vFar; uniform float uT; uniform sampler2D uTile;
      void main(){
        float t = uT * (0.8 + vS * 0.4) + vS * 50.0;
        // Each fountain swells and sinks at its own pace.
        float power = 0.62 + 0.38 * sin(t * 0.9) * sin(t * 0.37 + 2.0);
        float y = vU.y / power;
        float sway = (texture2D(uTile, vec2(vS, y * 0.05 - t * 0.05)).r - 0.5) * 0.35 * y;
        float x = (vU.x - 0.5 + sway) * 2.0;
        float a = texture2D(uTile, vec2(x * 0.07 + vS, y * 0.06 - t * 0.11)).r, b = texture2D(uTile, vec2(x * 0.19 - vS, y * 0.15 - t * 0.23)).r;
        // A narrow jet on a wide splash.
        float jet = 0.30 * (1.0 - y * 0.55) + 0.62 * exp(-y * 9.0);
        float body = 1.0 - abs(x) / max(jet, 0.02) + (a - 0.5) * 2.2 + (b - 0.5) * 1.5 - y * 0.55;
        float drops = smoothstep(0.80, 0.90, texture2D(uTile, vec2(x * 0.16 + vS, y * 0.16 - t * 0.09)).b) * smoothstep(1.0, 0.3, abs(x) + y * 0.45);
        float f = max(smoothstep(0.0, 0.9, body), drops * 0.7) * smoothstep(1.0, 0.8, y) * smoothstep(1.0, 0.85, abs(vU.x - 0.5) * 2.0);
        vec3 c = mix(vec3(1.0, 0.13, 0.01), vec3(1.5, 0.66, 0.05), smoothstep(0.25, 1.0, f));
        gl_FragColor = vec4(c * f * exp(-vFar * 0.0011), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  fire.renderOrder = 2;

  const smokes = onLava(track, open ? 6 : phone ? 9 : 26, 8, 6).map((p) => ({ ...p, y: p.y - 6, size: 48 + r() * 46 }));
  const smoke = new THREE.Mesh(upright(smokes, r), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: UPRIGHT(1.5),
    fragmentShader: /* glsl */ `varying vec2 vU; varying float vS, vFar; uniform float uT; uniform sampler2D uTile;
      void main(){
        vec2 p = vU * vec2(0.13, 0.09) + vec2(vS * 7.0, vS * 3.0 - uT * 0.0035);
        float n = texture2D(uTile, p).r * 0.6 + texture2D(uTile, p * 2.7 - uT * 0.002).r * 0.4;
        vec2 q = (vU - vec2(0.5, 0.45)) * vec2(2.0, 1.9);
        float a = smoothstep(0.36, 0.72, n + 0.26 - dot(q, q) * 0.42) * smoothstep(1.0, 0.6, length(q));
        // Smoke right in front of the camera would hide the road.
        a *= 0.34 * smoothstep(18.0, 80.0, vFar);
        vec3 c = mix(vec3(0.95, 0.30, 0.045), vec3(0.30, 0.13, 0.06), smoothstep(0.05, 0.6, vU.y + (n - 0.5) * 0.5));
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  smoke.renderOrder = 3;

  // The sparks live in a box that moves with the camera. Whatever leaves it on one side comes back on the other.
  const count = phone ? 170 : 520;
  const sparks = new THREE.BufferGeometry();
  sparks.setAttribute('position', new THREE.Float32BufferAttribute(Float32Array.from({ length: count * 3 }, () => r()), 3));
  sparks.setAttribute('aSeed', new THREE.Float32BufferAttribute(Float32Array.from({ length: count }, () => r()), 1));
  const ember = new THREE.Points(sparks, new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uTall: { value: 1 } }, transparent: true, depthWrite: false, ...GLOWING,
    vertexShader: /* glsl */ `attribute float aSeed; uniform float uT, uTall; varying float vB;
      void main(){
        vec3 box = vec3(90.0, 44.0, 90.0);
        vec3 p = position * box + vec3(sin(uT * 0.7 + aSeed * 40.0) * 2.0 + uT * 1.6, uT * (1.6 + aSeed * 3.2), cos(uT * 0.6 + aSeed * 60.0) * 2.0);
        vec3 from = cameraPosition - box * vec3(0.5, 0.4, 0.5);
        p = from + mod(p - from, box);
        vec4 m = viewMatrix * vec4(p, 1.0);
        vB = (0.45 + 0.55 * sin(uT * (3.0 + aSeed * 6.0) + aSeed * 90.0)) * smoothstep(48.0, 25.0, -m.z) * smoothstep(1.5, 5.0, -m.z);
        gl_PointSize = clamp(uTall * (0.05 + aSeed * 0.07) / -m.z, 1.0, 9.0);
        gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: /* glsl */ `varying float vB;
      void main(){
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vec3(2.4, 0.85, 0.12) * vB * smoothstep(1.0, 0.2, d), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  ember.renderOrder = 4;
  const size = new THREE.Vector2();
  ember.onBeforeRender = (renderer) => void ((ember.material as THREE.ShaderMaterial).uniforms.uTall.value = (renderer.getRenderTarget() ?? renderer.getDrawingBufferSize(size)).height);
  for (const o of [fire, smoke, ember]) {
    o.frustumCulled = false;
    group.add(o);
  }
  return group;
}

/** Yellow and black stripes at the lip and at the landing of every jump over a gap, so that people see it from far away. */
export function hazards(track: Track): THREE.Mesh | null {
  const pos: number[] = [];
  const uv: number[] = [];
  const DEEP = 5;
  const band = (line: Sample[]): void => {
    for (let i = 1; i < line.length; i++) {
      const corner = (p: Sample, side: number): void => {
        const s = side * (p.half - 0.2);
        const [x, z] = [p.x - p.tz * s, p.z + p.tx * s];
        pos.push(x, track.floorAt(x, p.y + 0.5, z) + 0.07, z);
        uv.push(s, Math.hypot(p.x - line[0].x, p.z - line[0].z));
      };
      const n = 6;
      for (let k = 0; k < n; k++) {
        const [a, b] = [(k / n) * 2 - 1, ((k + 1) / n) * 2 - 1];
        corner(line[i - 1], a); corner(line[i - 1], b); corner(line[i], a);
        corner(line[i], a); corner(line[i - 1], b); corner(line[i], b);
      }
    }
  };
  for (const route of track.routes) {
    const { samples, step } = route;
    const n = Math.max(2, Math.round(DEEP / step));
    for (let i = 1; i < samples.length; i++) {
      // The ground reaches a little further than the last piece of road.
      const holds = (p?: Sample): boolean => !!p && !p.solid && track.floorAt(p.x, p.y + 0.5, p.z) > p.y - 0.25;
      let [a, b] = [i - 1, i];
      if (samples[a].solid && !samples[b].solid) {
        while (holds(samples[a + 1])) a++;
        band(samples.slice(Math.max(0, a - n), a + 1));
      } else if (!samples[a].solid && samples[b].solid) {
        while (holds(samples[b - 1])) b--;
        band(samples.slice(b, b + n + 1));
      }
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.45, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: noiseTile() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vS;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = uv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vS; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', /* glsl */ `
        float bar = smoothstep(0.47, 0.50, abs(fract((vS.x + vS.y) / 3.2) - 0.5) * 2.0);
        // The paint is scratched and worn off by tyres.
        float worn = smoothstep(0.60, 0.68, texture2D(uTile, vS * vec2(0.05, 0.02)).r * 0.6 + texture2D(uTile, vS * 0.14).b * 0.4);
        diffuseColor.rgb = mix(mix(vec3(0.022, 0.020, 0.020), vec3(0.95, 0.47, 0.012), bar), vec3(0.07, 0.055, 0.05), worn * 0.8);`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** Broken columns of basalt on the steep land, so that the cliffs have a rough outline. Nobody can drive where they stand. */
export function columns(track: Track, shade: Shade, phone: boolean): THREE.InstancedMesh {
  const r = rng(41);
  const { halfX, halfZ } = track.world;
  const edge = roadEdge(track, true);
  edge.map.dispose();
  const max = phone ? 1100 : 3600;
  const found: THREE.Matrix4[] = [];
  const lit: number[] = [];
  const o = new THREE.Object3D();
  const road = track.routes.flatMap((q) => q.samples.filter((_, i) => i % 12 === 0));
  const steep = (x: number, z: number): number => Math.hypot(track.heightAt(x + 3, z) - track.heightAt(x - 3, z), track.heightAt(x, z + 3) - track.heightAt(x, z - 3)) / 6;
  for (let i = 0; i < 40000 && found.length < max; i++) {
    const [cx, cz] = [(r() * 2 - 1) * (halfX - 16), (r() * 2 - 1) * (halfZ - 16)];
    if (edge.at(cx, cz) < NEAR - 0.05 || steep(cx, cz) < 0.7 || !road.some((p) => Math.abs(p.x - cx) + Math.abs(p.z - cz) < 48)) continue;
    // Columns stand in groups that lean the same way.
    const [leanX, leanZ, turn, group] = [(r() - 0.5) * 0.3, (r() - 0.5) * 0.3, r() * 7, 7 + Math.floor(r() * 9)];
    for (let j = 0; j < group; j++) {
      const [x, z] = [cx + (r() - 0.5) * 7, cz + (r() - 0.5) * 7];
      const y = track.heightAt(x, z);
      if (edge.at(x, z) < NEAR - 0.05 || y < track.lavaAt(x, z) - 3) continue;
      const wide = 0.8 + r() * 1.5;
      // A road above must stay in sight, so a column is hardly higher than the slope that it stands on.
      const tall = 0.3 + r() * r() * 3.2;
      o.position.set(x, y + tall * 0.5 - 3, z);
      o.rotation.set(leanX, turn + r() * 0.4, leanZ);
      o.scale.set(wide, tall + 6, wide * (0.8 + r() * 0.4));
      o.updateMatrix();
      found.push(o.matrix.clone());
      lit.push(shade.sun(x, y + 3, z), Math.max(0.6, shade.sky(x, y + 2, z)));
    }
  }
  const geo = new THREE.CylinderGeometry(0.86, 1, 1, 6, 1).toNonIndexed();
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(0.62), 3));
  const mesh = new THREE.InstancedMesh(withLight(weld(geo), lit), rockMaterial(1, false, 'basalt'), found.length);
  found.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.computeBoundingSphere();
  mesh.receiveShadow = true;
  return mesh;
}

/** The arches and the bridges in scorched iron. The road goes on over a bridge, with the same edge lines and glowing cracks. */
export function hellPiste(track: Track): THREE.Group {
  const [crust, glass] = ['crust', 'glass'].map((name) => track.grounds.indexOf(name));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uT = clock;
    s.uniforms.uTile = { value: noiseTile() };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aDeck; varying vec4 vDeck; varying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeck = aDeck; vW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vDeck; varying vec3 vW; uniform float uT;\n${rockGlsl()}${HEAT_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec3 fire = vec3(0.0);
        float slick = 0.0;
        if (vDeck.y > 0.5) {
          vec2 p = vW.xz;
          float n1 = fb(p * 0.35), n2 = fb(p * 1.7);
          float crust = smoothstep(0.38, 0.62, vDeck.z + (n1 - 0.5) * 0.7);
          vec3 slab = mix(vec3(0.14, 0.13, 0.13), vec3(0.24, 0.22, 0.215), n1 * 0.6 + n2 * 0.4);
          slab = mix(slab, vec3(0.17, 0.12, 0.105), crust);
          slab = mix(slab, vec3(0.13, 0.09, 0.16), vDeck.w);
          float inside = vDeck.y - abs(vDeck.x);
          // People steer by this line, and nothing else stands between them and the lava.
          float line = smoothstep(0.35, 0.5, inside) * (1.0 - smoothstep(1.05, 1.2, inside));
          slab = mix(slab, vec3(0.86, 0.72, 0.52), line * (0.55 + 0.45 * smoothstep(0.3, 0.5, n2)));
          diffuseColor.rgb = pow(slab, vec3(1.45));
          vec2 q = p * 0.42 + (vec2(fb(p * 0.5), fb(p * 0.5 + 11.0)) - 0.5) * 1.6;
          float split = (1.0 - smoothstep(0.015, 0.13, stones(q).x)) * (0.45 + 0.55 * smoothstep(0.35, 0.65, fb(p * 0.25 + uT * 0.05)));
          fire = heat(split * 0.86) * step(0.02, split) * crust * (1.0 - line);
          slick = vDeck.w;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.07, slick);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += fire;');
    s.uniforms.uSurface = { value: surfaces().form };
    s.uniforms.uHue = { value: surfaces().hue };
    wetness(s, 'slick');
  };
  const planks = { side: '#3b2a24', cap: '#e0a030', rail: '#4a3630', road: '#5a504b', under: '#241a18', leg: '#2e2320', post: '#2c2220' };
  return buildPiste(track, planks, undefined, { mat, kinds: (p) => [crust < 0 ? 0 : p.mix![crust], glass < 0 ? 0 : p.mix![glass]] });
}

export const hellTick = (t: number): void => void (clock.value = t);
