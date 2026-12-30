import * as THREE from 'three';
import { tideAt, type Arena } from '../sim/arena';
import { frostAt } from '../sim/maps/frost';
import type { Track } from '../sim/track';
import { clock } from './hell';
import { lavaShape } from './plain';
import { noiseTile, rockGlsl, shadeWith } from './rock';
import type { TileLook } from './snow';
import { LAYER, wetness } from './surface';

/** Low winter light: a cold blue shade and a warm sun. */
export const FROST = {
  haze: '#c2ced8', fog: [150, 1150] as [number, number], sun: ['#ffe2bd', 3.9] as [string, number],
  above: '#aec3dd', below: '#c4cdd8', ambient: 1.25, shine: 0.5, bloom: 0.2, garage: 1, shafts: 0.35, heat: 0,
};

/** Snow with worn tracks, a lake of clear ice, chutes of blue ice, and a glacier that is blue where it is steep. */
export function frostGround(track: Track): TileLook {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const data = new Float32Array(track.heights.length * 4);
  for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) data.set(frostAt(ix * cell - halfX, iz * cell - halfZ), (ix * (nz + 1) + iz) * 4);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  mat.customProgramCacheKey = () => 'frost';
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask, aKind; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying float vA; varying vec4 vMask, vKind; varying vec3 vW, vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aMask; vKind = aKind; vL = aLight; vA = aAcross; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vA; varying vec2 vL; varying vec4 vMask, vKind; varying vec3 vW, vN;\n${rockGlsl(true)}`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz; vec3 up = normalize(vN);
        measure(vW, up);
        float n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.045), steep = 1.0 - up.y;
        vec3 hSnow;
        vec4 dSnow = surface(${LAYER.snow}.0, p * 0.13, true, hSnow);
        vec3 white = (1.0 + dSnow.w * 0.3) * hSnow * mix(vec3(0.70,0.75,0.815), vec3(0.885,0.90,0.915), n1 * 0.5 + big * 0.5);
        // Hollows are bluer than the tops, so that hills and bumps can be read from far away.
        white *= mix(vec3(0.82,0.88,0.95), vec3(1.03,1.025,1.015), clamp((vW.y - 11.5) * 0.16 + n1 * 0.25, 0.0, 1.0));

        // Many tyres have worn grey lines into the snow.
        float worn = smoothstep(0.35, 0.75, vMask.x + (big - 0.5) * 0.5) * 0.75;
        float wob = (fb(p * 0.07) - 0.5) * 2.6, ruts = 0.0;
        for (int i = 0; i < 3; i++) { float c = 0.9 + float(i) * 2.3; ruts = max(ruts, 1.0 - smoothstep(0.25, 0.7, abs(abs(vA + wob) - c))); }
        vec3 rolled = mix(vec3(0.56,0.62,0.69), vec3(0.70,0.745,0.79), n1) * (1.0 - ruts * 0.22);
        vec3 col = mix(white, rolled, worn);

        // Grey rock with snow on its ledges. Close to the glacier and in the crevasse it is blue ice instead.
        float hgt = 0.0, tone = 0.0; vec3 bend = vec3(0.0);
        float r = smoothstep(0.26, 0.40, steep + (n2 - 0.5) * 0.14);
        if (r + fwidth(r) > 0.0) tone = smoothstep(0.02, 0.72, dot(rockFace(rockColour(vW, up, hgt), vW, up, length(vViewPosition), bend), vec3(0.4, 0.4, 0.2)));
        float deep = smoothstep(12.6, 11.6, vW.y);
        float blue = max(smoothstep(-0.2, 0.3, vKind.y), deep);
        float layers = fb(vec2(vW.y * 2.4 + n1 * 2.0, (p.x + p.y) * 0.05));
        vec3 ice = mix(vec3(0.20,0.40,0.52), vec3(0.72,0.82,0.87), clamp(tone * 0.45 + layers * 0.6, 0.0, 1.0));
        ice *= mix(1.0, 0.16, smoothstep(12.0, 1.0, vW.y));
        col = mix(col, mix(mix(vec3(0.22,0.215,0.225), vec3(0.61,0.595,0.58), tone), ice, blue), r);

        // The lake is clear and dark, with white cracks deep inside it and a little snow that the wind has left.
        float lake = smoothstep(0.35, 0.65, vKind.x + (n1 - 0.5) * 0.35);
        float drift = 0.0;
        if (lake > 0.0) {
          vec2 crack = stones(p * 0.30 + (n1 - 0.5) * 0.8, stepFlat() * 0.30), fine = stones(p * 1.1 + 5.0, stepFlat() * 1.1);
          vec3 clear = mix(vec3(0.09,0.215,0.285), vec3(0.25,0.42,0.50), n1 * 0.6 + big * 0.4);
          clear = mix(mix(clear, vec3(0.70,0.80,0.84), 0.35 + 0.5 * n2), clear, smoothstep(0.0, 0.028, crack.x));
          clear = mix(clear * 1.18, clear, smoothstep(0.0, 0.035, fine.x));
          drift = smoothstep(0.56, 0.70, fb(p * vec2(0.10, 0.22) + 3.0, wider(stepFlat(), vec2(0.10, 0.22))));
          clear = mix(clear, white, drift * 0.8);
          col = mix(col, clear, lake);
        }

        // Arrows of paint in a chute point downhill.
        float chute = smoothstep(0.3, 0.7, vKind.y) * (1.0 - smoothstep(6.0, 9.0, abs(vKind.z)));
        vec3 slick = mix(vec3(0.33,0.52,0.62), vec3(0.65,0.78,0.83), n1 * 0.6 + n2 * 0.3);
        float dart = fract((p.x * -sign(p.y) - abs(vKind.z) * 0.9) / 20.0);
        dart = smoothstep(0.0, 0.015, dart) * (1.0 - smoothstep(0.13, 0.145, dart)) * (1.0 - smoothstep(4.6, 4.9, abs(vKind.z)));
        slick = mix(slick, vec3(0.72, 0.17, 0.13), dart * smoothstep(0.30, 0.42, n2) * 0.9);
        col = mix(col, slick, chute);
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.45));
        float gloss = max(lake * (1.0 - drift), chute);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.35, r * blue), 0.12, gloss);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        float close = 1.0 - smoothstep(70.0, 220.0, length(vViewPosition));
        vec3 wn = mix(vec3(dSnow.y, 0.0, dSnow.z) * 0.95, bend * mix(0.9, 0.4, blue), r) * close * (1.0 - gloss * 0.95);
        normal = normalize(normal + (viewMatrix * vec4(wn, 0.0)).xyz);
        normal = dent(-vViewPosition, normal, hgt, r * 0.4);`)
      // Light shines through the ice of the glacier.
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += ice * vec3(0.05, 0.12, 0.16) * r * blue;');
    wetness(s, 'gloss * 0.75');
    shadeWith(s);
  };
  return { mat, name: 'aKind', size: 4, data };
}

