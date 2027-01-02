import * as THREE from 'three';
import { BOX } from '../sim/cranes';
import { DOCK, dockAt, EDGE, GROUND, SEA, SHED, SHIP, ZERO } from '../sim/maps/harbour';
import type { Track } from '../sim/track';
import { dome } from './dome';
import { clock } from './hell';
import { noiseTile, rockGlsl, shadeWith, SUN_DIR } from './rock';
import type { TileLook } from './snow';
import { LAYER, wetness } from './surface';

/** A sick yellow evening over a dead harbour. There is a lot of soft light, so that nobody hides in the dark by chance. */
export const HARBOUR = {
  haze: '#8a9468', fog: [120, 950] as [number, number], sun: ['#ffcf8c', 2.9] as [string, number],
  above: '#b9c8a4', below: '#62685a', ambient: 1.75, shine: 0.55, bloom: 0.3, garage: 1.25, shafts: 0.25, heat: 0,
};
/** The colour of the plague, which only the plague has, and that of the lamps. */
export const PLAGUE = '#7dff2a';
export const LAMP = '#ffc873';

const n = (v: number): string => v.toFixed(2);

/** Torn clouds the colour of an old bruise, a dull sun, the dark city behind the harbour, and its smoke. */
export function harbourSky(): THREE.Group {
  const g = new THREE.Group();
  g.add(dome(/* glsl */ `varying vec3 vD; uniform vec3 uSun; uniform sampler2D uTile; uniform float uT;
    float dice(float i, float seed){ return fract(sin(i * 127.1 + seed * 311.7) * 43758.5453); }
    // How high the houses and the cranes are in one direction.
    float town(float a, float tall, float seed, float high){
      float i = floor(a * 170.0), top = high * (0.25 + 0.75 * dice(i, seed)) * (0.35 + 0.9 * textureLod(uTile, vec2(a * 4.0, seed), 2.0).r);
      float k = floor(a * 23.0), x = (fract(a * 23.0) - 0.3 - 0.3 * dice(k, seed + 2.0)) / 23.0, up = high * (1.0 + 0.45 * dice(k, seed + 3.0));
      // A crane is a mast with a long arm, which hangs a little to one side.
      float crane = step(abs(x), 0.0007) * step(tall, up) + step(abs(tall - up * 0.86 - x * 0.35), high * 0.022) * step(-0.006, x) * step(x, 0.018);
      return max(step(tall, top), min(1.0, crane) * step(0.5, dice(k, seed + 1.0)));
    }
    void main(){
      vec3 d = normalize(vD); float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
      float west = max(dot(normalize(d.xz + 1e-5), normalize(uSun.xz)), 0.0);
      vec3 haze = mix(vec3(0.56,0.61,0.42), vec3(0.90,0.76,0.42), pow(west, 3.0));
      vec3 c = mix(haze, vec3(0.34,0.42,0.33), smoothstep(0.02, 0.45, h));
      vec2 q = d.xz / (h + 0.15) * 0.06;
      float a = texture2D(uTile, q + uT * vec2(0.0008, -0.0003)).r * 0.62 + texture2D(uTile, q * 2.9 + uT * vec2(0.0015, -0.0004)).r * 0.38;
      float b = texture2D(uTile, q * 0.6 + 0.37 + uT * vec2(0.0012, -0.0006)).r * 0.6 + texture2D(uTile, q * 2.1 + 0.11 + uT * vec2(0.0022, -0.0009)).r * 0.4;
      vec3 cloud = mix(vec3(0.60,0.63,0.43), vec3(0.24,0.30,0.25), smoothstep(0.34, 0.64, a));
      cloud = mix(cloud, vec3(0.16,0.20,0.19), smoothstep(0.50, 0.70, b) * 0.75);
      cloud += vec3(0.70,0.42,0.12) * pow(west, 3.0) * smoothstep(0.6, 0.08, h) * (1.0 - smoothstep(0.36, 0.64, a) * 0.7);
      c = mix(c, cloud, smoothstep(0.06, 0.24, h + (a - 0.5) * 0.12));
      c += vec3(1.0,0.78,0.36) * (pow(s, 9.0) * 0.28 + pow(s, 70.0) * 0.55);
      float turn = atan(d.z, d.x) / 6.2831853 + 0.5, tall = d.y / max(length(d.xz), 0.001);
      // Smoke climbs from three places in the city, and leans with the wind.
      for (int i = 0; i < 3; i++) {
        float k = float(i), at = 0.60 + k * 0.13, lean = (turn - at) - tall * 0.16;
        float puff = texture2D(uTile, vec2(lean * 9.0 + k * 0.3, tall * 0.9 - uT * 0.0035)).r;
        c = mix(c, vec3(0.17,0.19,0.16), smoothstep(0.014 + tall * 0.05, 0.0, abs(lean + (puff - 0.5) * 0.02)) * smoothstep(0.55, 0.05, tall) * smoothstep(0.25, 0.6, puff) * 0.75 * step(0.0, d.y));
      }
      for (int i = 0; i < 2; i++) {
        float k = float(i);
        // There is open sea in the south, and land everywhere else.
        float there = smoothstep(0.62, 0.45, normalize(d.xz + 1e-5).y);
        c = mix(c, mix(vec3(0.20,0.25,0.21), haze, 0.55 - k * 0.3), town(turn, tall, 0.23 + k * 0.31, (0.13 - k * 0.035) * there) * step(0.01, there));
      }
      c = mix(c, haze * 0.8, smoothstep(0.004, -0.03, d.y));
      gl_FragColor = vec4(pow(c, vec3(1.4)), 1.0);
      #include <colorspace_fragment>
    }`, { uSun: { value: SUN_DIR }, uTile: { value: noiseTile() }, uT: clock }));
  return g;
}

