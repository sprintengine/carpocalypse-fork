import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Arena, Block } from '../sim/arena';
import { aboard, COLOSSUS, dunesAt, NEEDLES, PILLARS, rib, SHIP, spine, TEMPLE, TITAN } from '../sim/maps/dunes';
import { clamp, lerp, noise, rng, smoothstep } from '../sim/noise';
import type { Track } from '../sim/track';
import { dome } from './dome';
import { clock } from './hell';
import { lit, skin, solid, stem } from './jungle';
import { cliffGeometry, DUNES_GLSL, noiseTile, rockGlsl, rockMaterial, type Shade, shadeWith, SUN_DIR, withLight } from './rock';
import type { TileLook } from './snow';
import { LAYER } from './surface';

/** A vast desert late in the afternoon: a golden sun, a hazy horizon, and shade that is blue and violet. */
export const SAND = {
  haze: '#e6cbb4', fog: [110, 1000] as [number, number], sun: ['#ffc684', 4.9] as [string, number],
  above: '#a3b2f2', below: '#d99a68', ambient: 1.25, shine: 0.5, bloom: 0.2, garage: 1.15, shafts: 0.45, heat: 0.4,
};

const { PI, cos, sin, abs, sign, min, max, hypot, atan2, floor } = Math;
type Pt = [number, number, number];
/** How high the flat ground lies on which all landmarks stand. The bones say it, because their feet are two metres below it. */
const GROUND = rib(0, 1)[0][0][1] + 2;
/** The way that the wind blows, along X and Z. */
const WIND = [0.86, -0.51] as const;

/** What the route of a stage is made of besides packed sand: a plain of dark stones, slabs of bare rock, and pale soft sand in which the tyres sink. */
const STAGE = /* glsl */ `
        float stony = smoothstep(0.30, 0.65, vKind.x + (n1 - 0.5) * 0.6), slabs = smoothstep(0.35, 0.60, vKind.y + (n1 - 0.5) * 0.5), soft = smoothstep(0.35, 0.65, vKind.z + (n1 - 0.5) * 0.3);
        if (stony + fwidth(stony) > 0.0) {
          vec2 s1 = stones(p * 3.7, stepFlat() * 3.7), s2 = stones(p * 8.3 + 7.0, stepFlat() * 8.3);
          vec3 grit1 = mix(vec3(0.34,0.24,0.19), vec3(0.60,0.45,0.34), s1.y * 0.5 + s2.y * 0.2 + n2 * 0.3) * mix(0.80, 1.08, smoothstep(0.02, 0.20, s1.x)) * (0.80 + s2.y * 0.40);
          col = mix(col, mix(grit1, vec3(0.70,0.53,0.38), ruts * 0.6), stony * 0.92);
        }
        if (slabs + fwidth(slabs) > 0.0) {
          vec2 s3 = stones(p * 0.30 + (n1 - 0.5) * 0.5, stepFlat() * 0.30);
          vec3 bare1 = mix(vec3(0.50,0.36,0.30), vec3(0.72,0.56,0.46), s3.y * 0.6 + n2 * 0.4);
          bare1 = mix(bare1, vec3(0.24,0.16,0.13), (1.0 - smoothstep(0.01, 0.06, s3.x)) * 0.8) * (1.0 - ruts * 0.16);
          col = mix(col, bare1, slabs);
        }
        vec3 pale = mix(vec3(0.95,0.78,0.52), vec3(1.0,0.88,0.66), n1 * 0.5 + n2 * 0.5) * (1.0 - (1.0 - smoothstep(0.25, 0.9, abs(abs(vA + wob) - 0.95))) * 0.30) * (1.0 + small1 * 0.12);
        col = mix(col, pale, soft * 0.9);`;

