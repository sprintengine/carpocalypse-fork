import * as THREE from 'three';
import { along, CAVES, LIGHTHOUSE, spot } from '../sim/maps/coastworks';
import { smoothstep } from '../sim/noise';
import type { Prop } from '../sim/props';
import type { Sample, Track } from '../sim/track';
import { dome } from './dome';
import { clock } from './hell';
import { BASALT_GLSL, noiseTile, rockGlsl, shadeWith, SUN_DIR } from './rock';
import { buildPiste, type TileLook } from './snow';
import { LAYER, wetness } from './surface';

/** Dusk in a storm. There is a lot of soft light from the clouds, so that everybody can read the road, and one last warm strip of sky in the west. */
export const COAST = {
  haze: '#6d838b', fog: [90, 1500] as [number, number], sun: ['#ffcfae', 2.3] as [string, number],
  above: '#a9c3cf', below: '#5d6766', ambient: 1.95, shine: 0.62, bloom: 0.3, garage: 1.3, shafts: 0.18, heat: 0,
};
/** The one warm colour of this map: the lamps, and the light of the harbour. */
export const LAMP = '#ffc14d';

/** Low clouds that move fast, the last light under them in the west, and lightning far away that only makes a cloud glow. */
export function coastSky(): THREE.Group {
  const g = new THREE.Group();
  g.add(dome(/* glsl */ `varying vec3 vD; uniform vec3 uSun; uniform sampler2D uTile; uniform float uT;
    void main(){
      vec3 d = normalize(vD); float h = max(d.y, 0.0);
      float west = max(dot(normalize(d.xz + 1e-5), normalize(uSun.xz)), 0.0);
      vec3 haze = mix(vec3(0.43,0.515,0.545), vec3(0.72,0.60,0.49), pow(west, 3.0));
      vec3 c = mix(haze, vec3(0.36,0.44,0.48), smoothstep(0.02, 0.30, h));
      // The strip of clear sky between the sea and the clouds.
      float band = smoothstep(-0.02, 0.03, d.y) * smoothstep(0.17, 0.04, d.y);
      c = mix(c, vec3(1.0,0.72,0.42), band * pow(west, 5.0) * 0.95);
      c = mix(c, vec3(0.62,0.70,0.72), band * (1.0 - pow(west, 2.0)) * 0.35);
      // Two layers of cloud. The lower one is darker, torn, and faster.
      vec2 q = d.xz / (h + 0.14) * 0.055;
      float a = texture2D(uTile, q + uT * vec2(0.0011, -0.0004)).r * 0.65 + texture2D(uTile, q * 2.7 + uT * vec2(0.0021, -0.0006)).r * 0.35;
      float b = texture2D(uTile, q * 0.62 + 0.37 + uT * vec2(0.0016, -0.0008)).r * 0.6 + texture2D(uTile, q * 1.9 + 0.11 + uT * vec2(0.0032, -0.0012)).r * 0.4;
      float thick = smoothstep(0.36, 0.66, a), low = smoothstep(0.50, 0.70, b);
      vec3 cloud = mix(vec3(0.44,0.52,0.55), vec3(0.19,0.245,0.275), thick);
      cloud = mix(cloud, vec3(0.135,0.18,0.205), low * 0.8);
      // From below, the low sun lights whatever hangs in front of it.
      cloud += vec3(0.62,0.31,0.13) * pow(west, 3.0) * smoothstep(0.55, 0.08, h) * (0.25 + 0.75 * (1.0 - low)) * (0.35 + 0.65 * (1.0 - thick));
      c = mix(c, cloud, smoothstep(0.05, 0.20, h + (a - 0.5) * 0.10));
      // Now and then one cloud glows for a second. It swells up slowly, so it never flashes.
      float slot = floor(uT / 19.0), t = uT - slot * 19.0;
      vec2 dice = fract(sin(vec2(slot * 12.99, slot * 78.23)) * 4375.85);
      t -= 2.0 + dice.x * 9.0;
      float glow = t < 0.0 ? 0.0 : smoothstep(0.0, 0.35, t) * exp(-t * 1.7);
      float turn = 0.6 + dice.y * 3.0;
      float near = max(dot(normalize(d.xz + 1e-5), vec2(cos(turn), -sin(turn))), 0.0);
      c += vec3(0.50,0.60,0.74) * glow * pow(near, 14.0) * smoothstep(0.55, 0.10, h) * (0.35 + 0.65 * (1.0 - low)) * 0.75;
      c = mix(c, haze, smoothstep(0.012, -0.02, d.y));
      gl_FragColor = vec4(pow(c, vec3(1.35)), 1.0);
      #include <colorspace_fragment>
    }`, { uSun: { value: SUN_DIR }, uTile: { value: noiseTile() }, uT: clock }));
  return g;
}