/** A box that throws a shadow: where its middle is, half of its size along its own X and Z, how it is turned, and how high its top is. */
export interface Mass { x: number; z: number; long: number; wide: number; yaw: number; top: number }
export interface Light { sun: Float32Array; sky: Float32Array; at: (x: number, y: number, z: number) => [sun: number, sky: number] }
/** How much light arrives between the containers. The live shadows reach only as far as the nearby ground, and the sky is narrow down there. */
export function harbourLight(track: Track, masses: Mass[]): Light {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const top = track.heights.slice();
  for (const m of masses) {
    const [c, s] = [Math.cos(m.yaw), Math.sin(m.yaw)];
    const r = Math.hypot(m.long, m.wide);
    for (let i = Math.max(0, Math.ceil((m.x - r + halfX) / cell)); i <= Math.min(nx, (m.x + r + halfX) / cell); i++) {
      for (let j = Math.max(0, Math.ceil((m.z - r + halfZ) / cell)); j <= Math.min(nz, (m.z + r + halfZ) / cell); j++) {
        const [dx, dz] = [i * cell - halfX - m.x, j * cell - halfZ - m.z];
        if (Math.abs(dx * c - dz * s) > m.long || Math.abs(dx * s + dz * c) > m.wide) continue;
        const k = i * (nz + 1) + j;
        top[k] = Math.max(top[k], m.top);
      }
    }
  }
  const high = (x: number, z: number): number => {
    const [i, j] = [Math.round((x + halfX) / cell), Math.round((z + halfZ) / cell)];
    return i < 0 || j < 0 || i > nx || j > nz ? -99 : top[i * (nz + 1) + j];
  };
  const flat = Math.hypot(SUN_DIR.x, SUN_DIR.z);
  const [ux, uz, up] = [SUN_DIR.x / flat, SUN_DIR.z / flat, SUN_DIR.y / flat];
  const around = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);
  const at = (x: number, y: number, z: number): [number, number] => {
    let sun = 1;
    for (let d = 1.5; d < 34 && sun > 0; d += 1.2) sun = Math.min(sun, 0.5 + (y + d * up - high(x + ux * d, z + uz * d)) / (0.7 + d * 0.07));
    let shut = 0;
    for (const [dx, dz] of around) {
      let rise = 0;
      for (const d of [2, 4.5, 8, 14]) rise = Math.max(rise, (high(x + dx * d, z + dz * d) - y) / d);
      shut += rise / Math.sqrt(1 + rise * rise);
    }
    return [Math.max(0, sun), 1 - (shut / 8) * 0.55];
  };
  const [sun, sky] = [new Float32Array(track.heights.length).fill(1), new Float32Array(track.heights.length).fill(1)];
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const k = i * (nz + 1) + j;
    const [x, z] = [i * cell - halfX, j * cell - halfZ];
    if (Math.abs(x) > EDGE.x + 2 || z > SHIP.z + SHIP.half + 2) continue;
    // What stands on a place hides it, and the light beside it has to reach up to the wall.
    [sun[k], sky[k]] = at(x, track.heights[k] + 0.4, z);
    if (Math.abs(x - SHED.x) < SHED.long && Math.abs(z - SHED.z) < SHED.wide) [sun[k], sky[k]] = [0, 0.72];
  }
  return { sun, sky, at };
}