/** Sand with ripples, worn tracks, the cracked clay of the dry river, the paving of the temple, and cliffs in layers. */
export function dunesGround(track: Track, kinds: (x: number, z: number) => [bed: number, stone: number, bones: number, none: number] = dunesAt, /** The heights between which the sand gets lighter. */ [low, high] = [13, 33], /** For a rally stage: how much stony ground, bare rock and soft sand there is on the road at every corner. */ stage: Float32Array | null = null): TileLook {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const { heights } = track;
  const row = nz + 1;
  const data = new Float32Array(heights.length * 4);
  const at = (ix: number, iz: number): number => heights[clamp(ix, 0, nx) * row + clamp(iz, 0, nz)];
  for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) {
    // Where the land is higher than what lies around it, there is a crest.
    let round = 0;
    for (const [a, b] of [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]]) round += at(ix + a, iz + b) / 8;
    const k = ix * row + iz;
    data.set(stage ? stage.subarray(k * 4, k * 4 + 4) : kinds(ix * cell - halfX, iz * cell - halfZ), k * 4);
    data[k * 4 + 3] = heights[k] - round;
  }
  const n = (v: number): string => v.toFixed(3);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  mat.customProgramCacheKey = () => `dunes${low} ${high} ${!!stage}`;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uT = clock;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask, aKind; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying float vA; varying vec4 vMask, vKind; varying vec3 vW, vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aMask; vKind = aKind; vL = aLight; vA = aAcross; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vA; varying vec2 vL; varying vec4 vMask, vKind; varying vec3 vW, vN; uniform float uT;\n${rockGlsl(true)}${DUNES_GLSL}
        const vec2 WIND = vec2(${n(WIND[0])}, ${n(WIND[1])});
        // How a row of ripples slopes along the wind. They are steeper on one side, and fade out where they get smaller than a pixel.
        float ripple(float at){ float a = at * 6.2831853; return cos(a + 0.55 * sin(a)) * (1.0 - smoothstep(0.22, 0.55, fwidth(at))); }`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz; vec3 up = normalize(vN);
        measure(vW, up);
        float far = length(vViewPosition);
        float n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.045), steep = 1.0 - up.y;
        vec3 hSand;
        vec4 dSand = surface(${LAYER.sand}.0, p * 0.21, true, hSand);
        // Small ripples and wide ones, which bend a little and are missing here and there.
        float bent = (fb(p * 0.16) - 0.5) * 7.0 + (n1 - 0.5) * 1.6;
        float small1 = ripple(dot(p, WIND) * 1.25 + bent) * smoothstep(0.34, 0.56, fb(p * 0.11 + 3.0)), wide = ripple(dot(p, WIND + vec2(0.12, 0.2)) * 0.22 + bent * 0.35);
        vec3 col = mix(vec3(0.83,0.60,0.36), vec3(0.95,0.74,0.47), clamp(n1 * 0.35 + big * 0.65 + (vW.y - ${low.toFixed(1)}) * ${n(1 / (high - low))}, 0.0, 1.0)) * (1.0 + dSand.w * 0.22) * hSand;
        // The sides that look away from the sun are blue and violet, and the crests are bright, so that dunes can be read from far away.
        float sun = dot(normalize(up * vec3(1.7, 1.0, 1.7)), vec3(${SUN_DIR.toArray().map(n).join()}));
        float lee = smoothstep(0.50, 0.12, sun), crest = smoothstep(0.22, 0.75, vKind.w);
        col *= mix(vec3(1.0), vec3(0.66,0.62,0.88), lee * 0.85) * mix(1.0, 1.13, smoothstep(0.60, 0.80, sun));
        col = mix(col, vec3(1.0,0.86,0.62), crest * (1.0 - lee) * 0.55);
        col *= 1.0 + small1 * 0.085 + wide * 0.045;

        // Many tyres have packed the sand on the ways, and pressed darker lines into it.
        float worn = smoothstep(0.35, 0.75, vMask.x + (big - 0.5) * 0.5) * 0.85, wob = (fb(p * 0.07) - 0.5) * 2.6, ruts = 0.0;
        for (int i = 0; i < 3; i++) { float c = 0.9 + float(i) * 2.2; ruts = max(ruts, 1.0 - smoothstep(0.22, 0.62, abs(abs(vA + wob) - c))); }
        vec3 packed1 = mix(vec3(0.66,0.45,0.27), vec3(0.78,0.57,0.36), n1 * 0.6 + n2 * 0.4) * (1.0 - ruts * (0.17 + 0.09 * step(0.5, fract(vA * 2.0 + dot(p, vec2(1.7, 1.3)))) * (1.0 - smoothstep(20.0, 60.0, far))));
        col = mix(col, packed1 * mix(vec3(1.0), vec3(0.74,0.70,0.90), lee * 0.7), worn);

        // The bed of the river is clay that has dried into plates, with sand in some of the cracks.
        float bed = ${stage ? '0.0 * ' : ''}smoothstep(0.30, 0.62, vKind.x + (n1 - 0.5) * 0.35) * smoothstep(0.30, 0.18, steep);
        vec2 plates = vec2(0.0), bits = vec2(0.0);
        if (bed + fwidth(bed) > 0.0) {
          plates = stones(p * 0.36 + (n1 - 0.5) * 0.7, stepFlat() * 0.36); bits = stones(p * 0.95 + 5.0, stepFlat() * 0.95);
          float gap = 1.0 - smoothstep(0.015, 0.085, plates.x), hair = (1.0 - smoothstep(0.0, 0.07, bits.x)) * (1.0 - smoothstep(30.0, 80.0, far));
          vec3 clay = mix(vec3(0.60,0.43,0.33), vec3(0.80,0.64,0.51), plates.y * 0.55 + n1 * 0.45) * (1.0 + smoothstep(0.22, 0.08, plates.x) * 0.16);
          clay = mix(clay, vec3(0.29,0.17,0.13), max(gap, hair * 0.45) * smoothstep(0.62, 0.45, fb(p * 0.10 + 8.0, stepFlat() * 0.10)));
          clay *= 1.0 - ruts * worn * 0.10;
          col = mix(col, clay, bed);
        }

        // The temple has a floor of worn slabs, with rings around its middle. The wind has covered some of it.
        vec2 t = mat2(${n(cos(TEMPLE.way))}, ${n(sin(TEMPLE.way))}, ${n(-sin(TEMPLE.way))}, ${n(cos(TEMPLE.way))}) * (p - vec2(${n(TEMPLE.x)}, ${n(TEMPLE.z)}));
        float mid = length(t), ringed = 1.0 - step(9.0, mid), line1 = floor(t.y / 1.7);
        vec2 slab = mix(vec2(t.x / 2.4 + fract(line1 * 0.41), t.y / 1.7), vec2((atan(t.y, t.x) / 6.2831853 + 0.5) * max(4.0, floor(mid / 1.8) * 8.0), mid / 1.8), ringed), sq = fract(slab), si = floor(slab);
        vec2 span = mix(vec2(2.4, 1.7), vec2(6.2831853 * mid / max(4.0, floor(mid / 1.8) * 8.0), 1.8), ringed), rim = min(sq, 1.0 - sq) * span;
        float edge = min(rim.x, rim.y), seam = 1.0 - smoothstep(0.03, 0.12, edge + (n2 - 0.5) * 0.10), tone = texture2D(uTile, si * 0.137 + 0.05).b;
        float paved = ${stage ? '0.0 * ' : ''}smoothstep(0.35, 0.55, vKind.y + (n1 - 0.5) * 0.4) * smoothstep(0.60, 0.50, fb(p * 0.10 + 2.0) * 0.75 + n1 * 0.25 + tone * 0.06) * (1.0 - step(0.26, steep));
        vec3 floor1 = mix(vec3(0.66,0.49,0.35), vec3(0.93,0.77,0.56), tone * 0.55 + n2 * 0.45);
        floor1 = mix(floor1, vec3(0.62,0.30,0.20), ringed * step(0.5, fract(si.y * 0.5)) * 0.45);
        floor1 = mix(floor1, vec3(0.52,0.36,0.26), seam * 0.85);
        col = mix(col, floor1 * (1.0 - ruts * worn * 0.12), paved);

${stage ? STAGE : ''}
        // Sandstone in layers wherever it is steep.
        float hgt = 0.0; vec3 bend = vec3(0.0), wall1 = vec3(0.0);
        float r = smoothstep(0.26, 0.40, steep + (n2 - 0.5) * 0.12);
        if (r + fwidth(r) > 0.0) wall1 = strata(vW, up, far, hgt, bend);
        col = mix(col, wall1 * mix(vec3(1.0), vec3(0.80,0.76,0.92), lee * 0.6), r);

        // The wind drives thin sheets of sand along the ground.
        vec2 g = vec2(dot(p, WIND), dot(p, vec2(-WIND.y, WIND.x)));
        float gust = texture2D(uTile, vec2(g.x * 0.010 - uT * 0.085, g.y * 0.085)).r * 0.6 + texture2D(uTile, vec2(g.x * 0.021 - uT * 0.13, g.y * 0.19 + 0.4)).r * 0.4;
        gust = smoothstep(0.55, 0.72, gust) * smoothstep(0.40, 0.62, texture2D(uTile, p * 0.004 - uT * 0.004).r) * (1.0 - smoothstep(120.0, 240.0, far));
        col = mix(col, vec3(1.0,0.84,0.60), gust * 0.42 * (1.0 - r));
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.45));
        float loose = (1.0 - worn * 0.8) * (1.0 - bed) * (1.0 - paved) * (1.0 - r)${stage ? ' * (1.0 - stony) * (1.0 - slabs)' : ''};
        // Now and then a grain of quartz catches the sun.
        vec2 grain1 = floor(p * 26.0);
        float glint = fract(sin(dot(grain1, vec2(12.9898, 78.233))) * 43758.5453);
        glint = step(0.9965, glint) * step(0.72, fract(glint * 977.0 + dot(normalize(vViewPosition), vec3(3.1, 5.3, 2.7)) * 1.6)) * (1.0 - smoothstep(9.0, 24.0, far)) * loose * vL.x;`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        float close = 1.0 - smoothstep(60.0, 190.0, far);
        // The land counts as a little steeper than it is, which brings out the shape of the dunes.
        vec3 wn = vec3(up.x, 0.0, up.z) * 0.5 * (1.0 - r);
        wn.xz += dSand.yz * 0.55 * close * (1.0 - paved * 0.7) - WIND * (small1 * 0.34 + wide * 0.10) * loose;
        wn += bend * 0.9 * r * close;
        normal = normalize(normal + (viewMatrix * vec4(wn, 0.0)).xyz);
        hgt = mix(mix(0.0, (smoothstep(0.0, 0.16, plates.x) * 0.22 + smoothstep(0.0, 0.1, bits.x) * 0.05) * bed + smoothstep(0.0, 0.14, edge) * 0.16 * paved, 1.0 - r), hgt, r);
        normal = dent(-vViewPosition, normal, hgt, mix(0.8, 0.45, r));`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3(1.0, 0.82, 0.55) * glint * 1.6;');
    shadeWith(s);
  };
  return { mat, name: 'aKind', size: 4, data };
}

/** A golden sky with a big sun in the haze, thin clouds, and three rows of far-off table mountains. */
export function dunesSky(): THREE.Group {
  const g = new THREE.Group();
  g.add(dome(/* glsl */ `varying vec3 vD; uniform vec3 uSun; uniform sampler2D uTile;
    // How high the mountains of one row reach. Each has a flat top, a step on the way up, and a long slope of rubble at its foot.
    float table(float a, float seed, float high){
      float b = textureLod(uTile, vec2(a, seed), 3.0).r, rough = textureLod(uTile, vec2(a * 7.0, seed + 0.3), 1.0).r - 0.5;
      b += rough * 0.03;
      return high * (0.14 + smoothstep(0.34, 0.53, b) * 0.30 + smoothstep(0.522, 0.536, b) * 0.36 + smoothstep(0.580, 0.592, b) * 0.20 + rough * 0.06);
    }
    void main(){
      vec3 d = normalize(vD); float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
      float a = atan(d.z, d.x) / 6.2831853, tall = d.y / max(length(d.xz), 0.001);
      float low = pow(max(dot(normalize(d.xz + 1e-5), normalize(uSun.xz)), 0.0), 2.0);
      vec3 haze = mix(vec3(0.90,0.76,0.72), vec3(1.0,0.86,0.62), low);
      vec3 c = mix(haze, vec3(0.62,0.70,0.84), smoothstep(0.02, 0.34, h));
      c = mix(c, vec3(0.27,0.46,0.78), smoothstep(0.22, 0.85, h));
      // Long thin clouds that the wind has pulled apart.
      vec2 q = d.xz / (h + 0.16) * 0.10; q = vec2(dot(q, vec2(0.86, -0.51)) * 0.35, dot(q, vec2(0.51, 0.86)));
      float veil = texture2D(uTile, q + (texture2D(uTile, q * 0.7).r - 0.5) * 0.10).r * 0.6 + texture2D(uTile, q * vec2(2.3, 3.7) + 0.4).r * 0.4;
      c = mix(c, mix(vec3(1.0,0.90,0.82), vec3(1.0,0.92,0.72), low), smoothstep(0.46, 0.74, veil) * 0.62 * smoothstep(0.03, 0.22, h));
      c += vec3(1.0,0.74,0.38) * (pow(s, 6.0) * 0.26 + pow(s, 48.0) * 0.45) + vec3(1.0,0.93,0.74) * smoothstep(0.9968, 0.9980, s) * 2.2;
      for (int i = 0; i < 3; i++) {
        float k = float(i), top = table(a, 0.17 + k * 0.29, 0.31 - k * 0.055);
        float on = 1.0 - smoothstep(top - 0.0015, top + 0.0015, tall);
        float layer = texture2D(uTile, vec2(a * 3.0, (tall - top * 0.25) * 1.7 + k * 0.3)).b, fold = texture2D(uTile, vec2(a * 17.0 + tall * 0.2, tall * 0.35 + k * 0.4)).r;
        vec3 rock = mix(vec3(0.54,0.38,0.42), vec3(0.82,0.58,0.46), smoothstep(0.25, 0.75, layer * 0.35 + fold * 0.65));
        // Dust lies between the rows, and is thickest at their feet.
        rock = mix(rock, haze, min(1.0, 0.68 - k * 0.14 + 0.30 * smoothstep(0.17, 0.0, tall)));
        c = mix(c, rock, on);
      }
      c = mix(c, vec3(0.86,0.68,0.50), smoothstep(0.0, -0.05, d.y));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`, { uSun: { value: SUN_DIR }, uTile: { value: noiseTile() } }));
  return g;
}

/** Gives a shape what all things on this map have: a colour, and how much of the sun and of the sky reaches it. */
function part(geo: THREE.BufferGeometry, colour = '#ffffff', inside?: [number, number]): THREE.BufferGeometry {
  const [p, c] = [geo.attributes.position, new THREE.Color(colour)];
  const own = geo.attributes.color as THREE.BufferAttribute | undefined;
  const [col, light] = [new Float32Array(p.count * 3), new Float32Array(p.count * 2)];
  for (let i = 0; i < p.count; i++) {
    const tone = own ? own.getX(i) : 1;
    col.set([c.r * tone, c.g * tone, c.b * tone], i * 3);
    light.set(inside ?? [1, lerp(0.7, 1, clamp((p.getY(i) - GROUND) / 5, 0, 1))], i * 2);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!geo.attributes.aLight) geo.setAttribute('aLight', new THREE.BufferAttribute(light, 2));
  geo.deleteAttribute('uv');
  return geo;
}
const placed = (x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0): THREE.Matrix4 => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')).setPosition(x, y, z);
/** A block, which may be narrower at the top. */
function block(size: Pt, at: THREE.Matrix4, colour?: string, top = 1): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(...size);
  if (top !== 1) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * top, p.getY(i), p.getZ(i) * top);
    g.computeVertexNormals();
  }
  return part(g.applyMatrix4(at), colour);
}
/** A smooth stem through a few places, each with a thickness. */
function limb(points: [x: number, y: number, z: number, r: number][], steps: number, sides: number, colour?: string, inside?: [number, number]): THREE.BufferGeometry {
  const line = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return part(stem(Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const [f, v] = [min(points.length - 1.0001, t * (points.length - 1)), line.getPoint(t)];
    return { x: v.x, y: v.y, z: v.z, r: lerp(points[floor(f)][3], points[floor(f) + 1][3], f % 1) };
  }), sides), colour, inside);
}

/** The head of the titan. Its cheeks stand where the solid ones do, and the way between them is open. */
function skull(phone: boolean): THREE.BufferGeometry[] {
  const { from, to, cheek, thick, roof } = TITAN.skull;
  const out: THREE.BufferGeometry[] = [];
  const [along, round] = phone ? [22, 30] : [44, 60];
  const wide = cheek + thick + 0.2;
  const eye = { t: 0.44, up: 14.2, side: 4.7 };
  const top = (t: number): number => lerp(roof + 3.4, roof + 11.6, smoothstep(0.30, 0.58, t)) - 3 * smoothstep(0.75, 1, t) + 0.7 * smoothstep(0.12, 0, t);
  const shade: number[][] = [];
  const outer = Array.from({ length: along + 1 }, (_, i): Pt[] => {
    const t = i / along;
    const tones: number[] = [];
    const row = Array.from({ length: round + 1 }, (_, k): Pt => {
      const a = (k / round) * PI;
      const [c, s] = [cos(a), sin(a)];
      let y = top(t) * s ** 0.62;
      let z = (wide - 0.09 * min(y, 10)) * sign(c) * abs(c) ** 0.42;
      // The snout gets narrower towards its top, and the cheekbones stand out behind it, well above everybody who drives past.
      z *= 1 - 0.36 * smoothstep(5, 11, y) * smoothstep(0.55, 0.25, t) + 0.15 * smoothstep(3.6, 6.5, y) * smoothstep(11, 8, y) * smoothstep(0.40, 0.52, t) * smoothstep(0.86, 0.62, t);
      let x = lerp(from - 0.1, to + 0.1, t) + 1.6 * smoothstep(3, 11, y) * smoothstep(0.3, 0, t) - 1.8 * smoothstep(4, 12, y) * smoothstep(0.8, 1, t);
      // A crest runs along its middle.
      y += 1.0 * smoothstep(0.5, 0.62, t) * max(0, 1 - abs(z) / 1.6) + 0.5 * max(0, 1 - abs(z) / 1.3) * smoothstep(0.4, 0.2, t);
      y += noise(x * 0.31, z * 0.31 + 5) * 0.3 * smoothstep(4, 8, y);
      const far = hypot((t - eye.t) * 24, (y - eye.up) * 1.1, (abs(z) - eye.side) * 1.0);
      const deep = smoothstep(2.9, 1.9, far);
      // The brow hangs over the eyes.
      const brow = smoothstep(2.2, 2.9, far) * smoothstep(4.4, 3.2, far) * smoothstep(eye.up - 1, eye.up + 1.5, y);
      x += deep * 2.6 - brow * 0.9;
      y += brow * 0.8 - deep * 0.6;
      z -= sign(c) * deep * 1.4;
      // The line between the jaws, as far back as the eyes.
      const jaw = smoothstep(0.55, 0.15, abs(y - 4.4)) * smoothstep(0.72, 0.6, t);
      tones.push((1 - deep * 0.95) * (1 - jaw * 0.78) * (1 + brow * 0.1));
      return [x, k % round ? GROUND + y : GROUND - 1.5, z - sign(c) * jaw * 0.35];
    });
    shade.push(tones);
    return row;
  });
  // Its inside follows the walls of the passage.
  const inner = Array.from({ length: along + 1 }, (_, i): Pt[] => {
    const t = 1 - i / along;
    // Low ridges run round it, as on the roof of a mouth. They only make the way wider.
    const ridge = 0.5 + 0.5 * sin(t * 62);
    shade.push(Array.from({ length: round + 1 }, (_, k) => 0.80 + 0.2 * ridge - (abs(k / round - 0.5) < 0.04 ? 0.12 : 0)));
    return Array.from({ length: round + 1 }, (_, k): Pt => {
      const a = (k / round) * PI;
      const [y, bend] = [sin(a) ** 0.45 * (roof + 0.05), 0.35 * (1 - ridge) * smoothstep(1.5, 6, sin(a) ** 0.45 * roof)];
      return [lerp(from, to, t), k % round ? GROUND + y + bend : GROUND - 1.5, sign(cos(a)) * abs(cos(a)) ** 0.5 * (cheek - 0.035 * y + bend)];
    });
  });
  const rows = [...outer, ...inner, outer[0].map((p): Pt => [...p])];
  shade.push(shade[0]);
  const last = along;
  // Some light falls in from both ends, and through the bone.
  out.push(part(skin(rows, false, (_, j, k) => shade[j][k], (_, j) => (j > last && j <= 2 * last + 1 ? [0.12, lerp(1, 0.92, clamp(min(j - last - 1, 2 * last + 1 - j) / (last * 0.35), 0, 1))] : [1, 1])), '#fff6e6'));
  const tooth = (x: number, y: number, z: number, r: number, long: number, lean = 0): void => {
    out.push(part(new THREE.ConeGeometry(r, long, phone ? 5 : 7).rotateX(long > 0 && y > GROUND + 3 ? PI : 0).applyMatrix4(placed(x, y, z, 0, 0, lean)), '#fffaf0'));
  };
  for (const side of [-1, 1]) {
    // The fangs hang in front of the cheeks, above every roof.
    out.push(limb([[from + 0.9, GROUND + roof + 1.2, side * 6.2, 1.35], [from - 0.5, GROUND + roof - 0.4, side * 6.6, 1.2], [from - 1.1, GROUND + 5.5, side * 6.6, 0.75], [from - 0.8, GROUND + 3.6, side * 6.3, 0.06]], phone ? 6 : 10, phone ? 6 : 9, '#fffaf0'));
    for (let i = 0; i < 9; i++) tooth(from + 2.2 + i * 1.75, GROUND + 4.75 - (i % 2) * 0.12, side * (wide + 0.02), 0.52, 1.7);
    for (let i = 0; i < 12; i++) tooth(from + 1.5 + i * 1.7, GROUND + roof - 1.25, side * (cheek - 1.15), 0.46, 1.6);
    // Horns that bend out, up and forwards.
    const x = lerp(from, to, 0.76);
    const horn: [number, number, number, number][] = [[x, 13.6, 5, 2.6], [x + 1.5, 16, 11, 2.35], [x - 0.5, 19.6, 16.4, 2], [x - 6, 23.8, 19.6, 1.5], [x - 14, 26.4, 19.2, 0.95], [x - 21, 25.6, 16, 0.1]];
    const g = limb(horn.map(([a, b, c, r]) => [a, GROUND + b, side * c, r]), phone ? 18 : 40, phone ? 8 : 12, '#c9a988');
    const c = g.attributes.color as THREE.BufferAttribute;
    const n = phone ? 8 : 12;
    for (let i = 0; i < c.count; i++) {
      // Rings, and a dark tip.
      const [j, t] = [floor(i / n), i / c.count];
      const tone = (j % 2 ? 0.78 : 1) * lerp(1.05, 0.42, smoothstep(0.45, 1, t));
      c.setXYZ(i, c.getX(i) * tone, c.getY(i) * tone, c.getZ(i) * tone);
    }
    out.push(g);
    // The holes of its nose.
    out.push(part(new THREE.SphereGeometry(1, 10, 8).scale(0.4, 1.0, 0.42).applyMatrix4(placed(from + 0.72, GROUND + roof + 1.85, side * 0.72, 0, side * -0.42, -0.35)), '#2a1a14'));
  }
  for (let i = 0; i < 6; i++) tooth(from + 0.55, GROUND + roof - 0.7 + abs(i - 2.5) * 0.06, (i - 2.5) * 1.55, 0.6, 1.9 + (i === 1 || i === 4 ? 0.6 : 0));
  return out;
}

/** One piece of a spine, along X, with a blade on its back and two arms. */
function vertebra(size: number, phone: boolean): THREE.BufferGeometry[] {
  const n = phone ? 7 : 10;
  const body = new THREE.CylinderGeometry(size, size, size * 1.75, n, 4).rotateZ(PI / 2);
  const p = body.attributes.position;
  // It is thinner in its middle.
  for (let i = 0; i < p.count; i++) {
    const f = 0.8 + 0.28 * (p.getX(i) / (size * 0.875)) ** 2;
    p.setXYZ(i, p.getX(i), p.getY(i) * f, p.getZ(i) * f);
  }
  body.computeVertexNormals();
  const out = [body, new THREE.BoxGeometry(size * 0.9, size * 2.3, size * 0.42).applyMatrix4(placed(size * 0.35, size * 1.75, 0, 0, 0, -0.3))];
  for (const side of [-1, 1]) out.push(new THREE.BoxGeometry(size * 0.6, size * 0.42, size * 1.5).applyMatrix4(placed(0, size * 0.35, side * size * 1.35, 0, side * -0.3)));
  return out.map((g) => part(g));
}

/** The bones of the titan, from its horns to its tail. */
function titan(phone: boolean): THREE.BufferGeometry[] {
  const out = skull(phone);
  const { ribs, skull: head, tail } = TITAN;
  for (const x of ribs) for (const side of [-1, 1]) {
    const bones = rib(x, side);
    const pts = [bones[0][0], ...bones.map((b) => b[1])];
    out.push(limb(pts.map(([a, b, c], i): [number, number, number, number] => [a, b, c, (i ? bones[i - 1][3] : bones[0][2]) * (i === 0 ? 1.2 : 1.04)]), phone ? 12 : 24, phone ? 7 : 11));
  }
  // The spine leaves the skull at its back, runs over the ribs, and has broken off behind the last of them.
  const tops = ribs.map((x): Pt => rib(x, 1)[4][1]);
  const [first, end] = [tops[0], tops[tops.length - 1]];
  const line = new THREE.CatmullRomCurve3([[head.to - 1.5, GROUND + head.roof + 3.2, 0], [lerp(head.to, first[0], 0.45), GROUND + 13, first[2] * 0.4], ...tops.map(([x, y]): Pt => [x, y + 0.4, spine(x)]), [end[0] + 5, end[1] - 0.2, spine(end[0] + 5)], [end[0] + 9.5, end[1] - 2.2, spine(end[0] + 9.5)]].map((p) => new THREE.Vector3(...(p as Pt))));
  const count = Math.round(line.getLength() / 3.15);
  const [way, m] = [new THREE.Vector3(), new THREE.Matrix4()];
  for (let i = 0; i <= count; i++) {
    const at = line.getPointAt(i / count);
    line.getTangentAt(i / count, way);
    m.makeRotationFromEuler(new THREE.Euler(0, -atan2(way.z, way.x), Math.asin(way.y), 'YZX')).setPosition(at);
    const size = lerp(1.35, 1.75, sin((i / count) * PI));
    out.push(...vertebra(size, phone).map((g) => g.applyMatrix4(m)));
  }
  // The bones of the tail stand upright in the sand, each as thick as its solid one.
  for (const [x, z, r] of tail) {
    const high = r * 1.7;
    const profile = [[r * 1.06, -1.5], [r * 1.02, 0.1], [r * 0.80, high * 0.35], [r * 0.72, high * 0.6], [r * 0.80, high * 0.86], [r * 0.70, high], [0.01, high + 0.12]].map(([a, b]) => new THREE.Vector2(a, b));
    const turn = placed(x + 0.1, GROUND, z, z * 0.3);
    out.push(part(new THREE.LatheGeometry(profile, phone ? 9 : 16).applyMatrix4(turn)));
    out.push(block([r * 0.34, r * 1.5, r * 0.95], placed(x + 0.1, GROUND + high + r * 0.55, z, z * 0.3, 0.12, -0.2), undefined, 0.5));
    for (const side of [-1, 1]) out.push(block([r * 0.4, r * 0.42, r * 0.8], placed(x + 0.1, GROUND + high * 0.88, z, z * 0.3).multiply(placed(0, 0, side * r * 0.95, 0, side * -0.35))));
  }
  return out;
}

/** A turned shape from its foot to its top, as radius and height. */
const turned = (rows: [number, number][], sides: number): THREE.LatheGeometry => new THREE.LatheGeometry(rows.map(([r, y]) => new THREE.Vector2(r, y)), sides);

/** The head of a fallen king that looks up out of the sand, his open hand, and his crown. */
function colossus(phone: boolean): THREE.BufferGeometry[] {
  const [[hx, hz, hr], [px, pz, pr], [cx, cz, cr]] = COLOSSUS;
  const out: THREE.BufferGeometry[] = [];
  const [across, up] = phone ? [44, 44] : [80, 72];
  const bell = (v: number, w: number): number => Math.exp(-((v / w) ** 2));
  const k = hr / 7.2;
  // He looks past the river to where most people come from, with the low sun on one cheek.
  const at = placed(hx - 0.3, GROUND + 5.4 * k, hz, atan2(-0.5, -0.86)).multiply(placed(0, 0, 0, 0, -0.36, 0.13));
  /** A ball that has been pressed towards a box. `carve` changes how far out each place of it is, and says how light it is. */
  const ball = (a: number, b: number, c: number, carve: (x: number, y: number, front: number) => [out: number, tone: number]): THREE.BufferGeometry => {
    const tones: number[][] = [];
    const rows = Array.from({ length: up + 1 }, (_, j) => {
      const v = (j / up - 0.5) * PI;
      const line: number[] = [];
      const row = Array.from({ length: across }, (_, i): Pt => {
        // Most of the points lie in front, where the face is.
        const w = (i / across) * 2 * PI - PI;
        const u = 0.6 * sin(w) - w;
        const d = [cos(v) * sin(u), sin(v), cos(v) * cos(u)];
        const f = (abs(d[0]) ** 2.7 + abs(d[1]) ** 2.7 + abs(d[2]) ** 2.7) ** (-1 / 2.7);
        const [x, y, z] = d.map((q) => q * f);
        const [far, tone] = carve(x, y, z);
        line.push(tone);
        return [x * a, y * b, z * c + far];
      });
      tones.push(line);
      return row;
    });
    return skin(rows, true, (_, j, i) => tones[j][i]);
  };
  const face = ball(4.5 * k, 7.2 * k, 5.1 * k, (x, y, z) => {
    if (z < 0) return [0, 0.9];
    const s = abs(x);
    const socket = bell(s - 0.40, 0.23) * bell(y - 0.20, 0.115);
    const ball1 = bell(s - 0.40, 0.15) * bell(y - 0.19, 0.07);
    const lid = bell(s - 0.40, 0.21) * (bell(y - 0.265, 0.022) + bell(y - 0.115, 0.02) * 0.7);
    const brow = bell(s - 0.40, 0.30) * bell(y - 0.375, 0.05);
    const nose = bell(x, 0.095 + 0.09 * smoothstep(0.1, -0.12, y)) * smoothstep(0.42, 0.05, y) * smoothstep(-0.20, -0.13, y) * (0.55 + 0.75 * smoothstep(0.35, -0.1, y));
    const lips = bell(x, 0.30) * (bell(y + 0.335, 0.042) + bell(y + 0.44, 0.05) * 1.05);
    const slit = bell(x, 0.34) * bell(y + 0.387, 0.018);
    const chin = bell(x, 0.32) * bell(y + 0.72, 0.13);
    const cheek = bell(s - 0.56, 0.2) * bell(y + 0.07, 0.17);
    const far = -1.9 * socket + 1.15 * ball1 + 0.42 * lid + 0.85 * brow + 2.3 * nose + 0.95 * lips - 0.8 * slit + 0.8 * chin + 0.6 * cheek;
    return [far * k * smoothstep(0, 0.35, z), 1 - 0.55 * max(0, socket - ball1) - 0.6 * slit - 0.15 * lips + 0.1 * ball1 + 0.12 * nose - 0.55 * bell(s - 0.40, 0.055) * bell(y - 0.19, 0.05)];
  });
  out.push(part(face.applyMatrix4(at), '#f4d2a9'));
  // The cloth around his head hangs down on both sides and has stripes of blue and gold, which the sand has nearly rubbed off.
  const cloth = ball(5.7 * k, 7.7 * k, 4.5 * k, (x, y) => [-0.9 * k, (floor((y + abs(x) * 0.35) * 9) & 1) ? 0.62 : 1.05]);
  const p = cloth.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * lerp(1, 1.2, smoothstep(0.3, -0.5, p.getY(i) / (7.7 * k))));
  cloth.computeVertexNormals();
  out.push(part(cloth.applyMatrix4(at), '#d9a27a'));
  // A band above his brow, with a disc of the sun on it.
  const band = ball(4.62 * k, 0.6 * k, 5.15 * k, (_, y) => [0, abs(y) > 0.8 ? 0.7 : 1]);
  out.push(part(band.applyMatrix4(at.clone().multiply(placed(0, 3.75 * k, 0))), '#ffe0b4'));
  out.push(part(new THREE.SphereGeometry(1, phone ? 10 : 16, 8).scale(1.15 * k, 1.15 * k, 0.45 * k).applyMatrix4(at.clone().multiply(placed(0, 4.5 * k, 4.75 * k, 0, -0.25))), '#dba274'));

  // The hand is open, as if it still held something. Its fingers stand around the edge of the solid part.
  const hand = placed(px, GROUND, pz, 0.9);
  out.push(part(turned([[pr * 0.98, -1.5], [pr * 0.96, 0.6], [pr * 0.84, 1.9], [pr * 0.70, 2.6], [0.01, 2.3]], phone ? 10 : 18).applyMatrix4(hand), '#f0cfa6'));
  for (let i = 0; i < 5; i++) {
    const thumb = i === 4;
    const a = thumb ? 2.75 : -0.95 + i * 0.52;
    const tall = thumb ? 4.4 : [6.3, 7.4, 7.1, 5.9][i];
    const r = pr * (thumb ? 0.27 : 0.225);
    out.push(limb([[0.80, 0.5, 1.1], [0.84, 0.36 * tall, 1.05], [0.78, 0.66 * tall, 0.98], [0.50, 0.90 * tall, 0.86], [0.30, 0.98 * tall, 0.55], [0.24, tall, 0.05]].map(([f, y, w]): [number, number, number, number] => [cos(a) * pr * f, y, sin(a) * pr * f, r * w]), phone ? 9 : 16, phone ? 7 : 10, '#f0cfa6').applyMatrix4(hand));
  }
  // The crown fell off long before the rest.
  const crown = placed(cx, GROUND, cz, 0.6).multiply(placed(0, 0, 0, 0, 0.10, -0.09));
  const n = phone ? 12 : 24;
  const ring = (rows: [number, number][], colour: string): void => void out.push(part(turned(rows.map(([r, y]) => [r * cr, y]), n).applyMatrix4(crown), colour));
  ring([[0.99, -2], [1.0, 0.5], [0.97, 1.5]], '#e6bf98');
  ring([[1.03, 1.3], [1.04, 2.1], [0.98, 2.2]], '#f0cf9e');
  ring([[0.96, 2.1], [0.84, 4], [0.80, 5.6]], '#b86f4c');
  ring([[0.86, 5.4], [0.88, 6.1], [0.80, 6.2]], '#f0cf9e');
  ring([[0.70, 6.1], [0.76, 7.6], [0.66, 9.4], [0.38, 10.7], [0.01, 11.1]], '#fbdcb2');
  return out;
}

/** The pillars and the corners of the temple stand where their solid blocks do. What lies on top of them is out of reach. */
function temple(arena: Arena, phone: boolean): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const r = rng(41);
  const top = (b: Block): number => b.y + b.size[1];
  const [pillars, walls]: Block[][] = [[], []];
  for (const b of arena.blocks) if (b.look === 'stone') (PILLARS.some(([x, z]) => x === b.x && z === b.z) ? pillars : walls).push(b);
  const n = phone ? 8 : 16;
  for (const b of pillars) {
    const [w, high] = [b.size[0], top(b) - GROUND];
    const at = (y: number, turn = 0): THREE.Matrix4 => placed(b.x, GROUND + y, b.z, b.yaw + turn);
    const cap = high > 8;
    out.push(block([w * 2.3, 1.7, w * 2.3], at(0.15), '#f0dcc4'));
    // The shaft is round with grooves, and gets a little thinner on its way up. A broken one ends in a jagged edge.
    const rows = (phone ? [0, 0.1, 0.5, 0.9, 1] : [0, 0.06, 0.14, 0.3, 0.5, 0.7, 0.86, 0.94, 1]).map((t) => Array.from({ length: n * 2 }, (_, i): Pt => {
      const [a, f] = [(i / (n * 2)) * 2 * PI, w * 1.12 * (1 - t * 0.13) * (i % 2 ? 0.93 : 1)];
      return [b.x + cos(a) * f, GROUND + 0.9 + t * (high - 0.9) - (t === 1 && !cap ? 0.9 + 0.9 * sin(i * 0.9 + b.x) : 0), b.z + sin(a) * f];
    }));
    rows.push(rows[rows.length - 1].map(([, y]): Pt => [b.x, y - 0.3, b.z]));
    out.push(part(skin(rows, true, (_, j, i) => (i % 2 ? 0.8 : 1) * (j === rows.length - 1 ? 0.6 : 1))));
    // Painted bands, of which some red is left.
    for (const [y, tall, colour] of [[1.35, 0.4, '#b5583a'], [high * 0.62, 0.35, '#d9a06c'], [high * 0.62 + 0.55, 0.35, '#b5583a']] as const) out.push(part(new THREE.CylinderGeometry(w * 1.17, w * 1.19, tall, n).applyMatrix4(at(y)), colour));
    if (cap) {
      out.push(part(turned([[w * 0.98, 0], [w * 1.15, 0.5], [w * 1.7, 1.5], [w * 1.75, 1.8]], n).applyMatrix4(at(high - 1.7)), '#e2bd9a'));
      out.push(block([w * 3.1, 0.8, w * 3.1], at(high + 0.4), '#fff0da'));
    }
  }
  // Lintels lie across those that are still high enough. Where the next pillar is too low, only a broken piece is left.
  pillars.forEach((a, i) => pillars.forEach((b, j) => {
    const far = hypot(a.x - b.x, a.z - b.z);
    const [ta, tb] = [top(a), top(b)];
    if (i === j || far > 14 || ta < GROUND + 8 || (ta > tb && tb >= GROUND + 8) || (ta === tb && i > j)) return;
    const whole = tb >= ta - 0.1;
    const yaw = atan2(-(b.z - a.z), b.x - a.x);
    const long = whole ? far + 2.6 : 3.4 + r() * 2.6;
    const at = placed(a.x, ta + 1.7, a.z, yaw).multiply(placed(long / 2 - 1.3, 0, 0));
    out.push(block([long, 1.8, 2.3], at, '#fff0da'));
    if (whole) out.push(block([long * (0.45 + r() * 0.3), 0.7, 2.9], at.clone().multiply(placed((r() - 0.5) * 3, 1.2, 0)), '#dfb996'));
  }));
  for (const b of walls) {
    const [w, , d] = b.size;
    const high = top(b) - GROUND;
    const at = (x: number, y: number): THREE.Matrix4 => placed(b.x, GROUND, b.z, b.yaw).multiply(placed(x, y, 0));
    out.push(block([w * 2, high + 1, d * 2], at(0, (high - 1) / 2), '#ffefdb'), block([w * 2 + 0.3, 1.6, d * 2 + 0.5], at(0, 0), '#dcbc9c'));
    // Rows of blocks that have not fallen yet, more of them towards the corner.
    const [x, z] = [b.x - TEMPLE.x, b.z - TEMPLE.z];
    const inner = cos(b.yaw) * x - sin(b.yaw) * z > 0 ? 1 : -1;
    for (let q = 0; q < 4; q++) {
      const long = w * 2 * (0.86 - q * 0.2 - r() * 0.08);
      out.push(block([long, 1.05, d * (1.9 - q * 0.08)], at(inner * (w - long / 2), high + 0.5 + q * 1.05), q % 2 ? '#f0dcc4' : '#ffefdb'));
    }
  }
  return out;
}

/** Needles of layered rock, with ledges, a thin neck and a cap that has not fallen yet. */
function needles(phone: boolean): THREE.BufferGeometry[] {
  const [n, steps] = phone ? [10, 14] : [18, 30];
  return NEEDLES.map(([x, z, r], q) => {
    const high = 10 + r * 3;
    const rows = Array.from({ length: steps + 1 }, (_, j): Pt[] => {
      const t = j / steps;
      const y = lerp(-3, high + 2.5, t);
      const u = clamp((y + 3) / (high + 3), 0, 1);
      // Hard layers stand out and soft ones are worn away, but near the ground it is as thick as the solid needle.
      const free = smoothstep(4, 9, y);
      const f = lerp(r, r * 0.42, u) * (1 + free * (0.34 * noise(y * 0.42, q * 7.3) + 0.16 * noise(y * 1.1 + 40, q * 3.1)) + 0.04 * sin(y * 4.1 + q)) + r * 0.36 * smoothstep(high - 4.5, high - 2.2, y) - r * 0.62 * smoothstep(high + 0.4, high + 2.5, y);
      return Array.from({ length: n }, (_, i): Pt => {
        const a = (i / n) * 2 * PI;
        const g = max(0.1, f) * (1 + 0.10 * sin(a * 3 + q + y * 0.12) + 0.05 * sin(a * 7 + q * 3) + free * 0.22 * noise(cos(a) * 1.3 + q * 5, sin(a) * 1.3 + y * 0.16));
        return [x + 0.6 * u + cos(a) * g, GROUND + y, z - 0.5 * u + sin(a) * g];
      });
    });
    rows.push(rows[steps].map((): Pt => [x + 0.6, GROUND + high + 2.7, z - 0.5]));
    return part(skin(rows, true, () => 1));
  });
}

/** The two halves of the ship. Its walls stand where the solid ones do, and masts, beams and sails hang above every roof. */
function ship(arena: Arena, phone: boolean): { wood: THREE.BufferGeometry[]; sails: THREE.BufferGeometry } {
  const r = rng(23);
  const wood: THREE.BufferGeometry[] = [];
  const TINTS = ['#e8d6c4', '#cdb39c', '#f3e4d2', '#b89a82'];
  const tint = (): string => TINTS[floor(r() * 4)];
  const IRON = '#5a3426';
  const { high, half, stern, bow } = SHIP;
  const on = (a: number, y: number, b: number): Pt => { const [x, z] = aboard(a, b); return [x, GROUND + y, z]; };
  const spar = (from: Pt, to: Pt, thick: number, thin: number, colour = tint()): void => {
    const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
    const way = b.clone().sub(a);
    wood.push(part(new THREE.CylinderGeometry(thin, thick, way.length(), thick < 0.1 ? 3 : phone ? 6 : 9).applyMatrix4(new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize()), new THREE.Vector3(1, 1, 1))), colour));
  };
  for (const b of arena.blocks) {
    if (b.look !== 'wreck') continue;
    const [w, h, d] = b.size;
    const at = (x: number, y: number, z = 0, roll = 0): THREE.Matrix4 => placed(b.x, b.y, b.z, b.yaw, b.tilt ?? 0).multiply(placed(x, y, z, 0, 0, roll));
    const rows = phone ? 6 : 9;
    const tall = (h * 2) / rows;
    for (let i = 0; i < rows; i++) {
      const y = -h + (i + 0.5) * tall;
      // High up, planks are missing or have broken off.
      const torn = b.y + y - GROUND > 4.6;
      const out = i % 2 ? 0.2 : 0;
      if (!torn) wood.push(block([w * 2, tall * 0.95, d * 1.5 + out], at(0, y), tint()));
      else for (let x = -w; x < w - 0.5;) {
        const long = min(w - x, 2.4 + r() * 5);
        if (r() > 0.17 + 0.09 * (i - rows * 0.6)) wood.push(block([long * 0.985, tall * 0.94, d * 1.2 + out], at(x + long / 2, y, 0, r() > 0.86 ? 0.05 : 0), tint()));
        x += long;
      }
    }
    // A thick belt that is held by iron, and the frames that the planks are nailed to. Some of them bend in above the wall, like ribs.
    const belt = GROUND + 2.6 - b.y;
    wood.push(block([w * 2, 0.55, d * 2], at(0, belt), '#8d6a52'));
    const frames = max(1, Math.round((w * 2) / 3.4));
    for (let i = 0; i <= frames; i++) {
      const x = lerp(-w + 0.3, w - 0.3, i / frames);
      const more = r() * 1.6;
      wood.push(block([0.5, h * 2 + more, d * 1.95], at(x, more / 2), '#a98a72'));
      if (!phone) wood.push(block([0.62, 0.72, d * 2.06], at(x, belt), IRON));
      const [px, , pz] = new THREE.Vector3().setFromMatrixPosition(at(x, h)).toArray();
      const [dx, dz] = [px - SHIP.x, pz - SHIP.z];
      const [a, side] = [dx * cos(SHIP.way) - dz * sin(SHIP.way), dx * sin(SHIP.way) + dz * cos(SHIP.way)];
      if (i % 2 || abs(side) < 4) continue;
      const up = 3.4 + r() * 2.8;
      wood.push(limb([[...on(a, high - 1, side), 0.5], [...on(a, high + up * 0.45, side * 1.04), 0.46], [...on(a, high + up * 0.85, side * 0.94), 0.36], [...on(a + 0.3, high + up, side * 0.80), 0.16]] as [number, number, number, number][], phone ? 4 : 7, phone ? 5 : 7, '#b39379'));
    }
  }
  // Beams go across from wall to wall. A few planks of the deck are left on them.
  for (const [from, to] of [stern, bow]) {
    for (let a = from + 3; a < to - 1; a += 5.5) {
      if (a > 30) break;
      const cut = r() < 0.25 ? (r() - 0.3) * half : half * 1.02;
      spar(on(a, high - 0.45, -half * 1.02), on(a, high - 0.45 - (cut < half ? 0.5 : 0), cut), 0.42, 0.42, '#9a7a62');
    }
    for (let i = 0; i < 9; i++) {
      const [a, b] = [lerp(from + 4, min(to, 30) - 6, r()), (r() * 2 - 1) * (half - 1)];
      wood.push(block([5 + r() * 6, 0.16, 0.8], placed(...on(a, high + 0.1, b), SHIP.way + (r() - 0.5) * 0.1), tint()));
    }
  }
  // The castle at the stern stands on the last beams, with windows that look back.
  const back = stern[0] + 0.4;
  const plate = (size: Pt, a: number, y: number, b: number, colour: string): void => void wood.push(block(size, placed(...on(a, y, b), SHIP.way), colour));
  plate([0.6, 5.2, half * 1.9], back, high + 2.4, 0, '#b89a82');
  for (const side of [-1, 1]) {
    plate([10, 4, 0.5], back + 5, high + 1.8, side * half * 0.95, '#cdb39c');
    plate([10.6, 0.5, 0.8], back + 5, high + 3.9, side * half * 0.96, '#8d6a52');
    for (let i = 0; i < 4; i++) plate([0.3, 1.5, 0.3], back + 0.8 + i * 3, high + 4.8, side * half * 0.96, '#cdb39c');
    plate([10.4, 0.26, 0.4], back + 5, high + 5.6, side * half * 0.96, '#a98a72');
  }
  for (let i = 0; i < 5; i++) {
    const b = (i - 2) * 2.7;
    plate([0.3, 2.3, 1.7], back - 0.3, high + 2.6, b, '#d8a35a');
    plate([0.2, 1.9, 1.3], back - 0.42, high + 2.6, b, '#241612');
    plate([0.14, 1.9, 0.14], back - 0.5, high + 2.6, b, '#d8a35a');
    plate([0.14, 0.14, 1.3], back - 0.5, high + 2.6, b, '#d8a35a');
  }
  for (const y of [high + 0.2, high + 4.9]) plate([0.8, 0.5, half * 2], back - 0.1, y, 0, '#d8a35a');
  for (const b of [-6.6, 0, 6.6]) plate([0.5, 1.3, 0.5], back, high + 6, b, '#d8a35a');

  // Two masts stand on the beams, and one has lost its top. Their yards still carry what is left of the sails.
  const sail: THREE.BufferGeometry[] = [];
  const mast = (a: number, tall: number, lean: number, yards: [up: number, half: number, drop: number][]): void => {
    const at = (y: number, side = 0): Pt => on(a + lean * y, high - 0.8 + y, side + y * 0.05);
    plate([5, 0.5, 5], a, high, 0, '#9a7a62');
    spar(at(0), at(tall), 0.72, 0.34, '#c4a68c');
    for (const y of [2, 5, 9]) spar(at(y), at(y + 0.5), 0.84, 0.82, IRON);
    for (const side of [-1, 1]) for (const d of phone ? [0] : [-3, 0, 3]) spar(at(tall * 0.82), on(a + d, high + 0.2, side * half), 0.045, 0.045, '#6d5138');
    for (const [y, wide, drop] of yards) {
      const turn = 0.16 * sin(y);
      const end = (s: number, down = 0, out = 0): Pt => { const [x, h, z] = at(y - down, 0); const [u, , v] = on(0, 0, 0); const [p, , q] = on(turn * s * wide + out, 0, s * wide); return [x + p - u, h + s * 0.7, z + q - v]; };
      spar(end(-1), end(0), 0.16, 0.32, '#a98a72');
      spar(end(0), end(1), 0.32, 0.16, '#a98a72');
      // The cloth hangs down from the yard in front of the mast, and is blown out. `aCloth` is the place on it, and how freely it moves.
      const [nu, nv] = phone ? [10, 6] : [20, 12];
      const rows = Array.from({ length: nv + 1 }, (_, j) => Array.from({ length: nu + 1 }, (_, i) => {
        const [u, v] = [(i / nu) * 2 - 1, j / nv];
        return end(u * (0.94 - v * 0.1), v * drop, 0.7 + 1.8 * sin(v * PI * 0.8) * (1 - u * u * 0.5));
      }));
      const g = skin(rows, false, () => 1);
      g.setAttribute('aCloth', new THREE.Float32BufferAttribute(rows.flatMap((q, j) => q.flatMap((_, i) => [(i / nu) * wide * 2, (j / nv) * drop, drop, y])), 4));
      sail.push(g);
    }
  };
  mast(lerp(stern[0], stern[1], 0.62), 27, -0.12, [[23, 7.5, 7], [14, 10, 8.4]]);
  mast(lerp(bow[0], bow[1], 0.36), 17, 0.16, [[13, 8, 7.6]]);
  // The long spar at the bow points into the sky.
  spar(on(bow[1] - 6, high - 1.2, 0), on(bow[1] + 13, high + 6.5, 0), 0.6, 0.2, '#c4a68c');
  return { wood, sails: mergeGeometries(sail) };
}

/** Torn cloth with faded stripes, that moves in the wind. */
function canvas(geo: THREE.BufferGeometry): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.95 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uT: clock, uTile: { value: noiseTile() } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aCloth; varying vec4 vC; uniform float uT;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvC = aCloth; float free = aCloth.y / aCloth.z;
        transformed.xz += vec2(${WIND[0]}, ${WIND[1]}) * free * (0.35 + 0.45 * sin(uT * 1.9 + aCloth.x * 0.55 + aCloth.w) + 0.2 * sin(uT * 4.3 + aCloth.x * 1.3 + aCloth.y));`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vC; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 q = vC.xy + vC.w; float n = texture2D(uTile, q * vec2(0.031, 0.014)).r, m = texture2D(uTile, q * 0.09).r;
        // The lower edge hangs in rags, and there are holes.
        float rag = vC.y / vC.z + (texture2D(uTile, vec2(q.x * 0.045, vC.w * 0.1)).r - 0.5) * 1.5 + (m - 0.5) * 0.25;
        if (rag > 0.84 || n * 0.7 + m * 0.3 > 0.655) discard;
        vec3 cloth1 = mix(vec3(0.80,0.68,0.52), vec3(0.97,0.90,0.77), m);
        cloth1 = mix(cloth1, vec3(0.72,0.26,0.17), step(0.5, fract(vC.x / 4.0)) * (0.55 + 0.4 * m));
        cloth1 *= 0.9 + 0.1 * smoothstep(0.02, 0.06, abs(fract(vC.y / 2.4) - 0.5));
        diffuseColor.rgb = pow(cloth1, vec3(1.45));`)
      // The sun shines through it.
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vec3(0.42, 0.30, 0.18);');
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

/** The ramps are paved with slabs. Two rows of red and pale ones at the lip can be seen from far away. */
function ramps(track: Track, arena: Arena): THREE.Mesh {
  const r = rng(9);
  const [pos, col, idx]: number[][] = [[], [], []];
  const c = new THREE.Color();
  for (const { x, z, yaw, long, half } of arena.ramps) {
    const [cy, sy, rows, cols] = [cos(yaw), sin(yaw), Math.round(long), Math.round(half / 0.75)];
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const lip = i >= rows - 3;
      // The oldest ones at the foot have gone.
      if (!lip && r() < 0.42 - i * 0.05) continue;
      c.set(lip ? ((j + i) % 2 ? '#c4452a' : '#fff0d6') : ['#f0d2ae', '#dfb990', '#fbe2c0'][floor(r() * 3)]).multiplyScalar(0.9 + r() * 0.15);
      const at = pos.length / 3;
      for (const [p, q] of [[0.04, 0.04], [0.04, 0.96], [0.96, 0.04], [0.96, 0.96]]) {
        const [a, b] = [((i + p) / rows) * (long - 0.1), (((j + q) / cols) * 2 - 1) * half];
        const [u, v] = [x + a * cy + b * sy, z - a * sy + b * cy];
        pos.push(u, track.heightAt(u, v) + 0.07, v);
        col.push(c.r, c.g, c.b);
      }
      idx.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aLight', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2).fill(1), 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = lit('bone');
  Object.assign(mat, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** Everything that stands in the desert, in a few big pieces. Build it before the shade, which needs to know what throws a shadow. */
export function dunesThings(track: Track, phone: boolean): { add: THREE.Object3D[]; roof: { sun: Float32Array; sky: Float32Array } } {
  const arena = track.map.arena!;
  const wreck = ship(arena, phone);
  const sails = canvas(wreck.sails);
  const bone = lit('bone');
  const parts = [[titan(phone), bone], [colossus(phone), bone], [temple(arena, phone), lit('carved')], [needles(phone), lit('strata')], [wreck.wood, lit('plank')]] as const;
  const meshes = parts.map(([list, mat]) => solid(mergeGeometries(list), mat));
  return { add: [...meshes, sails, ramps(track, arena)], roof: shadows(track, [...meshes, sails].map((m) => (m as THREE.Mesh).geometry)) };
}

/** Which corners of the ground lie in the shade of things. The live shadows reach only as far as the nearby ground. */
function shadows(track: Track, list: THREE.BufferGeometry[]): { sun: Float32Array; sky: Float32Array } {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  // Everything is pressed onto the flat ground along the light. Each square metre keeps the highest thing that is above it.
  const [W, H] = [halfX * 2, halfZ * 2];
  const high = new Float32Array(W * H).fill(-1e3);
  const [ux, uz] = [SUN_DIR.x / SUN_DIR.y, SUN_DIR.z / SUN_DIR.y];
  for (const g of list) {
    const [p, idx] = [g.attributes.position, g.index!];
    const q = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      q.set([p.getX(i) - ux * (y - GROUND) + halfX, p.getZ(i) - uz * (y - GROUND) + halfZ, y], i * 3);
    }
    for (let i = 0; i < idx.count; i += 3) {
      const [a, b, c] = [idx.getX(i) * 3, idx.getX(i + 1) * 3, idx.getX(i + 2) * 3];
      const area = (q[b] - q[a]) * (q[c + 1] - q[a + 1]) - (q[c] - q[a]) * (q[b + 1] - q[a + 1]);
      if (abs(area) < 1e-6) continue;
      const [x0, x1] = [max(0, Math.ceil(min(q[a], q[b], q[c]) - 0.5)), min(W - 1, floor(max(q[a], q[b], q[c]) - 0.5))];
      const [z0, z1] = [max(0, Math.ceil(min(q[a + 1], q[b + 1], q[c + 1]) - 0.5)), min(H - 1, floor(max(q[a + 1], q[b + 1], q[c + 1]) - 0.5))];
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const [px, pz] = [x + 0.5, z + 0.5];
        const v = ((px - q[a]) * (q[c + 1] - q[a + 1]) - (q[c] - q[a]) * (pz - q[a + 1])) / area;
        const w = ((q[b] - q[a]) * (pz - q[a + 1]) - (px - q[a]) * (q[b + 1] - q[a + 1])) / area;
        if (v < 0 || w < 0 || v + w > 1) continue;
        high[x * H + z] = max(high[x * H + z], q[a + 2] + (q[b + 2] - q[a + 2]) * v + (q[c + 2] - q[a + 2]) * w);
      }
    }
  }
  const [sun, sky] = [new Float32Array(track.heights.length), new Float32Array(track.heights.length).fill(1)];
  const { from, to, cheek } = TITAN.skull;
  for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) {
    const k = ix * (nz + 1) + iz;
    const [x, z, y] = [ix * cell - halfX, iz * cell - halfZ, track.heights[k]];
    let dark = 0;
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) {
      const [u, v] = [floor(x - ux * (y - GROUND) + halfX + a * 0.8), floor(z - uz * (y - GROUND) + halfZ + b * 0.8)];
      if (u >= 0 && v >= 0 && u < W && v < H && high[u * H + v] > y + 0.7) dark += 1 / 9;
    }
    sun[k] = 1 - 0.9 * dark;
    if (abs(z) < cheek + 2) sky[k] = lerp(1, 0.72, smoothstep(0, 7, min(x - from, to - x)));
  }
  return { sun, sky };
}

/** Stacks of layered rock along the edge of the bowl, behind the wall that nobody gets past. */
export function dunesStacks(track: Track, shade: Shade, phone: boolean): THREE.InstancedMesh[] {
  const r = rng(31);
  const edge = track.map.arena!.blocks.filter((b) => b.look === 'cliff').map((b) => ({ x: b.x, z: b.z, a: atan2(b.z, b.x) })).sort((p, q) => p.a - q.a);
  const lists: { m: THREE.Matrix4; light: [number, number] }[][] = [[], [], []];
  const [spot, turn, size] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
  for (let i = 0; i < edge.length; i += phone ? 3 : 2) {
    const { x, z } = edge[i];
    const far = hypot(x, z);
    const wide = (7 + r() * 11) * (phone ? 1.3 : 1);
    const out = wide * 1.5 + 5 + r() * 12;
    const [px, pz] = [x + (x / far) * out, z + (z / far) * out];
    // They come in groups, with gaps between them for the far mountains.
    const tall = 9 + 24 * smoothstep(-0.25, 0.55, noise(px * 0.021, pz * 0.021)) + r() * 7;
    const y = track.heightAt(clamp(px, -track.world.halfX + 2, track.world.halfX - 2), clamp(pz, -track.world.halfZ + 2, track.world.halfZ - 2)) - 4;
    lists[i % 3].push({ m: new THREE.Matrix4().compose(spot.set(px, y + tall * 0.5, pz), turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.3), size.set(wide, tall, wide * (0.7 + r() * 0.5))), light: [1, 0.6 + 0.4 * shade.sky(px, y + tall, pz)] });
  }
  const mat = rockMaterial(1, false, 'strata');
  return lists.map((list, v) => {
    const mesh = new THREE.InstancedMesh(withLight(cliffGeometry(v * 2, phone), list.flatMap((q) => q.light)), mat, list.length);
    list.forEach(({ m }, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    return mesh;
  });
}

/** Sand in the air: long veils that blow off the crests, and grains that fly past the camera. */
export function dunesAir(track: Track, phone: boolean): THREE.Group {
  const group = new THREE.Group();
  const r = rng(52);
  const { halfX, halfZ } = track.world;
  const { arena } = track.map;
  const at: number[] = [];
  for (let i = 0; i < 9000 && at.length < (phone ? 40 : 90) * 4; i++) {
    const [x, z] = [(r() * 2 - 1) * (halfX - 50), (r() * 2 - 1) * (halfZ - 50)];
    const y = track.heightAt(x, z);
    if (arena ? arena.kind(x, z) === 'wall' || y < GROUND + 2.2 : track.maskAt(x, z, 0) > 0) continue;
    // A crest is higher than the ground on both sides of it, also a few metres away.
    const over = (d: number): number => y - (track.heightAt(x + WIND[0] * d, z + WIND[1] * d) + track.heightAt(x - WIND[0] * d, z - WIND[1] * d)) / 2;
    if (over(5) < 0.5 || arena?.ramps.some((q) => hypot(q.x - x, q.z - z) < 22)) continue;
    let near = false;
    for (let k = 0; k < at.length && !near; k += 4) near = hypot(at[k] - x, at[k + 2] - z) < 5;
    if (!near) at.push(x, y, z, 9 + r() * 9);
  }
  const uniforms = { uT: clock, uTile: { value: noiseTile() } };
  const quad = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
  geo.instanceCount = at.length / 4;
  const veil = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `attribute vec4 aAt; varying vec3 vU; varying float vFar;
      void main(){
        vec3 way = vec3(${WIND[0]}, 0.0, ${WIND[1]}), eye = normalize(cameraPosition - aAt.xyz);
        // It lies along the wind, and turns around that line towards the camera.
        vec3 side = normalize(cross(way, eye) + vec3(0.0, 1e-3, 0.0)); side *= side.y < 0.0 ? -1.0 : 1.0;
        side = normalize(side + vec3(0.0, 0.6, 0.0));
        vec3 w = aAt.xyz + way * (position.x * aAt.w - 1.0) + side * (position.y * (1.0 + position.x * 1.5) * 1.5 - 0.3);
        w.y -= position.x * position.x * 1.2;
        vU = vec3(position.xy, fract(aAt.x * 0.37 + aAt.z * 0.61)); vFar = distance(cameraPosition, w);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `varying vec3 vU; varying float vFar; uniform float uT; uniform sampler2D uTile;
      void main(){
        float n = texture2D(uTile, vec2(vU.x * 0.11 - uT * 0.16 + vU.z, vU.y * 0.06 + vU.z * 3.0)).r * 0.65 + texture2D(uTile, vec2(vU.x * 0.30 - uT * 0.31, vU.y * 0.17 + vU.z)).r * 0.35;
        float a = smoothstep(0.36, 0.70, n + 0.10 * sin(uT * 0.7 + vU.z * 40.0)) * smoothstep(0.0, 0.10, vU.x) * pow(max(1.0 - vU.x, 0.0), 1.3) * smoothstep(1.0, 0.25, vU.y) * smoothstep(0.0, 0.18, vU.y);
        gl_FragColor = vec4(1.0, 0.86, 0.64, a * 0.55 * smoothstep(7.0, 26.0, vFar) * (1.0 - smoothstep(180.0, 320.0, vFar)));
        #include <colorspace_fragment>
      }`,
  }));
  veil.renderOrder = 2;

  // The grains live in a box that moves with the camera. Whatever leaves it on one side comes back on the other.
  const count = phone ? 110 : 320;
  const dots = new THREE.BufferGeometry();
  dots.setAttribute('position', new THREE.Float32BufferAttribute(Float32Array.from({ length: count * 3 }, () => r()), 3));
  dots.setAttribute('aSeed', new THREE.Float32BufferAttribute(Float32Array.from({ length: count }, () => r()), 1));
  const grains = new THREE.Points(dots, new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uTall: { value: 1 } }, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `attribute float aSeed; uniform float uT, uTall; varying float vB;
      void main(){
        vec3 box = vec3(46.0, 12.0, 46.0);
        vec3 p = position * box + vec3(${WIND[0]}, 0.0, ${WIND[1]}) * uT * (7.0 + aSeed * 6.0) + vec3(0.0, sin(uT * (0.8 + aSeed) + aSeed * 50.0) * 0.7, 0.0);
        vec3 from = cameraPosition - box * vec3(0.5, 0.45, 0.5);
        p = from + mod(p - from, box);
        vec4 m = viewMatrix * vec4(p, 1.0);
        vB = smoothstep(24.0, 14.0, -m.z) * smoothstep(1.0, 4.0, -m.z) * (0.4 + 0.6 * aSeed);
        gl_PointSize = clamp(uTall * (0.018 + aSeed * 0.03) / max(-m.z, 0.1), 1.0, 6.0);
        gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: /* glsl */ `varying float vB;
      void main(){
        gl_FragColor = vec4(1.0, 0.87, 0.64, vB * 0.55 * smoothstep(1.0, 0.2, length(gl_PointCoord - 0.5) * 2.0));
        #include <colorspace_fragment>
      }`,
  }));
  grains.renderOrder = 4;
  const size = new THREE.Vector2();
  grains.onBeforeRender = (renderer) => void ((grains.material as THREE.ShaderMaterial).uniforms.uTall.value = (renderer.getRenderTarget() ?? renderer.getDrawingBufferSize(size)).height);
  for (const o of [veil, grains]) {
    o.frustumCulled = false;
    group.add(o);
  }
  return group;
}