/** Calls `f` for every corner of the land near some samples of a road, with how far it is from their edge. */
function near(track: Track, samples: Sample[], reach: number, f: (k: number, edge: number, p: Sample) => void): void {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  for (const p of samples) {
    const r = p.half + reach;
    for (let ix = Math.max(0, Math.ceil((p.x - r + halfX) / cell)); ix <= Math.min(nx, (p.x + r + halfX) / cell); ix++) {
      for (let iz = Math.max(0, Math.ceil((p.z - r + halfZ) / cell)); iz <= Math.min(nz, (p.z + r + halfZ) / cell); iz++) {
        f(ix * (nz + 1) + iz, Math.hypot(ix * cell - halfX - p.x, iz * cell - halfZ - p.z) - p.half, p);
      }
    }
  }
}
const inCave = (name: string): ((p: Sample) => boolean) => {
  const c = CAVES.find((q) => q.way === name);
  return (p) => !!c && p.d > c.from && p.d < c.to;
};

/** Under the rock of a tunnel there is no sun, and only a little light from its lamps. */
export function coastShade(track: Track): { sun: Float32Array; sky: Float32Array } {
  const [sun, sky] = [new Float32Array(track.heights.length).fill(1), new Float32Array(track.heights.length).fill(1)];
  for (const c of CAVES) {
    const route = track.routes.find((r) => r.name === c.way)!;
    near(track, route.samples.filter(inCave(c.way)), 4, (k, _, p) => {
      sun[k] = 0;
      // Some daylight comes in at both ends.
      sky[k] = Math.min(sky[k], 0.5 + 0.3 * smoothstep(26, 0, Math.min(p.d - c.from, c.to - p.d)));
    });
  }
  return { sun, sky };
}

/** Everything that shines on the ground: the lamps beside the road, those in the tunnels, and the light in the harbour. */
function lights(track: Track, props: Prop[]): { x: number; z: number; r: number; much: number }[] {
  const out = props.filter((p) => p.kind === 'lamp').map((p) => ({ x: p.x + Math.cos(p.yaw) * -2.4, z: p.z + Math.sin(p.yaw) * 2.4, r: 11, much: 0.8 }));
  for (const c of CAVES) for (const { d } of caveLamps(c)) {
    const p = along(c.way)(d);
    out.push({ x: p.x, z: p.z, r: 10, much: 0.85 });
  }
  const light = spot(LIGHTHOUSE.d, 4);
  out.push({ x: light.x, z: light.z, r: 40, much: 0.35 });
  return out;
}
/** A lamp hangs on the wall of a tunnel every 18 metres, first on one side and then on the other. */
export const caveLamps = (c: { from: number; to: number }): { d: number; side: 1 | -1 }[] =>
  Array.from({ length: Math.floor((c.to - c.from - 6) / 18) + 1 }, (_, i) => ({ d: c.from + 5 + i * 18, side: i % 2 ? 1 : -1 }));