/** Black water far down in the crevasse, with floes and a mist over it. */
export function frostWater(track: Track): THREE.Mesh | null {
  const geo = lavaShape(track);
  if (!geo) return null;
  const mat = new THREE.MeshBasicMaterial();
  mat.customProgramCacheKey = () => 'frostwater';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uT: clock, uTile: { value: noiseTile() } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform float uT; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz; float n = texture2D(uTile, p / 40.0 + uT * 0.004).r, m = texture2D(uTile, p / 13.0 - uT * 0.007).r;
        diffuseColor.rgb = mix(vec3(0.004, 0.030, 0.060), vec3(0.03, 0.14, 0.21), n * 0.6 + m * 0.5);
        vec2 q = texture2D(uTile, p / 64.0 + vec2(uT * 0.0012, 0.0)).ga;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.62, 0.74), smoothstep(0.10, 0.13, q.x) * step(0.72, q.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.46, 0.60), smoothstep(0.50, 0.75, texture2D(uTile, p / 90.0 + uT * 0.006).r) * 0.45);`);
  };
  return new THREE.Mesh(geo, mat);
}

/** The places where the ice is thin. It is dark there, cracks in red, breaks into floes, and freezes over again. */
export function thinIce(arena: Arena): { add: THREE.Object3D[]; tick: (time: number) => void } {
  const holes = (arena.holes ?? []).map((h) => {
    const uniforms = { uT: clock, uTile: { value: noiseTile() }, uSize: { value: h.radius }, uState: { value: 0 }, uAt: { value: new THREE.Vector2(h.x, h.z) } };
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(h.radius + 1.5, 40).rotateX(-Math.PI / 2).translate(h.x, arena.flood - 0.62, h.z), new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
      vertexShader: 'varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      // From 0 to 1 it cracks, and from 1 to 2 it opens.
      fragmentShader: /* glsl */ `varying vec3 vW; uniform vec2 uAt; uniform float uT, uSize, uState; uniform sampler2D uTile;
        void main(){
          vec2 p = vW.xz - uAt; float n = texture2D(uTile, vW.xz / 15.0).r, wide = length(p) / uSize + (n - 0.5) * 0.16;
          float inside = 1.0 - smoothstep(0.93, 0.97, wide), warn = min(uState, 1.0), open = clamp(uState - 1.0, 0.0, 1.0);
          vec2 cell = texture2D(uTile, vW.xz / 26.0).ga;
          float crack = 1.0 - smoothstep(0.0, 0.025 + 0.05 * warn, cell.x);
          vec3 c = mix(vec3(0.010, 0.10, 0.17), vec3(0.03, 0.19, 0.28), n);
          float a = 0.62;
          float beat = 0.55 + 0.45 * sin(uT * 13.0);
          c = mix(c, mix(vec3(0.75, 0.92, 1.0), vec3(1.6, 0.10, 0.04), step(0.01, warn) * beat), crack);
          a = mix(a, 0.95, max(crack, warn * 0.6));
          c += vec3(1.0, 0.06, 0.02) * warn * (1.0 - open) * beat * 0.35 * smoothstep(0.75, 0.95, wide);
          // Open water, with floes that drift in it and a white edge of broken ice.
          vec2 q = texture2D(uTile, vW.xz / 34.0 + vec2(sin(uT * 0.3), cos(uT * 0.24)) * 0.012).ga;
          float ripple = texture2D(uTile, vW.xz / 9.0 + uT * 0.03).r;
          vec3 water = mix(vec3(0.002, 0.018, 0.035), vec3(0.02, 0.10, 0.15), ripple);
          water = mix(water, vec3(0.70, 0.86, 0.94), smoothstep(0.09, 0.13, q.x) * step(0.70, q.y));
          water = mix(water, vec3(0.90, 0.97, 1.0), smoothstep(0.86, 0.90, wide));
          c = mix(c, water, open); a = mix(a, 1.0, open);
          gl_FragColor = vec4(c, a * inside);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    mesh.renderOrder = 1;
    return { h, mesh, state: uniforms.uState };
  });
  return {
    add: holes.map((q) => q.mesh),
    tick: (time) => {
      for (const { h, state } of holes) {
        const now = tideAt(time, h.late);
        const want = now === 2 ? 2 : now === 1 ? Math.min(1, 0.3 + (tideAt(time - 1, h.late) === 1 ? 0.4 : 0) + (tideAt(time - 2, h.late) === 1 ? 0.3 : 0)) : 0;
        // It breaks within a moment, and needs longer to freeze.
        state.value = want > state.value ? Math.min(want, state.value + 0.12) : Math.max(want, state.value - 0.02);
      }
    },
  };
}
