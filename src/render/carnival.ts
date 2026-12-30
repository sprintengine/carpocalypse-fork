import * as THREE from 'three';
import { BUMPERS, PLACES } from '../sim/maps/carnivalways';
import { beside, HUB, onLap, POND } from '../sim/maps/carnivalroute';
import { BOOTHS } from '../sim/maps/carnivalwalls';
import type { Route, Sample, Track } from '../sim/track';
import { raceTime } from './carnivalkit';
import { dome } from './dome';
import { clock } from './hell';
import { around, deckMaterial, isMain, lipOf, paintMaterial, placeOn, roadEdges, roadPaint, routeOf } from './roadside';
import { noiseTile, rockGlsl, shadeWith, SUN_DIR } from './rock';
import { buildPiste, type TileLook } from './snow';
import { LAYER, wetness } from './surface';

/** A clear night over a fair. The moon gives plenty of blue light, so that everybody can read the road, and the bulbs colour the haze. */
export const CARNIVAL = {
  haze: '#3d3a78', fog: [70, 900] as [number, number], sun: ['#c4d0ff', 3.3] as [string, number],
  above: '#7f8fe0', below: '#8a5a9c', ambient: 2.5, shine: 0.95, bloom: 0.25, garage: 1.5, bulbs: 7, shafts: 0, heat: 0,
};
/** The bulbs of the whole fair have these colours, one after the other. */
export const BULB = ['#ff4fa0', '#38e1ee', '#ffd23c'] as const;

/** Deep blue with stars, a big moon over the hills, two dark rows of hills, and the light of the fair in the haze above them. */
export function carnivalSky(): THREE.Group {
  const g = new THREE.Group();
  g.add(dome(/* glsl */ `varying vec3 vD; uniform vec3 uSun; uniform sampler2D uTile; uniform float uT;
    float dice(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 d = normalize(vD); float h = d.y;
      vec2 way = normalize(d.xz + 1e-5);
      vec3 c = mix(vec3(0.175,0.20,0.45), vec3(0.055,0.075,0.23), smoothstep(0.03, 0.62, h));
      // The bulbs shine into the haze: pink and violet all round, and a little gold right above the hills.
      float round = atan(d.z, d.x), turn = 0.5 + 0.14 * sin(round * 2.0 + 0.7) + 0.10 * sin(round * 5.0 + 2.0);
      c += mix(vec3(0.34,0.10,0.33), vec3(0.10,0.21,0.36), smoothstep(0.35, 0.65, turn)) * exp(-max(h, 0.0) * 7.5) * 0.95;
      c += vec3(0.32,0.17,0.10) * exp(-max(h, 0.0) * 17.0) * 0.55;
      // Stars, each in a square of its own. A few of them twinkle.
      vec2 q = vec2(atan(d.z, d.x) * 28.0, h * 46.0), id = floor(q), at = fract(q) - 0.5;
      float r1 = dice(id), r2 = dice(id + 7.7), r3 = dice(id + 3.1);
      vec2 off = at - (vec2(r2, r3) - 0.5) * 0.7; off.x *= sqrt(max(0.02, 1.0 - h * h)) * 0.98; off.y *= 0.6;
      float star = smoothstep(0.075 + 0.04 * r3, 0.0, length(off)) * step(0.62, r1) * smoothstep(0.10, 0.36, h) * smoothstep(0.985, 0.90, h);
      c += mix(vec3(0.75,0.85,1.0), vec3(1.0,0.88,0.72), r2) * star * (0.35 + 0.65 * r3) * (0.8 + 0.2 * sin(uT * (1.0 + r2 * 3.0) + r1 * 40.0));
      // The moon stands lower than its light comes from, so that people see it over the hills.
      vec3 to = normalize(vec3(uSun.x, 0.30 * length(uSun.xz), uSun.z)), side = normalize(cross(to, vec3(0.0, 1.0, 0.0))), up = cross(side, to);
      vec2 m = vec2(dot(d, side), dot(d, up)) / 0.082; float l = length(m), ahead = step(0.0, dot(d, to));
      float seas = smoothstep(0.42, 0.62, texture2D(uTile, m * 0.045 + 0.21).r * 0.7 + texture2D(uTile, m * 0.11 + 0.6).r * 0.3);
      vec3 moon = mix(vec3(1.0,0.97,0.86), vec3(0.80,0.80,0.84), seas * 0.75) * (1.0 - 0.28 * l * l);
      c += vec3(0.42,0.45,0.70) * (exp(-l * 0.75) * 0.75 + exp(-l * 0.22) * 0.22) * ahead;
      c = mix(c, moon * 1.12, smoothstep(1.0, 0.965, l) * ahead);
      // Thin clouds, and the moon behind them.
      vec2 k = d.xz / (max(h, 0.0) + 0.16) * 0.05;
      float cloud = smoothstep(0.50, 0.74, texture2D(uTile, k * vec2(0.6, 1.5) + uT * vec2(0.0006, 0.0002)).r * 0.6 + texture2D(uTile, k * vec2(1.7, 3.6) + uT * vec2(0.0011, 0.0003)).r * 0.4);
      c = mix(c, vec3(0.30,0.27,0.52) + vec3(0.40,0.40,0.46) * exp(-l * 0.35) * ahead, cloud * smoothstep(0.04, 0.16, h) * smoothstep(0.75, 0.3, h) * 0.55);
      // Two rows of hills. The far one is lost in the haze.
      float far1 = 0.050 + 0.055 * texture2D(uTile, way * 0.23).r + 0.010 * texture2D(uTile, way * 1.3).r, near1 = 0.018 + 0.052 * texture2D(uTile, way * 0.31 + 0.5).r + 0.008 * texture2D(uTile, way * 2.3).r;
      float px = fwidth(h) + 1e-4;
      c = mix(c, vec3(0.20,0.17,0.40), smoothstep(far1 + px, far1 - px, h));
      c = mix(c, vec3(0.115,0.11,0.27), smoothstep(near1 + px, near1 - px, h));
      gl_FragColor = vec4(pow(c, vec3(2.0)), 1.0);
      #include <colorspace_fragment>
    }`, { uSun: { value: SUN_DIR }, uTile: { value: noiseTile() }, uT: clock }));
  return g;
}

