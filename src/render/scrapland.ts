import * as THREE from 'three';
import { CRUSHER, FLOOR, onMain, ZONE } from '../sim/maps/scrapyard';
import { PRESS } from '../sim/maps/scraps';
import { smoothstep } from '../sim/noise';
import type { Track } from '../sim/track';
import { dome } from './dome';
import { noiseTile, rockGlsl, shadeWith, SUN_DIR } from './rock';
import { buildPiste, type TileLook } from './snow';
import { LAYER } from './surface';

/** Late in the afternoon: a strong golden sun, and little light from anywhere else, so the shadows are deep. */
export const SCRAP = {
  haze: '#cbb49e', fog: [130, 900] as [number, number], sun: ['#ffcb98', 5.0] as [string, number],
  above: '#a5b0c8', below: '#96755c', ambient: 0.95, shine: 0.42, bloom: 0.24, garage: 1.5, shafts: 0.6, heat: 0.3,
};
/** The colour that only the evacuation zone has. */
export const GREEN = '#19ff6a';

const n = (v: number): string => v.toFixed(3);

/** How much of each kind of road there is at every corner of the land: the main one, those beside it, and the short cuts. The last number is how high the heap is. */
function kinds(track: Track): Float32Array {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const out = new Float32Array(track.heights.length * 4);
  for (const r of track.routes) {
    const channel = r.name.startsWith('main') ? 0 : r.name.startsWith('cut') ? 2 : 1;
    for (const p of r.samples) {
      if (p.deck || !p.solid) continue;
      const reach = p.half + 2;
      for (let ix = Math.max(0, Math.ceil((p.x - reach + halfX) / cell)); ix <= Math.min(nx, (p.x + reach + halfX) / cell); ix++) {
        for (let iz = Math.max(0, Math.ceil((p.z - reach + halfZ) / cell)); iz <= Math.min(nz, (p.z + reach + halfZ) / cell); iz++) {
          const k = (ix * (nz + 1) + iz) * 4 + channel;
          out[k] = Math.max(out[k], 1 - smoothstep(-1, 1.4, Math.hypot(ix * cell - halfX - p.x, iz * cell - halfZ - p.z) - p.half));
        }
      }
    }
  }
  track.heights.forEach((y, k) => (out[k * 4 + 3] = y - FLOOR));
  return out;
}