/** For every corner of the land: how much coast road there is, how much of the roads beside it, how much of the short cuts, and how much lamp light. */
function kinds(track: Track, props: Prop[]): Float32Array {
  const out = new Float32Array(track.heights.length * 4);
  for (const r of track.routes) {
    const channel = r.name.startsWith('main') ? 0 : r.name.startsWith('cave') || r.name === 'pier' ? 2 : 1;
    near(track, r.samples.filter((p) => p.solid && !p.deck), 2, (k, edge) => {
      out[k * 4 + channel] = Math.max(out[k * 4 + channel], 1 - smoothstep(-1, 1.4, edge));
    });
  }
  const { nx, nz, cell, halfX, halfZ } = track.world;
  for (const l of lights(track, props)) {
    for (let ix = Math.max(0, Math.ceil((l.x - l.r + halfX) / cell)); ix <= Math.min(nx, (l.x + l.r + halfX) / cell); ix++) {
      for (let iz = Math.max(0, Math.ceil((l.z - l.r + halfZ) / cell)); iz <= Math.min(nz, (l.z + l.r + halfZ) / cell); iz++) {
        const k = (ix * (nz + 1) + iz) * 4 + 3;
        out[k] = Math.min(1.2, out[k] + l.much * Math.max(0, 1 - Math.hypot(ix * cell - halfX - l.x, iz * cell - halfZ - l.z) / l.r) ** 2);
      }
    }
  }
  return out;
}