/** For every corner of the land: how much of it is the steel of the ship, how deep it lies in the dry dock, nothing, and how much lamp light falls on it. */
function kinds(track: Track, lamps: { x: number; z: number; r: number; much: number }[]): Float32Array {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const out = new Float32Array(track.heights.length * 4);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const [x, z] = [i * cell - halfX, j * cell - halfZ];
    out.set([z > EDGE.quay + 1 ? 1 : 0, dockAt(x, z), 0, 0], (i * (nz + 1) + j) * 4);
  }
  for (const l of lamps) {
    for (let i = Math.max(0, Math.ceil((l.x - l.r + halfX) / cell)); i <= Math.min(nx, (l.x + l.r + halfX) / cell); i++) {
      for (let j = Math.max(0, Math.ceil((l.z - l.r + halfZ) / cell)); j <= Math.min(nz, (l.z + l.r + halfZ) / cell); j++) {
        const k = (i * (nz + 1) + j) * 4 + 3;
        out[k] = Math.min(1.1, out[k] + l.much * Math.max(0, 1 - Math.hypot(i * cell - halfX - l.x, j * cell - halfZ - l.z) / l.r) ** 2);
      }
    }
  }
  return out;
}

/** Wet tarmac in big slabs, the green steel of the deck, grey concrete where it is steep, and the slime that has run out of one container. */
export function harbourGround(track: Track, lamps: { x: number; z: number; r: number; much: number }[]): TileLook {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  mat.customProgramCacheKey = () => 'harbour';
  mat.onBeforeCompile = (s) => {
    s.uniforms.uT = clock;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask, aKind; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying vec4 vMask, vKind; varying vec3 vW, vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aMask; vKind = aKind; vL = aLight; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vL; varying vec4 vMask, vKind; varying vec3 vW, vN; uniform float uT;\n${rockGlsl()}
        // A line of paint, which fades before it gets thinner than a pixel.
        float line(float d, float half1){ float w = fwidth(d); return (1.0 - smoothstep(half1, half1 + w * 1.5, abs(d))) * min(1.0, half1 * 2.5 / w); }`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz; vec3 up = normalize(vN);
        measure(vW, up);
        float far = length(vViewPosition), n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.05), steep = smoothstep(0.10, 0.30, 1.0 - up.y);
        float close = 1.0 - smoothstep(60.0, 200.0, far), ship = smoothstep(0.35, 0.65, vKind.x);
        vec3 hTar;
        vec4 dTar = surface(${LAYER.tar}.0, p * 0.28, true, hTar);

        // The yard has been mended many times, so every slab is a little lighter or darker than the next.
        vec2 slab = p / vec2(12.4, 9.5) + vec2(0.0, 0.4); float id = fract(sin(dot(floor(slab), vec2(12.99, 78.23))) * 43758.5);
        vec3 yard = mix(vec3(0.27,0.285,0.27), vec3(0.42,0.43,0.38), n1 * 0.5 + big * 0.5) * (0.90 + 0.2 * id) * (1.0 + dTar.w * 0.6) * hTar;
        vec2 joint = (abs(fract(slab) - 0.5) - 0.5) * vec2(12.4, 9.5);
        float seam = max(line(joint.x, 0.05), line(joint.y, 0.05));
        yard *= 1.0 - 0.45 * seam;
        // Tyres have left rubber everywhere, and oil has dripped from the cranes.
        yard *= 1.0 - 0.30 * smoothstep(0.56, 0.70, fb(vec2(p.x * 0.05, p.y * 0.5) + 7.0)) - 0.32 * smoothstep(0.62, 0.70, fb(p * 0.21 + 3.0) * 0.8 + n2 * 0.2);
        // Two yellow lines along the edge of the quay say where it ends.
        float warn = max(line(p.y - ${n(EDGE.quay - 2.4)}, 0.16), line(p.y - ${n(EDGE.quay - 3.2)}, 0.16));
        yard = mix(yard, vec3(0.88,0.62,0.10), warn * smoothstep(0.30, 0.5, n2) * (1.0 - ship) * 0.85);

        // Plates of steel with green paint, which has gone where everybody walks.
        vec2 plate = (abs(fract(p / vec2(6.2, 4.5)) - 0.5) - 0.5) * vec2(6.2, 4.5);
        vec3 deck = mix(vec3(0.17,0.30,0.26), vec3(0.27,0.41,0.34), n1 * 0.6 + n2 * 0.4);
        float rust = smoothstep(0.50, 0.66, fb(p * 0.28 + 9.0) * 0.6 + n2 * 0.4);
        deck = mix(deck, mix(vec3(0.27,0.14,0.08), vec3(0.50,0.27,0.13), n2), rust * 0.8);
        deck *= 1.0 - 0.4 * max(line(plate.x, 0.05), line(plate.y, 0.05));
        vec3 col = mix(yard, deck, ship);

        // Concrete with the marks of the water on it. It is darker and greener the deeper it gets.
        vec3 wall = mix(vec3(0.34,0.35,0.31), vec3(0.50,0.50,0.43), n1 * 0.6 + n2 * 0.4) * (0.85 + 0.3 * fb(vec2((p.x + p.y) * 1.3, vW.y * 0.2)));
        float low = max(smoothstep(${n(GROUND - 0.4)}, ${n(GROUND - DOCK.deep + 0.3)}, vW.y + n1 - 0.5), 0.0);
        col = mix(col, mix(wall, wall * vec3(0.55,0.66,0.46), low), max(steep, smoothstep(0.25, 0.6, vKind.y) * 0.65));

        // Water stands where the ground has sunk.
        float pool = smoothstep(0.60, 0.68, fb(p * 0.11 + 4.0) * 0.72 + n1 * 0.28 + low * 0.12) * (1.0 - steep) * (1.0 - ship * 0.6);
        col = mix(col, col * 0.50 + vec3(0.012,0.022,0.014), pool);

        // The slime runs out in long fingers. It boils slowly, and glows.
        vec2 z = p - vec2(${n(ZERO.x)}, ${n(ZERO.z)}); float round1 = length(z);
        float finger = texture2D(uTile, vec2(atan(z.y, z.x) / 6.2831853 * 2.0, 0.3)).r * 0.55 + n1 * 0.45;
        float reach = round1 - ${n(ZERO.r)} - (finger - 0.42) * 26.0;
        float slime = smoothstep(0.5, -0.7, reach) * step(round1, 40.0), edge = slime * smoothstep(-2.6, -0.3, reach);
        float boil = texture2D(uTile, p / 11.0 + vec2(uT * 0.006, -uT * 0.004)).r * 0.6 + texture2D(uTile, p / 4.5 - uT * 0.009).r * 0.4;
        vec2 bubbles = texture2D(uTile, p / 15.0 + vec2(0.0, uT * 0.0015)).ga;
        col = mix(col, mix(vec3(0.10,0.22,0.03), vec3(0.38,0.66,0.08), boil), slime);
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.45));
        float gloss = max(max(pool, slime * 0.9), ship * 0.25);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.7, ship), 0.12, gloss * mix(1.0, 0.85, n2));')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec2 tilt = dTar.yz * 0.6 * (1.0 - pool) * (1.0 - slime) * (1.0 - ship);
        tilt += (vec2(boil, fb(p * 2.4 + uT * 0.05)) - 0.5) * 0.5 * slime;
        normal = normalize(normal + (viewMatrix * vec4(tilt.x * close, 0.0, tilt.y * close, 0.0)).xyz);`)
      // The lamps are painted onto the ground, because real ones would cost far too much.
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        totalEmissiveRadiance += (diffuseColor.rgb * 2.6 + 0.008) * vec3(1.0, 0.68, 0.30) * vKind.w * vKind.w;
        totalEmissiveRadiance += vec3(0.14, 0.50, 0.03) * (slime * (0.06 + 0.75 * smoothstep(0.52, 0.80, boil) + 0.5 * smoothstep(0.05, 0.0, bubbles.x) * step(0.6, bubbles.y)) + edge * 0.28 + 0.16 * smoothstep(24.0, 5.0, round1) * diffuseColor.g);`);
    wetness(s, 'gloss * 0.62');
    shadeWith(s);
  };
  return { mat, name: 'aKind', size: 4, data: kinds(track, lamps) };
}

/** The murky water of the harbour, as far as anybody can see, and the land behind the walls. */
export function harbourSea(): THREE.Mesh[] {
  const mat = new THREE.MeshBasicMaterial();
  mat.customProgramCacheKey = () => 'harboursea';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uT: clock, uTile: { value: noiseTile() }, uSun: { value: SUN_DIR } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform float uT; uniform vec3 uSun; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz; vec3 eye = cameraPosition - vW; float far = length(eye); eye /= far;
        vec4 a = texture2D(uTile, p / 46.0 + uT * vec2(0.010, 0.006)), b = texture2D(uTile, p / 17.0 - uT * vec2(0.013, 0.005)), c = texture2D(uTile, p / 6.5 + uT * vec2(-0.016, 0.021));
        float calm = 1.0 - smoothstep(60.0, 420.0, far) * 0.85;
        vec3 w = normalize(vec3((a.r - b.b) * 0.34 * calm + (c.r - 0.5) * 0.20 * calm, 1.0, (b.r - a.b) * 0.34 * calm + (c.b - 0.5) * 0.20 * calm));
        float shine = 0.04 + 0.96 * pow(1.0 - max(dot(w, eye), 0.0), 5.0);
        vec3 deep = mix(vec3(0.010,0.040,0.022), vec3(0.045,0.095,0.038), a.r * 0.6 + b.r * 0.4);
        vec3 ray = reflect(-eye, w);
        vec3 sky = mix(vec3(0.26,0.28,0.14), vec3(0.075,0.11,0.075), smoothstep(0.0, 0.5, ray.y));
        diffuseColor.rgb = mix(deep, sky, shine) + vec3(1.0,0.66,0.25) * pow(max(dot(ray, uSun), 0.0), 90.0) * 0.9;
        // A skin of oil and slime drifts on it.
        float film = smoothstep(0.56, 0.72, texture2D(uTile, p / 120.0 + uT * 0.0012).r * 0.7 + a.b * 0.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085,0.20,0.025), film * 0.55 * smoothstep(260.0, 120.0, p.y));
        // Foam where it meets the quay and the ship.
        float wall = min(abs(p.y - ${n(EDGE.quay + 0.6)}), abs(abs(p.y - ${n(SHIP.z)}) - ${n(SHIP.half + 0.6)}) + step(${n(SHIP.to)}, p.x) * 50.0 + step(p.x, ${n(SHIP.from - 1)}) * 50.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34,0.38,0.24), smoothstep(1.5, 0.0, wall + (c.r - 0.5) * 2.2) * 0.6);`);
  };
  const plane = (x0: number, x1: number, z0: number, z1: number, y: number): THREE.BufferGeometry => new THREE.PlaneGeometry(x1 - x0, z1 - z0, 24, 12).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  const land = new THREE.MeshStandardMaterial({ color: '#4a4f42', roughness: 1 });
  // The land begins behind the walls, or it would fill the dry dock.
  const [side, back] = [EDGE.x + 2, EDGE.north - 2];
  return [
    new THREE.Mesh(plane(-1400, 1400, EDGE.quay - 2, 1400, SEA), mat),
    ...[[-1400, -side, EDGE.quay - 1], [-side, side, back], [side, 1400, EDGE.quay - 1]].map(([x0, x1, z1]) => new THREE.Mesh(plane(x0, x1, -1400, z1, GROUND - 0.5), land)),
  ];
}