/** The red road into the mouth of the clown, the dark one of the ghost train, or any other. */
export const isCut = (r: Route): boolean => r.name === 'mouth' || r.name === 'ghost train';

/** A pool of light on the ground, in one colour. It is painted into the land, because real lamps would cost far too much. */
export interface Pool { x: number; z: number; r: number; colour: string; much: number }

/** For every corner of the land: how far it is from the edge of the main road, of the roads beside it, of the short cuts, and of the paths for people on foot. Between the corners that gives lines as sharp as the picture. */
function edges(track: Track): Float32Array {
  const { out, put } = roadEdges(track, (r) => (isMain(r) ? 0 : isCut(r) ? 2 : 1));
  // Paths lead from the big wheel to the rides.
  put(3, HUB[0], HUB[1], 40);
  for (const [d, half] of [[60, 3], [1385, 3], [1500, 3], [1560, 3]]) {
    const p = onLap(d);
    const [mx, mz] = [(HUB[0] + p.x) / 2 + 12, (HUB[1] + p.z) / 2 - 12];
    for (let i = 0; i <= 90; i++) {
      const [t, u] = [i / 90, 1 - i / 90];
      put(3, u * u * HUB[0] + 2 * u * t * mx + t * t * p.x, u * u * HUB[1] + 2 * u * t * mz + t * t * p.z, half);
    }
  }
  return out;
}

/** The light of all lamps on every corner of the land. */
function lamplight(track: Track, pools: Pool[]): Float32Array {
  const out = new Float32Array(track.heights.length * 4);
  const c = new THREE.Color();
  for (const { x, z, r, colour, much } of pools) {
    c.set(colour);
    around(track, x, z, r, (k, dx, dz) => {
      const a = much * Math.max(0, 1 - (dx * dx + dz * dz) / (r * r)) ** 2;
      out[k * 4] += c.r * a;
      out[k * 4 + 1] += c.g * a;
      out[k * 4 + 2] += c.b * a;
    });
  }
  // How near the water of the pond is.
  around(track, POND.x, POND.z, POND.r + 8, (k, dx, dz) => (out[k * 4 + 3] = Math.max(0, 1 - Math.max(0, Math.hypot(dx, dz * POND.flat) - POND.r + 4) / 7)));
  return out;
}