/** Black rock, wet grass on what is flat, a dark shore, and roads that shine with rain. */
export function coastGround(track: Track, props: Prop[]): TileLook {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  mat.customProgramCacheKey = () => 'coast';
  mat.onBeforeCompile = (s) => {
    s.uniforms.uT = clock;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask, aKind; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying float vA; varying vec4 vKind; varying vec3 vW, vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = aKind; vL = aLight; vA = aAcross; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vA; varying vec2 vL; varying vec4 vKind; varying vec3 vW, vN; uniform float uT;\n${rockGlsl(true)}${BASALT_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz; vec3 up = normalize(vN);
        measure(vW, up);
        float far = length(vViewPosition), n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.045), steep = 1.0 - up.y;
        float close = 1.0 - smoothstep(60.0, 200.0, far);
        float green = smoothstep(0.46, 0.66, big * 0.7 + n1 * 0.45 - steep * 0.6) * smoothstep(0.42, 0.62, vL.y) * smoothstep(3.4, 6.0, vW.y + n1 * 2.0);
        float shore = smoothstep(3.9, 2.4, vW.y + (n1 - 0.5) * 1.1);
        // How high the stones stick out moves the edge of a road by 0.125 at the most.
        bool open = max(vKind.x, max(vKind.y, vKind.z)) + (n1 - 0.5) * 0.40 < 0.75;
        vec3 hGrass, hRoad;
        vec4 dGrass = surface(${LAYER.grass}.0, p * 0.17, green > 0.0 && open, hGrass), dRoad = surface(${LAYER.gravel}.0, p * 0.3, green < 1.0 || shore > 0.0 || max(vKind.x, max(vKind.y, vKind.z)) + (n1 - 0.5) * 0.40 > 0.20, hRoad);
        // Short grass that the salt and the wind have left, with bare stony ground in it.
        vec3 grass = mix(vec3(0.17,0.225,0.175), vec3(0.36,0.375,0.235), n2 * 0.4 + big * 0.55) * (1.0 + dGrass.w * 0.62) * hGrass;
        // Brown heather grows in patches.
        grass = mix(grass, vec3(0.29,0.215,0.195) * (0.8 + 0.5 * n2), smoothstep(0.52, 0.66, fb(p * 0.09 + 11.0)) * 0.6);
        // Yellow grass on the dry humps, and moss that is nearly bright where the wet gathers.
        float humps = smoothstep(0.52, 0.68, n1 * 0.55 + big * 0.5), moss = smoothstep(0.47, 0.36, big * 0.6 + n2 * 0.4);
        grass = mix(grass, vec3(0.40,0.345,0.19) * (0.75 + 0.5 * n2), humps * 0.62);
        grass = mix(grass, vec3(0.16,0.30,0.12) * (0.8 + 0.6 * n2), moss * 0.8);
        vec3 stony = mix(vec3(0.25,0.27,0.27), vec3(0.40,0.41,0.39), n1) * (1.0 + dRoad.w * 0.8) * hRoad;
        vec3 col = mix(stony, grass, green);

        // Tall black columns on everything steep, a little blue from the sky.
        float hgt = 0.0; vec3 bend = vec3(0.0);
        float r = smoothstep(0.17, 0.33, steep + (n2 - 0.5) * 0.16);
        if (r + fwidth(r) > 0.0) col = mix(col, basalt(vW, up, far, hgt, bend) * vec3(1.45,1.62,1.75) + vec3(0.03,0.04,0.045), r);

        // The waves keep the shore black and shining, and leave a line of weed and foam.
        col = mix(col, mix(vec3(0.115,0.135,0.14), vec3(0.23,0.255,0.25), n2) * (1.0 + dRoad.w * 0.7) * hRoad, shore * (1.0 - r * 0.5));
        col = mix(col, vec3(0.62,0.70,0.70), shore * smoothstep(0.62, 0.72, n1 * 0.5 + n2 * 0.5) * 0.35);

        float edge = (n1 - 0.5) * 0.40 + (dRoad.x - 0.5) * 0.25;
        float main1 = smoothstep(0.38, 0.56, vKind.x + edge * 0.6), side1 = smoothstep(0.36, 0.60, vKind.y + edge), cut1 = smoothstep(0.36, 0.60, vKind.z + edge);
        float road = max(main1, max(side1, cut1)), pool = 0.0;
        if (road > 0.0) {
          float wob = (fb(p * 0.07, stepFlat() * 0.07) - 0.5) * 2.2, ruts = 0.0;
          for (int i = 0; i < 4; i++) { float c = 0.9 + float(i) * 2.15; ruts = max(ruts, 1.0 - smoothstep(0.22, 0.75, abs(abs(vA + wob * 0.4) - c))); }
          // The coast road is black. The roads beside it are pale gravel, and the short cuts are red earth.
          vec3 wayM = mix(vec3(0.150,0.172,0.188), vec3(0.235,0.258,0.272), n1 * 0.55 + n2 * 0.45) * (1.0 - ruts * 0.22);
          vec3 wayS = mix(vec3(0.42,0.46,0.46), vec3(0.62,0.65,0.62), n1 * 0.6 + n2 * 0.4) * (1.0 - ruts * 0.26);
          vec3 wayC = mix(vec3(0.42,0.25,0.18), vec3(0.62,0.39,0.27), n1 * 0.6 + n2 * 0.4) * (1.0 - ruts * 0.24);
          vec3 way = mix(mix(wayS, wayC, cut1), wayM, main1) * (1.0 + dRoad.w * mix(0.9, 0.45, main1)) * hRoad;
          // Rain stands in the ruts and in the hollows.
          pool = smoothstep(0.55, 0.66, fb(p * 0.13 + 4.0, stepFlat() * 0.13) * 0.72 + ruts * 0.12 + n1 * 0.18) * road * smoothstep(0.965, 0.985, up.y);
          way = mix(way, way * 0.62 + vec3(0.015,0.022,0.028), pool);
          col = mix(col, way, road);
        }
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.45));
        float gloss = max(max(pool, road * main1 * 0.62), max(shore * 0.55, road * 0.28));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.62, r), 0.13, gloss * mix(1.0, 0.86, n2));')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec2 tilt = mix(dGrass.yz * 0.8, dRoad.yz * mix(0.9, 0.42, main1), max(road, 1.0 - green)) * (1.0 - r) * (1.0 - pool);
        // Drops make rings in the puddles.
        vec2 cell = floor(p * 1.4), at = fract(p * 1.4) - 0.5; float seed = fract(sin(dot(cell, vec2(12.99, 78.23))) * 43758.5), age = fract(uT * 1.1 + seed);
        float ring = sin((length(at) - age * 0.5) * 42.0) * smoothstep(0.09, 0.0, abs(length(at) - age * 0.5)) * (1.0 - age) * (1.0 - smoothstep(14.0, 34.0, far));
        tilt += normalize(at + 1e-4) * ring * 0.13 * max(pool, main1 * 0.25);
        normal = normalize(normal + (viewMatrix * vec4((vec3(tilt.x, 0.0, tilt.y) + bend * 0.9 * r) * close, 0.0)).xyz);
        normal = dent(-vViewPosition, normal, hgt, r * 0.4 * (1.0 - smoothstep(20.0, 75.0, far)));`)
      // The lamps are painted onto the ground, because real ones would cost far too much.
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += (diffuseColor.rgb * 3.4 + 0.012) * vec3(1.0, 0.60, 0.20) * vKind.w * vKind.w * (1.0 - r * 0.4);');
    wetness(s, 'gloss * 0.62');
    shadeWith(s);
    // The low sun would turn the wet road into bright sand.
    s.fragmentShader = s.fragmentShader.replace('reflectedLight.directSpecular *= vL.x;', 'reflectedLight.directSpecular *= vL.x * mix(1.0, 0.24, road); reflectedLight.directDiffuse *= mix(1.0, 0.62, main1);');
  };
  return { mat, name: 'aKind', size: 4, data: kinds(track, props) };
}

/** The high roads: bleached planks across, two darker tracks, a yellow line along both edges, and arrows before the leap. */
export function coastPiste(track: Track): THREE.Group {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide });
  // Only the bottom casts the shadow, and it is the front of its triangles. With both sides the road would lie in its own.
  mat.shadowSide = THREE.FrontSide;
  mat.customProgramCacheKey = () => 'coastdeck';
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aDeck; varying vec4 vDeck; varying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeck = aDeck; vW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vDeck; varying vec3 vW;\n${rockGlsl()}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float n1 = fb(vW.xz * 0.35 + vW.y), n2 = fb(vW.xz * 1.7), gap = 0.0;
        if (vDeck.y > 0.5) {
          // vDeck: how far to the right, where the edge is, how far it still is to the leap, and how far along.
          float row = vDeck.w / 0.62, id = floor(row), f = fract(row), soft = fwidth(row);
          float tone = texture2D(uTile, vec2(id * 0.0713, 0.31)).b, grain = texture2D(uTile, vec2(vDeck.x * 0.07 + tone, id * 0.137 + f * 0.03)).r;
          vec3 col = mix(vec3(0.50,0.44,0.36), vec3(0.78,0.70,0.57), tone * 0.55 + grain * 0.45);
          gap = (1.0 - smoothstep(0.05, 0.05 + soft + 0.03, min(f, 1.0 - f))) * (1.0 - smoothstep(0.4, 1.2, soft));
          col *= 1.0 - 0.72 * gap;
          col *= 1.0 - 0.30 * (1.0 - smoothstep(0.25, 0.80, abs(abs(vDeck.x) - 1.5)));
          float inside = vDeck.y - abs(vDeck.x), px = fwidth(vDeck.x) + 0.02;
          col = mix(col, vec3(1.0,0.76,0.20), smoothstep(0.72 + px, 0.72, inside) * (0.62 + 0.38 * smoothstep(0.3, 0.45, n2)));
          float chevron = abs(fract((vDeck.z + abs(vDeck.x) * 0.9) / 6.0) - 0.5) * 2.0;
          col = mix(col, vec3(0.93,0.27,0.15), step(chevron, 0.34) * step(3.0, vDeck.z) * step(vDeck.z, 30.0) * step(1.1, inside));
          col = mix(col, mix(vec3(0.93,0.93,0.90), vec3(0.80,0.12,0.08), step(0.5, fract(vDeck.x * 0.4))), step(-0.5, vDeck.z) * step(vDeck.z, 1.6));
          diffuseColor.rgb = pow(col, vec3(1.45));
        } else diffuseColor.rgb *= 0.7 + 0.6 * n1;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.34, 0.8, smoothstep(0.35, 0.65, n1 + n2 * 0.3 + gap));')
      .replace('#include <lights_fragment_begin>', 'vec2 vL = vec2(1.0);\n#include <lights_fragment_begin>');
    shadeWith(s);
  };
  const lips = new Map<Sample, number>();
  for (const r of track.routes) {
    let lip = Infinity;
    for (let i = r.samples.length - 1; i >= 0; i--) {
      const p = r.samples[i];
      if (!p.solid) lip = p.d;
      else lips.set(p, lip - p.d);
    }
  }
  return buildPiste(track, { side: '#4a4138', cap: '#6b6051', rail: '#5b5145', road: '#b3a386', under: '#2e2a26', leg: '#3d352d', post: '#4b4037' }, undefined, { mat, kinds: (p) => [lips.get(p) ?? 999, p.d] });
}

/** The lines on the coast road. They are strips of their own, because the corners of the ground are too far apart for a sharp line. */
export function coastLines(track: Track, { ways = 'main', edges = true, middle = '#ffc14d', on = () => true }: { /** Which roads have any, by the beginning of their names. */ ways?: string; edges?: boolean; middle?: string; /** Where the road is not covered by anything. */ on?: (p: Sample) => boolean } = {}): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -14 });
  mat.customProgramCacheKey = () => 'coastlines';
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: noiseTile() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uTile;')
      // The paint is worn, but never gone, because it shows people the way in the dusk.
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a = (0.55 + 0.45 * smoothstep(0.36, 0.52, texture2D(uTile, vW.xz * 0.055).r)) * (1.0 - smoothstep(170.0, 240.0, length(vViewPosition)));');
  };
  const taken = (p: Sample, x: number, z: number): boolean => track.routes.some((r) => !r.name.startsWith(ways) && r.samples.some((q) => q.solid && !q.deck && Math.abs(q.y - p.y) < 2 && Math.abs(q.x - x) < 8 && Math.hypot(q.x - x, q.z - z) < q.half + 0.3));
  const CHUNK = 60;
  for (const r of track.routes) {
    if (!r.name.startsWith(ways)) continue;
    for (let from = 0; from < r.samples.length - 1; from += CHUNK) {
      const [pos, col, idx]: number[][] = [[], [], []];
      const strip = (lane: (p: Sample) => number, wide: number, colour: THREE.Color, on: (p: Sample, i: number) => boolean): void => {
        let last = -1;
        for (let i = from; i <= Math.min(from + CHUNK, r.samples.length - 1); i++) {
          const p = r.samples[i];
          if (!on(p, i)) { last = -1; continue; }
          const n = pos.length / 3;
          for (const e of [-wide, wide]) {
            const o = lane(p) + e;
            const [x, z] = [p.x - p.tz * o, p.z + p.tx * o];
            pos.push(x, track.heightAt(x, z) + 0.035, z);
            col.push(colour.r, colour.g, colour.b);
          }
          if (last >= 0) idx.push(last, last + 1, n, n, last + 1, n + 1);
          last = n;
        }
      };
      const [pale, yellow] = [new THREE.Color('#dfe6e2'), new THREE.Color(middle)];
      for (const side of edges ? [-1, 1] : []) {
        const lane = (p: Sample): number => side * (p.half - 0.55);
        strip(lane, 0.17, pale, (p) => p.solid && !taken(p, p.x - p.tz * lane(p), p.z + p.tx * lane(p)));
      }
      const dash = Math.max(1, Math.round(4 / r.step));
      strip(() => 0, 0.13, yellow, (p, i) => p.solid && on(p) && i % (dash * 3) <= dash);
      if (!idx.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
  return group;
}