/** How a container looks. `mark` is 0 for the usual ones, 1 for those that the cranes move, and 2 for the one with the plague. */
export interface Box { m: THREE.Matrix4; tint: THREE.Color; light: [number, number]; mark?: 0 | 1 | 2 }

/** Ribbed steel with doors at one end and a frame around it. Those that move have stripes of their own, so that nobody takes them for a wall. */
function boxMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.66, metalness: 0.08 });
  m.customProgramCacheKey = () => 'harbourbox';
  m.onBeforeCompile = (s) => {
    s.uniforms.uT = clock;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aLight, aMark; attribute vec3 aTint; varying vec3 vP, vW, vN, vO, vTint; varying vec2 vL, vMark;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vP = position; vO = normal; vL = aLight; vMark = aMark; vTint = aTint;
        vW = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz; vN = mat3(modelMatrix) * mat3(instanceMatrix) * normal;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vP, vW, vN, vO, vTint; varying vec2 vL, vMark; uniform float uT;\n${rockGlsl()}
        // The sign that everybody knows: three open rings around a small one.
        float hazard(vec2 q){
          float w = fwidth(q.x) + fwidth(q.y), on = 0.0, cut = 0.0;
          for (int i = 0; i < 3; i++) {
            float a = 1.5708 + float(i) * 2.0944; vec2 way = vec2(cos(a), sin(a));
            on = max(on, 1.0 - smoothstep(0.56, 0.56 + w, length(q - way * 0.50)));
            cut = max(cut, 1.0 - smoothstep(0.43, 0.43 + w, length(q - way * 0.62)));
            cut = max(cut, (1.0 - smoothstep(0.05, 0.05 + w, abs(dot(q, vec2(-way.y, way.x))))) * step(0.0, dot(q, way)) * step(length(q), 0.34));
          }
          float ring = 1.0 - smoothstep(0.07, 0.07 + w, abs(length(q) - 0.55));
          return max(on * (1.0 - cut), ring * (1.0 - on)) * (1.0 - smoothstep(0.0, w, 0.10 - length(q)));
        }`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec3 wn = normalize(vN), o = abs(vO);
        float far = length(vViewPosition), top = step(0.5, o.y), end = step(0.5, o.x), long1 = step(0.5, o.z), moves = step(0.5, vMark.x) * step(vMark.x, 1.5), sick = step(1.5, vMark.x);
        vec3 half1 = vec3(${n(BOX.long)}, ${n(BOX.high)}, ${n(BOX.wide)});
        // Across the side that is seen, and up.
        vec2 q = end > 0.5 ? vec2(vP.z, vP.y) : top > 0.5 ? vec2(vP.x, vP.z) : vec2(vP.x, vP.y);
        vec2 size = end > 0.5 ? half1.zy : top > 0.5 ? half1.xz : half1.xy;
        vec3 paint = vTint;
        float stripes = 0.0, sign1 = 0.0;
        if (moves > 0.5) {
          float w = fwidth(q.x + q.y) * 0.8;
          float band = step(size.x - 1.5, abs(q.x));
          stripes = band * smoothstep(0.25 - w, 0.25 + w, abs(fract((q.x + q.y) * 0.72) - 0.5)) ;
          paint = mix(paint, vec3(0.018), stripes * (1.0 - end));
        }
        if (moves + sick > 0.5 && end < 0.5) sign1 = hazard(vec2(q.x, top > 0.5 ? q.y : q.y - 0.05) / 1.05);
        paint = mix(paint, sick > 0.5 ? vec3(0.25,0.75,0.03) : vec3(0.018), sign1);
        float at = end > 0.5 ? q.x * 1.45 + 0.5 : q.x * 2.1, wave = fract(at);
        float fade = (1.0 - smoothstep(0.18, 0.5, fwidth(at))) * (1.0 - top * 0.75);
        float rib = smoothstep(0.0, 0.22, wave) * (1.0 - smoothstep(0.5, 0.72, wave));
        float rim = max(step(size.x - 0.17, abs(q.x)), step(size.y - 0.14, abs(q.y)));
        vec3 col = paint * mix(1.0, mix(0.72, 1.06, rib), fade * (1.0 - rim)) * mix(1.0, 0.80, rim);
        // Two doors with long bars.
        if (end > 0.5) col *= 1.0 - 0.5 * (1.0 - smoothstep(0.03, 0.05, abs(abs(q.x) - 0.55))) * (1.0 - rim) - 0.6 * (1.0 - smoothstep(0.015, 0.035, abs(q.x)));
        // The corners are made of cast iron.
        col = mix(col, vec3(0.06), step(size.x - 0.22, abs(q.x)) * step(size.y - 0.20, abs(q.y)) * (1.0 - moves * 0.6));
        vec2 wall = mix(mix(vW.zy, vW.xy, step(abs(wn.x), abs(wn.z))), vW.xz, top);
        float big = fb(wall * 0.5 + vW.xz * 0.13), fine = fb(wall * 2.3), run = fb(vec2((wall.x + vW.x * 0.3) * 2.4, wall.y * 0.2));
        float rust = smoothstep(0.52, 0.68, big * 0.5 + fine * 0.2 + run * 0.36 - 0.02) * (1.0 - moves * 0.75);
        col = mix(col * (0.82 + 0.36 * fine), mix(vec3(0.085,0.030,0.013), vec3(0.34,0.115,0.035), fine * 0.6 + big * 0.5), rust * 0.85);
        // Dirty water has run down from the roof, and the slime drips out of one of them.
        col *= 1.0 - 0.35 * (1.0 - top) * smoothstep(0.35, 0.65, run) * smoothstep(-1.4, 1.4, vP.y);
        float drip = sick * (1.0 - top) * smoothstep(0.0, 0.25, fb(vec2(wall.x * 1.9, 3.0)) * 2.4 - 0.55 - (vP.y + 1.45) * 0.32);
        col = mix(col, vec3(0.13,0.42,0.02), drip);
        diffuseColor.rgb = col;
        float hgt = rib * 0.05 * fade * (1.0 - rim) * (1.0 - top) + fine * 0.01;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(0.5, 0.95, max(rust, top * 0.5)), 0.15, drip);')
      .replace('#include <normal_fragment_maps>', 'normal = dent(-vViewPosition, normal, hgt, 0.9);')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vec3(0.16,0.72,0.02) * (drip * 0.2 + sign1 * sick * 0.8);
        totalEmissiveRadiance += moves * vTint * (0.05 + vMark.y * 0.9 * (1.0 - stripes) * (1.0 - sign1) * step(size.x - 1.5, abs(q.x)));`);
    shadeWith(s);
  };
  return m;
}
/** All containers of a list in one draw call. */
export function boxes(list: Box[]): THREE.InstancedMesh {
  const g = new THREE.BoxGeometry(BOX.long * 2, BOX.high * 2, BOX.wide * 2);
  g.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((b) => b.tint.toArray())), 3));
  g.setAttribute('aLight', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((b) => b.light)), 2));
  g.setAttribute('aMark', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((b) => [b.mark ?? 0, 0])), 2));
  const mesh = new THREE.InstancedMesh(g, boxMaterial(), list.length);
  list.forEach((b, i) => mesh.setMatrixAt(i, b.m));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}