/** Sand with worn roads in it, and heaps of scrap in place of hills. */
export function scrapGround(track: Track): TileLook {
  const goal = onMain(ZONE.s);
  const gate = onMain(CRUSHER.gate);
  // How far behind the middle of the first frame the second one ends.
  const ends = CRUSHER.exit + PRESS.half - CRUSHER.gate;
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  mat.customProgramCacheKey = () => 'scrapland';
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask, aKind; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying float vA; varying vec4 vMask, vKind; varying vec3 vW, vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aMask; vKind = aKind; vL = aLight; vA = aAcross; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vA; varying vec2 vL; varying vec4 vMask, vKind; varying vec3 vW, vN;\n${rockGlsl(true)}
        // The faded paint of whatever lies on the heaps. Most of it is rust.
        vec3 junk(float id){
          vec3 c = mix(vec3(0.36,0.21,0.145), vec3(0.60,0.36,0.23), fract(id * 7.31));
          c = mix(c, vec3(0.24,0.15,0.12), step(0.70, id));
          c = mix(c, vec3(0.76,0.55,0.22), step(0.80, id));
          c = mix(c, vec3(0.26,0.50,0.49), step(0.88, id));
          return mix(c, vec3(0.70,0.64,0.55), step(0.95, id));
        }
        vec2 spin(vec2 v, float a){ return vec2(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a)); }
        // One layer of sheets, about as big as size. Each covers what is below it, and throws a shadow on that.
        void sheet(vec2 p, float soft, float turn, vec2 size, float seed, inout vec3 col, inout vec2 lean){
          vec2 q = spin(p, turn) / size, i = floor(q);
          vec3 dice = fract(sin(vec3(dot(i, vec2(127.1, 311.7)), dot(i, vec2(269.5, 183.3)), dot(i, vec2(419.2, 371.9))) + seed) * 43758.5453);
          vec2 at = spin((q - i - 0.5) * size, (dice.x - 0.5) * 1.3), e = size * (0.24 + 0.2 * dice.yz) - abs(at);
          float in1 = min(e.x, e.y), on = smoothstep(0.0, soft, in1) * step(0.22, fract(dice.x * 9.1));
          col *= 1.0 - 0.55 * smoothstep(-0.30, 0.0, in1) * step(0.22, fract(dice.x * 9.1));
          // Its rim is bent up a little, and catches the light.
          col = mix(col, junk(fract(dice.z * 5.3 + dice.y)) * (1.0 + 0.35 * smoothstep(0.16, 0.05, in1)), on);
          lean = mix(lean, (dice.xy - 0.5) * 1.3, on);
        }`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz; vec3 up = normalize(vN);
        measure(vW, up);
        float far = length(vViewPosition), n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.045), close = 1.0 - smoothstep(60.0, 190.0, far);
        // How high the stones stick out moves the edge of a road by 0.125 at the most.
        float worn = max(vKind.x, max(vKind.y, vKind.z)) + (n1 - 0.5) * 0.45;
        vec3 hSand, hRoad;
        vec4 dSand = surface(${LAYER.sand}.0, p * 0.19, worn < 0.725, hSand), dRoad = surface(${LAYER.earth}.0, p * 0.3, worn > 0.235, hRoad);
        vec3 col = mix(vec3(0.52,0.41,0.32), vec3(0.70,0.57,0.45), n1 * 0.5 + big * 0.6) * (1.0 + dSand.w * 0.55) * hSand;

        // Sheets of metal lie on top of each other, each tilted its own way. Sand has blown over some of them.
        float heap = smoothstep(0.5, 1.7, vKind.w + (n1 - 0.5) * 2.0) * smoothstep(0.68, 0.52, fb(p * 0.09 + 3.0) * 0.6 + n1 * 0.4 - (1.0 - up.y) * 0.25);
        vec2 lean = vec2(0.0);
        // Slopes are longer than they look from above.
        vec2 q = p + up.xz * -vW.y * 0.9;
        float soft1 = fwidth(q.x) + fwidth(q.y) + 0.02;
        if (heap > 0.0) {
          vec3 metal = mix(vec3(0.17,0.10,0.075), vec3(0.34,0.18,0.10), n2);
          sheet(q, soft1, 0.4, vec2(1.3, 1.9), 3.0, metal, lean);
          sheet(q, soft1, 2.2, vec2(2.3, 1.5), 17.0, metal, lean);
          sheet(q, soft1, 1.2, vec2(2.0, 3.1), 41.0, metal, lean);
          sheet(q, soft1, 2.8, vec2(4.4, 3.0), 73.0, metal, lean);
          metal *= 0.72 + 0.55 * n2;
          metal = mix(metal, vec3(0.44,0.24,0.14), 0.12 + 0.35 * smoothstep(80.0, 300.0, far));
          col = mix(col, metal, heap);
          lean *= heap;
        }

        // The main road is pale and wide. Those beside it are dark with oil, and the short cuts are red with rust.
        float wob = (fb(p * 0.07) - 0.5) * 2.6, ruts = 0.0;
        for (int i = 0; i < 4; i++) { float c = 0.9 + float(i) * 2.15; ruts = max(ruts, 1.0 - smoothstep(0.22, 0.72, abs(abs(vA + wob * 0.5) - c))); }
        float edge = (n1 - 0.5) * 0.45 + (dRoad.x - 0.5) * 0.25;
        float main1 = smoothstep(0.36, 0.60, vKind.x + edge), side1 = smoothstep(0.36, 0.60, vKind.y + edge), cut1 = smoothstep(0.36, 0.60, vKind.z + edge);
        vec3 wayS = mix(vec3(0.36,0.31,0.265), vec3(0.51,0.435,0.37), n1 * 0.7 + n2 * 0.3) * (1.0 - ruts * 0.22);
        vec3 wayC = mix(vec3(0.49,0.32,0.235), vec3(0.65,0.455,0.345), n1 * 0.7 + n2 * 0.3) * (1.0 - ruts * 0.24);
        vec3 wayM = mix(vec3(0.65,0.57,0.49), vec3(0.81,0.74,0.65), n1 * 0.6 + n2 * 0.4) * mix(vec3(1.0), vec3(0.68,0.60,0.54), ruts * (0.35 + 0.5 * n1));
        // Oil has dripped on it for years.
        wayM *= 1.0 - 0.42 * smoothstep(0.60, 0.68, fb(p * 0.23 + 6.0) * 0.8 + n2 * 0.2) * smoothstep(7.5, 3.0, vA);
        float road = max(main1, max(side1, cut1));
        vec3 way = mix(mix(wayS, wayC, cut1), wayM, main1) * (1.0 + dRoad.w * 0.85) * hRoad;
        col = mix(col, way, road);
        lean *= 1.0 - road;
        heap *= 1.0 - road;

        // Steel plates lie on the floor of the Crusher from one frame to the other, with a warning at both ends.
        vec2 g = p - vec2(${n(gate.x)}, ${n(gate.z)}), fwd = vec2(${n(gate.tx)}, ${n(gate.tz)});
        g = vec2(dot(g, vec2(-fwd.y, fwd.x)), dot(g, fwd));
        float inside = step(vA, ${n(PRESS.from)}) * step(${n(-PRESS.half - 1.2)}, g.y) * step(g.y, ${n(ends + 1.2)}) * step(abs(g.x), 12.0);
        vec3 steel = mix(vec3(0.34,0.31,0.29), vec3(0.50,0.46,0.42), n2) * (1.0 - 0.45 * step(0.96, max(fract(g.x / 3.45), fract(g.y / 2.6))));
        steel = mix(steel, mix(vec3(0.10,0.09,0.09), vec3(0.95,0.68,0.12), step(0.5, fract((g.x + g.y) * 0.5))), max(step(g.y, ${n(-PRESS.half + 0.4)}), step(${n(ends - 0.4)}, g.y)));
        col = mix(col, steel * (0.8 + 0.4 * n1), inside * 0.9);

        // Green rings on the ground say where the way ends, and arrows lead into them.
        vec2 z = p - vec2(${n(goal.x)}, ${n(goal.z)});
        float d = length(z), soft = fwidth(d) + 0.05;
        float lines = (1.0 - smoothstep(0.35, 0.35 + soft, abs(d - 7.4))) + (1.0 - smoothstep(0.22, 0.22 + soft, abs(d - 5.6)));
        vec2 a = vec2(dot(z, vec2(${n(-goal.tz)}, ${n(goal.tx)})), dot(z, vec2(${n(goal.tx)}, ${n(goal.tz)})));
        float arrow = fract((a.y + abs(a.x) * 0.9) / 9.0);
        lines += (1.0 - smoothstep(0.16, 0.16 + soft * 0.12, abs(arrow - 0.5) * 2.0)) * step(abs(a.x), 4.2) * step(-52.0, a.y) * step(a.y, -10.0);
        lines = clamp(lines, 0.0, 1.0) * step(abs(a.x), 8.8) * (0.55 + 0.45 * smoothstep(0.30, 0.5, n2));
        float pool = 1.0 - smoothstep(2.0, ${n(ZONE.radius + 14)}, d);
        col = mix(col, vec3(0.08,0.62,0.28), lines);
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.45));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.62, heap * 0.8);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec2 tilt = mix(dSand.yz * 0.7, dRoad.yz * 0.9, road) * (1.0 - heap) + lean;
        normal = normalize(normal + (viewMatrix * vec4(tilt.x * close, 0.0, tilt.y * close, 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3(0.01, 1.0, 0.18) * (lines * 0.75 + pool * pool * 0.16);');
    shadeWith(s);
  };
  return { mat, name: 'aKind', size: 4, data: kinds(track) };
}

/** The bridges: rusty steel, with plates to drive on, a bright line along both edges, and arrows before the leap. */
export function scrapPiste(track: Track): THREE.Group {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  // Only the bottom casts the shadow. With both sides the road would lie in its own.
  mat.shadowSide = THREE.BackSide;
  mat.customProgramCacheKey = () => 'scrapdeck';
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aDeck; varying vec4 vDeck; varying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeck = aDeck; vW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vDeck; varying vec3 vW;\n${rockGlsl()}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float n1 = fb(vW.xz * 0.35 + vW.y), n2 = fb(vW.xz * 1.7);
        if (vDeck.y > 0.5) {
          // vDeck: how far to the right, where the edge is, how far it still is to the leap, and how far along.
          vec2 plates = abs(fract(vec2(vDeck.x / 3.4 + 0.5, vDeck.w / 4.0)) - 0.5);
          vec3 col = mix(vec3(0.60,0.47,0.36), vec3(0.78,0.62,0.46), n1 * 0.6 + n2 * 0.4);
          col *= 1.0 - 0.45 * smoothstep(0.475, 0.495, max(plates.x, plates.y));
          col = mix(col, vec3(0.52,0.24,0.11), smoothstep(0.50, 0.75, fb(vW.xz * 0.6 + 5.0) * 0.6 + n2 * 0.4) * 0.5);
          col *= 1.0 - 0.26 * (1.0 - smoothstep(0.25, 0.75, abs(abs(vDeck.x) - 1.5)));
          float inside = vDeck.y - abs(vDeck.x), soft = fwidth(vDeck.x) + 0.02;
          col = mix(col, vec3(0.98,0.72,0.14), smoothstep(0.75 + soft, 0.75, inside) * (0.6 + 0.4 * smoothstep(0.3, 0.45, n2)));
          // Arrows point at the leap, and black and yellow lie at its very edge.
          float chevron = abs(fract((vDeck.z + abs(vDeck.x) * 0.9) / 6.0) - 0.5) * 2.0;
          col = mix(col, vec3(0.98,0.72,0.14), step(chevron, 0.34) * step(3.0, vDeck.z) * step(vDeck.z, 30.0) * step(1.1, inside));
          col = mix(col, mix(vec3(0.07), vec3(0.98,0.72,0.14), step(0.5, fract(vDeck.x * 0.6))), step(vDeck.z, 2.4));
          diffuseColor.rgb = pow(col, vec3(1.45));
        } else diffuseColor.rgb *= (0.6 + 0.7 * n2) * (1.0 - 0.45 * step(0.82, fract((vW.x + vW.z) * 0.45)));`);
    s.uniforms.uTile = { value: noiseTile() };
    shadeWith(s);
    s.fragmentShader = s.fragmentShader.replace(/reflectedLight\.\w+ \*= vL\.[xy];/g, '');
  };
  // How far it is from each part of a bridge to the end of it.
  const lips = new Map(track.decks.flatMap((d) => d.samples.map((p) => [p, d.samples[d.samples.length - 1].d - p.d] as const)));
  const planks = { side: '#7d3c1e', cap: '#d99422', rail: '#8a3f1c', road: '#b09070', under: '#2a1a12', leg: '#5f3220', post: '#7a3a1c' };
  return buildPiste(track, planks, undefined, { mat, kinds: (p) => [lips.get(p) ?? 99, p.d] });
}