/** The light that the strings of bulbs throw on the roads, each patch in the colour of the bulbs there. */
export function roadPools(track: Track): Pool[] {
  return track.routes.flatMap((r, n) => r.samples.flatMap((p, i): Pool[] =>
    i % 9 !== 4 || !p.solid || p.deck ? [] : [{ x: p.x - p.tz * p.half * (i % 2 ? 1 : -1), z: p.z + p.tx * p.half * (i % 2 ? 1 : -1), r: p.half + 11, colour: BULB[(Math.floor(i / 9) + n) % 3], much: 0.42 }]));
}

/** Mown lawns at night, tar with a pale kerb, and the colours of the bulbs on all of it. */
export function carnivalGround(track: Track, pools: Pool[]): TileLook {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  mat.customProgramCacheKey = () => 'carnival';
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask, aKind; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying float vA; varying vec4 vEdge, vLamp; varying vec3 vW, vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = aMask; vLamp = aKind; vL = aLight; vA = aAcross; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vA; varying vec2 vL; varying vec4 vEdge, vLamp; varying vec3 vW, vN;\n${rockGlsl(true)}`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz; vec3 up = normalize(vN);
        measure(vW, up);
        float far = length(vViewPosition), n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.045), steep = 1.0 - up.y;
        float close = 1.0 - smoothstep(60.0, 200.0, far);
        // How soft a line has to be, so that it does not flicker far away.
        float soft = clamp(max(length(stepX.xz), length(stepY.xz)) * 0.7, 0.05, 2.5);
        float wob = (n2 - 0.5) * 0.16 * close;
        float path = smoothstep(soft + 0.3, -soft, vEdge.w + (n2 - 0.5) * 1.1);
        float edge = min(vEdge.x, min(vEdge.y, vEdge.z)) + wob, road = smoothstep(soft, -soft, edge), kerb = smoothstep(soft, -soft, edge - 0.85);
        vec3 hGrass, hRoad;
        vec4 dGrass = surface(${LAYER.grass}.0, p * 0.17, road < 1.0, hGrass), dRoad = surface(${LAYER.tar}.0, p * 0.3, kerb + path > 0.0, hRoad);
        vec3 col = mix(vec3(0.135,0.265,0.300), vec3(0.235,0.405,0.360), n2 * 0.45 + big * 0.55) * (1.0 + dGrass.w * 0.55) * hGrass;
        // The lawns are mown in wide stripes, and the hills round the fair are wild and violet.
        col *= 0.94 + 0.12 * smoothstep(0.45, 0.55, abs(fract((p.x + p.y * 0.35) / 14.0) - 0.5) * 2.0) * close;
        col = mix(col, vec3(0.185,0.165,0.36) * (0.75 + 0.6 * n1), smoothstep(15.0, 24.0, vW.y + (big - 0.5) * 6.0) * 0.85);
        // Mud and reeds round the pond.
        col = mix(col, mix(vec3(0.15,0.15,0.20), vec3(0.24,0.23,0.26), n2), vLamp.w * smoothstep(0.02, 0.16, steep + vLamp.w * 0.05));
        col = mix(col, mix(vec3(0.33,0.30,0.44), vec3(0.46,0.42,0.55), n1 * 0.6 + n2 * 0.4) * (1.0 + dRoad.w * 0.8) * hRoad, path * 0.92);
        float main1 = smoothstep(soft, -soft, vEdge.x), cut1 = smoothstep(soft, -soft, vEdge.z);
        // A dark line of dirt on the outside makes the kerb stand out from the lawn.
        col *= 1.0 - 0.45 * smoothstep(2.2, 0.8, edge) * (1.0 - road);
        float bricks = 0.86 + 0.14 * smoothstep(0.36, 0.64, n2) - 0.10 * dRoad.w;
        col = mix(col, vec3(0.80,0.78,0.92) * bricks, kerb);
        if (road > 0.0) {
          float ruts = 0.0;
          for (int i = 0; i < 4; i++) { float c = 0.9 + float(i) * 2.15; ruts = max(ruts, 1.0 - smoothstep(0.22, 0.85, abs(abs(vA + (big - 0.5) * 2.0) - c))); }
          // The main road is grey-blue tar, the ways round are lilac, the one to the clown is red, and the ghost train is violet.
          vec3 wayM = mix(vec3(0.335,0.340,0.455), vec3(0.420,0.425,0.545), n1 * 0.55 + n2 * 0.45);
          vec3 wayS = mix(vec3(0.440,0.420,0.610), vec3(0.560,0.530,0.730), n1 * 0.55 + n2 * 0.45);
          vec3 wayC = p.x > 0.0 ? mix(vec3(0.62,0.15,0.22), vec3(0.78,0.23,0.30), n1) : mix(vec3(0.30,0.18,0.42), vec3(0.42,0.26,0.56), n1);
          vec3 way = mix(mix(wayS, wayC, cut1), wayM, main1) * (1.0 - ruts * 0.13) * (1.0 + dRoad.w * 0.42) * hRoad;
          col = mix(col, way, road);
        }
        diffuseColor.rgb = pow(max(col, 0.0), vec3(2.0));
        // Dew lies on the tar in patches, and the bulbs show in it.
        float dew = road * smoothstep(0.47, 0.66, fb(p * 0.11 + 4.0, stepFlat() * 0.11) * 0.75 + n1 * 0.25);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.36, dew * 0.8);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec2 tilt = mix(dGrass.yz * 0.8, dRoad.yz * 0.45, max(road, path)) * (1.0 - dew * 0.6);
        normal = normalize(normal + (viewMatrix * vec4(vec3(tilt.x, 0.0, tilt.y) * close, 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += (diffuseColor.rgb * 1.9 + 0.035) * vLamp.rgb * (1.0 + dew * 0.5);');
    wetness(s, 'dew * 0.4');
    shadeWith(s);
  };
  return { mat, name: 'aKind', size: 4, data: lamplight(track, pools), masks: edges(track) };
}

/** What is painted on a road. The shader draws each of them. */
const PAINT = { dash: 0, ramp: 1, start: 2, dodgem: 3, rails: 4, bite: 5, fly: 6 } as const;

/** Everything that is painted on the roads. These are strips of their own, because the corners of the ground are too far apart for a sharp line. */
export function carnivalPaint(track: Track): THREE.Mesh {
  const { lay, mesh } = roadPaint(track);
  const { net, map: { fair } } = track;
  track.routes.forEach((r, n) => {
    const way = net!.ways[n];
    const long = (r.samples.length - 1) * r.step;
    if (isMain(r)) {
      // Neither the coaster nor ramps, nor the floor that turns, nor what lies under popcorn, has a line in its middle.
      const near = (d: number): boolean => {
        const p = placeOn(r, d);
        return (way.kickers ?? []).some((k) => d > k.d - 14 && d < k.d + 2) || (!!fair && (Math.hypot(p.x - fair.floor.x, p.z - fair.floor.z) < fair.floor.r + 1 || fair.corn.some(([a, b]) => p.s > a - 3 && p.s < b + 3)));
      };
      for (let d = 2; d < long - 4; d += 11) if (!near(d) && !near(d + 4) && !placeOn(r, d - 2).deck && !placeOn(r, d + 6).deck) lay(r, d, d + 4, 0.17, PAINT.dash);
    }
    for (const k of way.kickers ?? []) lay(r, k.d - 11, k.d, placeOn(r, k.d).half, PAINT.ramp);
    if (way.gap && !way.deck) lay(r, way.gap.d - 10, way.gap.d - 0.3, way.half - 0.3, PAINT.fly);
  });
  for (const road of track.starts) {
    const { d, half } = track.sampleAt(road, track.startS);
    lay(road, d - 2, d + 2, half, PAINT.start);
  }
  const spin = routeOf(track, 'main 5');
  lay(spin, BUMPERS[0][0] - PLACES.wheel - 12, BUMPERS[BUMPERS.length - 1][0] - PLACES.wheel + 12, 8.6, PAINT.dodgem);
  const ghost = routeOf(track, 'ghost train');
  for (const lane of [-1.35, 1.35]) lay(ghost, 18, (ghost.samples.length - 1) * ghost.step - 18, 0.13, PAINT.rails, lane);
  if (fair) {
    const mouth = routeOf(track, 'mouth');
    const at = mouth.samples.reduce((best, p) => (Math.hypot(p.x - fair.mouth.x, p.z - fair.mouth.z) < Math.hypot(best.x - fair.mouth.x, best.z - fair.mouth.z) ? p : best));
    lay(mouth, at.d - 4, at.d + 4, 4.8, PAINT.bite);
  }
  const mat = paintMaterial('carnivalpaint', /* glsl */ `
        // vP: how far to the right, how far along, what it is, and how long it is.
        int kind = int(vP.z + 0.5); float u = vP.x, v = vP.y, pu = fwidth(u) + 1e-3, pv = fwidth(v) + 1e-3, a = 1.0, glow = 0.10;
        float worn = 0.82 + 0.18 * smoothstep(0.34, 0.52, texture2D(uTile, vW.xz * 0.055).r);
        const vec3 RED = vec3(0.93,0.13,0.17), CREAM = vec3(1.0,0.95,0.83);
        vec3 c = CREAM;
        if (kind == 0) a = 0.85 * (1.0 - smoothstep(150.0, 230.0, length(vViewPosition)));
        else if (kind == 1) {
          float s = abs(fract(u / 3.0) - 0.5) * 2.0;
          c = mix(CREAM, RED, smoothstep(0.5 - pu * 0.7, 0.5 + pu * 0.7, s));
          // The lip itself is bright, so that nobody misses where the ramp ends.
          c = mix(c, vec3(1.0,0.86,0.25), smoothstep(vP.w - 0.8 - pv, vP.w - 0.8, v)); glow = 0.34 + 0.5 * smoothstep(vP.w - 0.8 - pv, vP.w - 0.8, v);
        } else if (kind == 2) c = mix(vec3(0.07,0.07,0.12), CREAM, step(0.5, fract((floor(u / 1.0) + floor(v / 1.0)) * 0.5) * 1.0 + 0.0));
        else if (kind == 3) {
          float odd = step(0.25, abs(fract((floor(u / 2.86) + floor(v / 2.86)) * 0.5)));
          c = mix(vec3(0.86,0.24,0.55), vec3(0.17,0.55,0.75), odd); a = 0.62 * smoothstep(0.0, 6.0, min(v, vP.w - v)); glow = 0.22;
        } else if (kind == 4) { c = vec3(0.74,0.70,0.86); a = 0.9; }
        else if (kind == 5) {
          // Teeth from both sides, as the lips of the clown would have them.
          float t = abs(fract(u / 1.92) - 0.5) * 2.0, far = abs(v - vP.w * 0.5) / (vP.w * 0.5);
          float tooth = smoothstep(0.0, pv * 0.5 + 0.02, far - (0.35 + 0.42 * t));
          c = mix(vec3(0.42,0.03,0.09), CREAM, tooth); a = 0.95; glow = 0.25 + 0.2 * tooth;
        } else {
          float w = fract((v - abs(u) * 0.55) / 3.2);
          c = mix(RED, CREAM, smoothstep(0.55 - pv * 0.3, 0.55, w) * (1.0 - smoothstep(0.92, 0.92 + pv * 0.3, w))); glow = 0.45;
        }
        diffuseColor = vec4(pow(c, vec3(2.0)), a * (kind == 0 ? worn : mix(worn, 1.0, 0.5)));`);
  return mesh(mat);
}

const { abs } = Math;
/** The lift hill, where a chain runs between the rails, in metres of the lap. */
const CHAIN = [300, 392];
/** What `vDeck.z` is there. It is more than any way to a leap. */
const PULLED = 4000;
/** The high roads: the red roller coaster with its golden rails, the blue ramps that lead down from it and up again, and the striped roofs of the stalls. They have arrows before the leaps. */
export function carnivalPiste(track: Track): THREE.Group {
  const mat = deckMaterial('carnivaldeck', /* glsl */ `
        float glow = 0.30, metal = 0.0;
        if (vDeck.y > 0.5) {
          // vDeck: how far to the right, where the edge is, how far it still is to the leap, and how far along. The coaster counts from -2000, and the ramps from -6000.
          bool ride = vDeck.w < 0.0, ramp = vDeck.w < -3000.0; float v = ramp ? vDeck.w + 6000.0 : ride ? vDeck.w + 2000.0 : vDeck.w, u = vDeck.x, inside = vDeck.y - abs(u), pu = fwidth(u) + 1e-3, pv = fwidth(v) + 1e-3;
          vec3 c;
          if (ride) {
            float f = fract(v / 1.3), gap = smoothstep(0.76 - pv * 0.4, 0.80, f) * (1.0 - smoothstep(0.96, 1.0 + pv * 0.2, f)) * (1.0 - smoothstep(0.7, 1.6, pv));
            float odd = step(0.5, fract(floor(v / 1.3) * 0.5));
            c = (ramp ? mix(vec3(0.13,0.36,0.80), vec3(0.17,0.45,0.90), odd) : mix(vec3(0.86,0.20,0.15), vec3(0.95,0.29,0.18), odd)) * (1.0 - 0.5 * gap);
            // Two golden rails with a dark edge.
            float rail = abs(abs(u) - 2.1);
            c = mix(c, vec3(0.30,0.05,0.10), smoothstep(0.48 + pu, 0.48, rail));
            metal = smoothstep(0.30 + pu, 0.30, rail);
            c = mix(c, vec3(1.0,0.80,0.30), metal);
            glow = 0.20 + metal * 0.35;
            // The chain of the lift hill runs up in a dark slot.
            if (vDeck.z > 2500.0) {
              float slot = smoothstep(0.62 + pu, 0.62, abs(u)), far = smoothstep(0.5, 1.4, pv);
              float link = abs(fract((v - uRace * 5.0) / 1.5) - 0.5) * 2.0;
              float steel = smoothstep(0.42 + pu, 0.42, abs(u)) * mix(smoothstep(0.30 - pv, 0.30 + pv, link) * (1.0 - 0.55 * smoothstep(0.20 + pu, 0.16, abs(u)) * step(0.55, link)), 0.6, far);
              c = mix(c, vec3(0.10,0.05,0.12), slot);
              c = mix(c, vec3(0.86,0.88,0.98), steel);
              metal = max(metal, steel); glow = mix(glow, 0.30, slot);
            }
          } else {
            float w = abs(fract(v / 10.0) - 0.5) * 2.0;
            c = mix(vec3(0.99,0.94,0.84), vec3(0.10,0.66,0.76), smoothstep(0.5 - pv * 0.2, 0.5 + pv * 0.2, w));
            // The cloth sags a little between its poles, and a seam runs down the middle.
            c *= 0.90 + 0.10 * cos(u * 1.2) - 0.10 * smoothstep(0.07 + pu, 0.07, abs(u));
            glow = 0.16;
          }
          c = mix(c, vec3(1.0,0.82,0.24), smoothstep(0.42 + pu, 0.42, inside) * 0.9);
          float w = fract((vDeck.z + abs(u) * 0.55) / 4.0), arrow = step(1.0, vDeck.z) * step(vDeck.z, 17.0) * step(0.6, inside);
          c = mix(c, mix(vec3(0.93,0.12,0.16), vec3(1.0,0.95,0.83), step(0.5, w)), arrow); glow = mix(glow, 0.40, arrow);
          diffuseColor.rgb = pow(c, vec3(2.0));
        }`, { uRace: raceTime });
  const lip = lipOf(track);
  const ride = track.routes.filter(isMain).flatMap((r) => r.samples);
  const [main, cloth] = [new Set(ride), new Set(routeOf(track, BOOTHS.road).samples)];
  const high = ride.filter((p) => p.deck);
  // The first metres rest on the ground, and lie a little above it so that no grass shows through.
  const ends = new Set(track.decks.flatMap(({ samples }) => [...samples.slice(0, 5), ...samples.slice(-5)]).filter((p) => track.heightAt(p.x, p.z) > p.y - 0.8));
  // Where a ramp still lies in the coaster, only the coaster is seen.
  const near = new Map<Sample, Sample[]>();
  const sink = (p: Sample, x: number, z: number): number => {
    if (ends.has(p)) return -0.07;
    if (main.has(p)) return 0;
    if (!near.has(p)) near.set(p, high.filter((q) => abs(q.x - p.x) < 16 && abs(q.z - p.z) < 16 && abs(q.y - p.y) < 1.2));
    return near.get(p)!.some((q) => abs((x - q.x) * q.tx + (z - q.z) * q.tz) < 1.2 && abs((z - q.z) * q.tx - (x - q.x) * q.tz) < q.half + 0.65) ? 0.16 : 0;
  };
  return buildPiste(track, { side: '#fff1d2', cap: '#ffcf3a', rail: '#c8202c', road: '#d23c1e', under: '#5a3a63', post: '#7a3bd0' }, undefined, { mat, sink, kinds: (p) => [main.has(p) && p.s > CHAIN[0] && p.s < CHAIN[1] ? PULLED : lip(p), main.has(p) ? p.d - 2000 : cloth.has(p) ? p.d : p.d - 6000] });
}

/** A place beside the lap, on the ground. */
export const spotAt = (track: Track, d: number, off: number): { x: number; y: number; z: number; tx: number; tz: number } => {
  const [x, z] = beside(d, off);
  const { tx, tz } = onLap(d);
  return { x, y: track.heightAt(x, z), z, tx, tz };
};
