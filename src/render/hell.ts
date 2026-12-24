import * as THREE from 'three';
import { rng } from '../sim/noise';
import type { Sample, Track } from '../sim/track';
import { lavaShape } from './plain';
import { BASALT_GLSL, noiseTile, rockGlsl, shadeWith } from './rock';
import { buildPiste, type TileLook } from './snow';
import { LAYER } from './surface';

/** The look of a volcano: crusted lava, black basalt, a wet dark road and a sky full of amber smoke. */
export const HELL = {
  haze: '#6b3110', fog: [60, 1100] as [number, number], sun: ['#ffd0a0', 2.1] as [string, number],
  /** The light from above is dim smoke, and the light from below is lava. */
  above: '#a08d84', below: '#ff6a24', ambient: 0.8, shine: 0.3, bloom: 0.42,
};

/** All moving parts of the look share one clock. */
const clock = { value: 0 };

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

/** Molten rock, from nearly black through red and orange to a yellow that is brighter than white. */
export const HEAT_GLSL = /* glsl */ `
vec3 heat(float h){
  vec3 c = mix(vec3(0.030, 0.008, 0.005), vec3(0.42, 0.030, 0.004), smoothstep(0.0, 0.35, h));
  c = mix(c, vec3(1.25, 0.20, 0.010), smoothstep(0.3, 0.62, h));
  return mix(c, vec3(2.9, 1.25, 0.16), smoothstep(0.6, 1.0, h));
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
    const part = (i: number): number => (i < 0 ? 0 : track.mix[k * n + i]);
    data.set([part(ash), part(crust), part(glass), warm[k]], k * 4);
  }
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uT = clock;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask, aKind; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying float vA; varying vec4 vMask, vKind; varying vec3 vW, vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aMask; vKind = aKind; vL = aLight; vA = aAcross; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vA; varying vec2 vL; varying vec4 vMask, vKind; varying vec3 vW, vN; uniform float uT;\n${rockGlsl()}${BASALT_GLSL}${HEAT_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz;
        vec3 up = normalize(vN);
        float far = length(vViewPosition);
        float n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.045);
        float hgt; vec3 bend;
        vec3 col = basalt(vW, up, far, hgt, bend);
        float steep = smoothstep(0.2, 0.36, 1.0 - up.y + (n2 - 0.5) * 0.12);

        // Loose cinders lie on the flat parts of the land, with a little ash blown over them.
        vec4 dGrit = surface(${LAYER.gravel}.0, p * 0.26), dAsh = surface(${LAYER.sand}.0, p * 0.17);
        vec3 cinder = mix(vec3(0.13,0.105,0.10), vec3(0.27,0.215,0.19), n1 * 0.6 + big * 0.5) * (1.0 + dGrit.w * 1.1);
        col = mix(col, cinder, (1.0 - steep) * smoothstep(0.42, 0.6, n1 * 0.5 + big * 0.6));

        float road = smoothstep(0.42, 0.54, vMask.x + (n1 - 0.5) * 0.14 + (dGrit.x - 0.5) * 0.08);
        float ash = vKind.x, crust = vKind.y, glass = vKind.z;
        // The edges of one ground reach into the next in tongues, so that a change can be seen coming.
        ash = smoothstep(0.38, 0.62, ash + (n1 - 0.5) * 0.7 + (n2 - 0.5) * 0.2);
        crust = smoothstep(0.38, 0.62, crust + (n1 - 0.5) * 0.7);
        glass = smoothstep(0.42, 0.58, glass + (n1 - 0.5) * 0.5);

        // Hard black rock, worn smooth and wet, with rubber on the racing lines.
        float wob = (fb(p * 0.05) - 0.5) * 3.0, lines = 0.0;
        for (int i = 0; i < 3; i++) { float c = 1.2 + float(i) * 2.7; lines = max(lines, 1.0 - smoothstep(0.12, 0.34, abs(abs(vA + wob) - c))); }
        lines *= smoothstep(0.35, 0.6, fb(p * 0.09 + 9.0));
        float wet = smoothstep(0.40, 0.62, fb(p * 0.10 + 3.0) + (n2 - 0.5) * 0.12 - (dGrit.x - 0.4) * 0.16);
        vec3 slab = mix(vec3(0.25,0.235,0.235), vec3(0.37,0.35,0.345), n1 * 0.6 + n2 * 0.4) * (1.0 + dGrit.w * 0.7);
        slab *= 1.0 - lines * 0.55;
        slab *= 1.0 - wet * 0.42;

        vec3 dusty = mix(vec3(0.50,0.43,0.38), vec3(0.72,0.63,0.55), n1 * 0.5 + big * 0.5) * (1.0 + dAsh.w * 0.75) * (1.0 - lines * 0.18);
        vec3 plate = vec3(0.17,0.12,0.105) * (1.0 + dGrit.w * 0.9);
        vec3 black = mix(vec3(0.10,0.075,0.13), vec3(0.17,0.12,0.22), n1);
        vec3 way = mix(slab, dusty, ash);
        way = mix(way, plate, crust);
        way = mix(way, black, glass);
        col = mix(col, way, road);
        // A pale worn line along both edges. People steer by it, also on a small screen.
        float edge = smoothstep(0.52, 0.58, vMask.x) * (1.0 - smoothstep(0.64, 0.70, vMask.x));
        col = mix(col, vec3(0.80,0.66,0.50), edge * (1.0 - steep) * (0.35 + 0.5 * smoothstep(0.3, 0.6, n2)));
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.45));

        // Thin cracks glow through the crust. The lava itself has far more light than this.
        vec2 q = p * 0.42 + (vec2(fb(p * 0.5), fb(p * 0.5 + 11.0)) - 0.5) * 1.6;
        float split = (1.0 - smoothstep(0.015, 0.13, stones(q).x)) * (0.45 + 0.55 * smoothstep(0.35, 0.65, fb(p * 0.25 + uT * 0.05)));
        vec3 fire = heat(split * 0.86) * step(0.02, split) * crust * road;

        // Lava runs down the cliffs in a few places.
        float along = abs(up.x) > abs(up.z) ? vW.z : vW.x;
        float bendy = along + (fb(vec2(along * 0.4, vW.y * 0.55)) - 0.5) * 3.4;
        float some = smoothstep(0.60, 0.68, vn(vec2(along * 0.16, 7.0))) * vKind.w;
        float run = (1.0 - smoothstep(0.0, 0.055 + 0.05 * vKind.w, abs(vn(vec2(bendy * 0.62, 31.0)) - 0.5))) * some * steep * (1.0 - road);
        fire += heat(run * (0.72 + 0.4 * (fb(vec2(bendy * 1.5, vW.y * 0.7 + uT * 0.8)) - 0.3))) * step(0.02, run);

        // Everything close to the lava catches its light from below.
        float low = vKind.w * vKind.w;
        vec3 under = vec3(1.0, 0.27, 0.045) * low * (0.35 + 0.65 * (1.0 - max(up.y, 0.0))) * (0.75 + 0.35 * fb(p * 0.02 + uT * 0.06));
        fire += diffuseColor.rgb * under * 5.0 * (1.0 - road * 0.8);
      `)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        float slick = road * (1.0 - ash) * (1.0 - crust);
        roughnessFactor = mix(0.86, mix(0.50, 0.10, wet), slick);
        roughnessFactor = mix(roughnessFactor, 0.07, glass * road);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        float close = 1.0 - smoothstep(60.0, 200.0, far);
        vec2 tilt = mix(dGrit.yz * 0.9, mix(dGrit.yz * (0.55 - 0.5 * wet), dAsh.yz * 0.9, ash), road);
        tilt *= 1.0 - glass * road * 0.92;
        vec3 wn = mix(vec3(tilt.x, 0.0, tilt.y), bend, steep * (1.0 - road)) * close;
        normal = normalize(normal + (viewMatrix * vec4(wn, 0.0)).xyz);
        normal = dent(-vViewPosition, normal, hgt, steep * (1.0 - road) * 0.8);
      `)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += fire;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nradiance *= 1.0 + slick * (0.6 + wet * 5.0 + glass * 4.0);');
    shadeWith(s);
  };
  return { mat, name: 'aKind', size: 4, data };
}

/** Lava with dark plates that drift on it, bright cracks between them, and more heat along the shore. */
export function hellLava(track: Track, ground: THREE.Texture, groundGlsl: string): THREE.Mesh | null {
  const geo = lavaShape(track);
  if (!geo) return null;
  const mat = new THREE.MeshBasicMaterial();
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
        float h = 0.36 + (zone - 0.5) * 0.6 + (grain - 0.5) * 0.36;
        // Bright rivers run between the big cells, and thin veins between the small ones.
        float river = 1.0 - smoothstep(0.0, 0.10 + 0.10 * zone, wide + (grain - 0.5) * 0.10);
        float vein = (1.0 - smoothstep(0.0, 0.09, fine + (grain - 0.5) * 0.07)) * smoothstep(0.34, 0.6, zone + 0.08 * pulse);
        h = max(h, river * (0.86 + 0.25 * grain));
        h = max(h, vein * 0.82);
        // Plates of cold crust, cracked across, with a hot rim.
        float raft = smoothstep(0.545, 0.575, soft(p / 330.0 + 0.55) + (fine - 0.3) * 0.10) * smoothstep(0.05, 0.10, fine);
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
  g.add(new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uT: clock, uTile: { value: noiseTile() } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `varying vec3 vD; uniform float uT; uniform sampler2D uTile;${cloud}
      void main(){
        vec3 d = normalize(vD); float up = max(d.y, 0.0);
        // The smoke lies on a flat ceiling, so it gets smaller towards the horizon.
        vec2 p = d.xz / (up + 0.16) * 0.055 + uT * vec2(0.0007, 0.0004);
        vec2 bend = vec2(puff(p * 0.7 + 0.2), puff(p * 0.7 + 0.6)) - 0.5;
        float a = puff(p + bend * 0.05), b = puff(p * 1.9 + bend * 0.08 + 0.4 - uT * 0.0008);
        float thick = smoothstep(0.30, 0.56, a * 0.6 + b * 0.4);
        float rim = smoothstep(0.30, 0.46, a) * (1.0 - smoothstep(0.46, 0.60, a));
        vec3 glow = mix(vec3(0.95, 0.42, 0.035), vec3(0.50, 0.17, 0.015), smoothstep(0.05, 0.5, up));
        vec3 smoke = mix(vec3(0.17, 0.072, 0.022), vec3(0.030, 0.017, 0.012), smoothstep(0.05, 0.5, up));
        vec3 c = mix(glow, smoke, thick) + vec3(0.40, 0.14, 0.012) * rim * b;
        c = mix(vec3(0.50, 0.19, 0.030), c, smoothstep(0.02, 0.2, up));
        c = mix(vec3(0.145, 0.031, 0.005), c, smoothstep(-0.05, 0.03, d.y));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })));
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
          float peak = textureLod(uTile, q * vec2(2.0, 1.0), 0.0).r * 0.62 + textureLod(uTile, q * vec2(7.0, 1.0) + 0.2, 0.0).r * 0.25 + textureLod(uTile, q * vec2(29.0, 1.0) + 0.4, 0.0).r * 0.13;
          float step1 = floor(a * 420.0 + textureLod(uTile, vec2(a * 9.0, 0.3), 0.0).r * 6.0);
          peak += (fract(sin(mod(step1, 420.0) * 12.99) * 437.5) - 0.5) * 0.045;
          float top = ${high.toFixed(1)} * clamp((peak - 0.22) * 1.7, 0.12, 1.0);
          if (vP.y > top) discard;
          vec2 w = vec2(a * 30.0, vP.y * 0.0022);
          float n = textureLod(uTile, w + textureLod(uTile, w * 0.6, 0.0).r * 0.1, 1.0).r * 0.6 + textureLod(uTile, w * vec2(3.0, 2.0), 1.0).r * 0.4;
          vec3 rock = mix(vec3(0.006, 0.004, 0.003), vec3(0.060, 0.026, 0.013), smoothstep(0.32, 0.68, n));
          float mist = mix(0.62, 0.10, ${dark.toFixed(2)}) + 0.75 * smoothstep(${(high * 0.42).toFixed(1)}, -30.0, vP.y + (n - 0.5) * 60.0);
          gl_FragColor = vec4(mix(rock, vec3(0.145, 0.031, 0.005) * 1.15, clamp(mist, 0.0, 1.0)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    g.add(wall);
  }
  return g;
}