/** A low sun in orange haze, and the rest of the city all round: black heaps, towers of containers and cranes. */
export function scrapSky(): THREE.Group {
  const g = new THREE.Group();
  g.add(dome(/* glsl */ `varying vec3 vD; uniform vec3 uSun; uniform sampler2D uTile;
      float dice(float i, float seed){ return fract(sin(i * 127.1 + seed * 311.7) * 43758.5453); }
      // How high the city is in one direction: a long heap, with towers of boxes on it, and here and there a crane.
      float city(float a, float tall, float seed, float high){
        float heap = high * (0.15 + 1.1 * textureLod(uTile, vec2(a * 3.0, seed), 2.0).r);
        float many = 130.0, i = floor(a * many), h = dice(i, seed);
        float top = heap + high * 0.075 * floor(h * 4.5);
        float on = step(tall, top);
        float few = 13.0, k = floor(a * few + seed * 3.0), x = (fract(a * few + seed * 3.0) - 0.2 - 0.2 * dice(floor(a * few + seed * 3.0), seed)) / few, up = high * (1.25 + 0.7 * dice(k, seed + 3.0));
        float crane = step(abs(x), 0.0006) * step(tall, up * 1.14) + step(abs(tall - up), high * 0.02) * step(-0.007, x) * step(x, 0.022);
        crane += step(abs(x - 0.018), 0.00016) * step(tall, up) * step(up * 0.72, tall);
        return max(on, min(1.0, crane) * step(0.66, dice(k, seed + 1.0)));
      }
      void main(){
        vec3 d = normalize(vD); float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
        float a = atan(d.z, d.x) / 6.2831853 + 0.5, tall = d.y / max(length(d.xz), 0.001);
        float low = pow(max(dot(normalize(d.xz + 1e-5), normalize(uSun.xz)), 0.0), 2.0);
        vec3 haze = mix(vec3(0.78,0.67,0.57), vec3(0.94,0.79,0.58), low);
        vec3 c = mix(haze, vec3(0.66,0.69,0.70), smoothstep(0.03, 0.26, h));
        c = mix(c, vec3(0.20,0.36,0.56), smoothstep(0.12, 0.62, h));
        vec2 q = d.xz / (h + 0.16) * 0.10; q = vec2(dot(q, vec2(0.86, -0.51)) * 0.35, dot(q, vec2(0.51, 0.86)));
        float veil = texture2D(uTile, q + (texture2D(uTile, q * 0.7).r - 0.5) * 0.10).r * 0.6 + texture2D(uTile, q * vec2(2.3, 3.7) + 0.4).r * 0.4;
        c = mix(c, mix(vec3(0.90,0.82,0.75), vec3(1.0,0.90,0.74), low), smoothstep(0.46, 0.72, veil) * 0.7 * smoothstep(0.03, 0.22, h));
        c += vec3(1.0,0.62,0.24) * (pow(s, 6.0) * 0.30 + pow(s, 48.0) * 0.5) + vec3(1.0,0.90,0.66) * smoothstep(0.9962, 0.9976, s) * 2.2;
        for (int i = 0; i < 3; i++) {
          float k = float(i);
          vec3 dark = mix(vec3(0.20,0.165,0.15), haze, min(1.0, 0.74 - k * 0.24 + 0.3 * smoothstep(0.14, 0.0, tall)));
          c = mix(c, dark, city(a, tall, 0.17 + k * 0.29, 0.15 - k * 0.03));
        }
        c = mix(c, vec3(0.61,0.50,0.41), smoothstep(0.0, -0.05, d.y));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`, { uSun: { value: SUN_DIR }, uTile: { value: noiseTile() } }));
  return g;
}