/** Quads that turn to the camera but stay upright. `aAt` is where the foot is and how big it is, and `aSeed` makes each one different. */
function upright(list: { x: number; y: number; z: number; size: number }[], r: () => number): THREE.InstancedBufferGeometry {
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
const UPRIGHT = (wide: number): string => /* glsl */ `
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
  const spouts = onLava(track, phone ? 12 : 22, 16, 5).map((p) => ({ ...p, y: p.y - 0.4, size: 15 + r() * 20 }));
  const fire = new THREE.Mesh(upright(spouts, r), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: UPRIGHT(0.85),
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
        vec3 c = mix(vec3(1.0, 0.13, 0.01), vec3(2.6, 1.15, 0.18), smoothstep(0.25, 1.0, f));
        gl_FragColor = vec4(c * f * exp(-vFar * 0.0011), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  fire.renderOrder = 2;

  const smokes = onLava(track, phone ? 9 : 26, 8, 6).map((p) => ({ ...p, y: p.y - 6, size: 48 + r() * 46 }));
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
    uniforms: { ...uniforms, uTall: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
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
  ember.onBeforeRender = (renderer) => void ((ember.material as THREE.ShaderMaterial).uniforms.uTall.value = renderer.getDrawingBufferSize(size).y);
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
      if (samples[i - 1].solid && !samples[i].solid) band(samples.slice(Math.max(0, i - 1 - n), i));
      if (!samples[i - 1].solid && samples[i].solid) band(samples.slice(i, i + 1 + n));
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

/** The arches and the bridges in scorched iron. */
export function hellPiste(track: Track): THREE.Group {
  return buildPiste(track, { side: '#3b2a24', cap: '#e0a030', rail: '#4a3630', road: '#5a504b', under: '#241a18', leg: '#2e2320', post: '#2c2220' });
}

export const hellTick = (t: number): void => void (clock.value = t);
