import * as THREE from 'three';
import { underCliff, type Cliff } from '../sim/cliffs';
import type { Prop } from '../sim/props';
import { nearestOf } from '../sim/nearest';
import { WATER_Y, type Track, type World } from '../sim/track';
import type { Mirror } from './mirror';
import { noiseTile, type Shade, SUN_DIR } from './rock';

/** The height of the ground as a picture, so that shaders can tell how deep the water is and where the ground starts. */
export function groundPicture(track: Track): THREE.DataTexture {
  const [w, h] = [track.world.nx + 1, track.world.nz + 1];
  const half = new Uint16Array(w * h);
  for (let ix = 0; ix < w; ix++) for (let iz = 0; iz < h; iz++) half[iz * w + ix] = THREE.DataUtils.toHalfFloat(track.heights[ix * h + iz]);
  const t = new THREE.DataTexture(half, w, h, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Reads the ground height. The picture has one more point than it has squares, so its edges are half a point in. */
export const groundGlsl = (world: World): string => /* glsl */ `
uniform sampler2D uGround;
float groundAt(vec2 p){ return texture2D(uGround, ((p + vec2(${world.halfX.toFixed(1)}, ${world.halfZ.toFixed(1)})) / ${world.cell.toFixed(1)} + 0.5) / vec2(${(world.nx + 1).toFixed(1)}, ${(world.nz + 1).toFixed(1)})).r; }
`;

/** For every metre of river: which way it flows, how much it foams against rocks, and how much sun it gets. */
function riverPicture(track: Track, cliffs: Cliff[], props: Prop[], shade: Shade, stream: { x: number; z: number }[], foot?: { x: number; z: number }): THREE.DataTexture {
  const [w, h] = [track.world.halfX * 2, track.world.halfZ * 2];
  const out = new Uint16Array(w * h * 4);
  const put = THREE.DataUtils.toHalfFloat;
  const wet = (c: { x: number; z: number }, r: number): boolean => {
    for (let a = 0; a < 6.2; a += 0.8) if (track.heightAt(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r) < WATER_Y) return true;
    return false;
  };
  const stacks = cliffs.filter((c) => c.y < WATER_Y + 1 && wet(c, Math.max(c.sx, c.sz)));
  const rocks = props.filter((p) => p.kind === 'rock' && p.y < WATER_Y + 1 && p.y + p.scale * 0.6 > WATER_Y && wet(p, p.scale));
  // Water stands still on a map that has no river.
  const pts = stream.length ? stream : [{ x: 1e6, z: 0 }];
  const nearest = nearestOf(pts.map((p) => [p.x, p.z]));
  const pool = foot ?? pts[0];
  for (let i = 0; i < w; i++) {
    for (let j = 0; j < h; j++) {
      const [x, z] = [i + 0.5 - track.world.halfX, j + 0.5 - track.world.halfZ];
      if (track.heightAt(x, z) > WATER_Y + 1.5) continue;
      const at = nearest(x, z);
      const best = (pts[at].x - x) ** 2 + (pts[at].z - z) ** 2;
      const [a, b] = [pts[Math.max(0, at - 2)], pts[Math.min(pts.length - 1, at + 2)]];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      // The middle of the river is faster than its edges.
      const speed = 2.4 / (1 + best / 120);
      let foam = 0;
      for (const c of stacks) for (const [m, f] of [[2.2, 0.3], [1.4, 0.65], [0.6, 1]]) if (f > foam && underCliff(c, x, z, m)) foam = f;
      for (const p of rocks) foam = Math.max(foam, 1 - Math.max(0, Math.hypot(p.x - x, p.z - z) - p.scale * 0.9) / 1.8);
      // The pool below the waterfall is white.
      foam = Math.max(foam, 1.1 - Math.hypot(x - pool.x, z - pool.z) / 24);
      const k = (j * w + i) * 4;
      out[k] = put(((b.x - a.x) / l) * speed);
      out[k + 1] = put(((b.z - a.z) / l) * speed);
      out[k + 2] = put(foam);
      out[k + 3] = put(shade.sun(x, WATER_Y, z, 1.5));
    }
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** The colours of the water: where it is shallow and deep, the sky near the horizon and above, and the land that it mirrors. */
export interface Tint { shallow: string; deep: string; low: string; high: string; land: [string, string] }
const BLUE: Tint = { shallow: '0.10, 0.68, 0.70', deep: '0.01, 0.30, 0.60', low: '0.60, 0.82, 0.95', high: '0.08, 0.38, 0.86', land: ['0.16, 0.40, 0.20', '0.55, 0.30, 0.18'] };

/** Bright blue water that runs down the river, foams at its banks and around rocks, and mirrors the canyon. */
export function buildWater(track: Track, cliffs: Cliff[], props: Prop[], shade: Shade, ground: THREE.Texture, tint = BLUE, foot?: { x: number; z: number }, stream: { x: number; z: number }[] = track.river): { mesh: THREE.Mesh; stream: { x: number; z: number }[]; reflect: (m: Mirror) => void; tick: (t: number) => void } {
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    uT: { value: 0 }, uGround: { value: ground }, uRiver: { value: riverPicture(track, cliffs, props, shade, stream, foot) },
    uTile: { value: noiseTile() }, uSun: { value: SUN_DIR },
    uMirror: { value: null } as THREE.IUniform, uMirrorAt: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, fog: true, depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uT; uniform sampler2D uTile, uRiver, uMirror; uniform mat4 uMirrorAt; uniform float uMirrorOn; uniform vec3 uSun; varying vec3 vW;
      #include <common>
      #include <fog_pars_fragment>
      ${groundGlsl(track.world)}
      float wave(vec2 p){ return texture2D(uTile, p * 0.024).r + 0.32 * texture2D(uTile, p * 0.083 + 0.4).r; }
      vec3 swell(vec2 p){ const float e = 0.22; float a = wave(p); return vec3(a - wave(p + vec2(e, 0.0)), a - wave(p + vec2(0.0, e)), a); }
      float lace(vec2 p){ return texture2D(uTile, p * 0.045).g * 0.6 + texture2D(uTile, p * 0.11 + 0.3).g * 0.4; }
      void main(){
        vec2 p = vW.xz;
        float ground = groundAt(p);
        float depth = ${WATER_Y.toFixed(1)} - ground;
        if (depth < -0.12) discard;
        vec4 river = texture2D(uRiver, (p + vec2(${track.world.halfX.toFixed(1)}, ${track.world.halfZ.toFixed(1)})) / vec2(${(track.world.halfX * 2).toFixed(1)}, ${(track.world.halfZ * 2).toFixed(1)}));
        // The pattern is carried along by the river. Two copies take turns, so that neither gets stretched for long.
        float turn = uT * 0.32 + texture2D(uTile, p * 0.006).r;
        float t1 = fract(turn), t2 = fract(turn + 0.5), k = abs(t1 * 2.0 - 1.0);
        vec2 p1 = p - river.xy * (t1 - 0.5) * 3.1, p2 = p - river.xy * (t2 - 0.5) * 3.1 + 17.3;
        vec3 s = mix(swell(p1), swell(p2), k);
        float far = length(cameraPosition - vW);
        vec3 n = normalize(vec3(s.x, 0.10 + far * 0.0011, s.y));
        vec3 v = normalize(cameraPosition - vW);

        // The bed shows through where it is shallow, with moving lines of light on it.
        float deep = smoothstep(0.05, 1.45, depth);
        vec3 col = mix(vec3(${tint.shallow}), vec3(${tint.deep}), deep);
        col *= 0.86 + 0.3 * smoothstep(0.35, 0.95, s.z);
        float net = min(texture2D(uTile, p1 * 0.05 + s.xy).g, texture2D(uTile, p2 * 0.043 - s.xy).g);
        float light = (1.0 - smoothstep(0.02, 0.17, net)) * smoothstep(0.0, 0.25, depth) * (1.0 - smoothstep(0.5, 1.5, depth)) * river.a * (1.0 - smoothstep(25.0, 70.0, far));
        col += vec3(0.42, 0.50, 0.36) * light;
        col *= 0.62 + 0.38 * river.a;

        // The mirror image: sky, or the land when something tall is in the way.
        vec3 r = reflect(-v, n); r.y = max(r.y, 0.03);
        vec3 sky = mix(vec3(${tint.low}), vec3(${tint.high}), smoothstep(0.0, 0.6, r.y));
        // The land is mirrored more calmly than the sky, or it breaks up into spots.
        vec3 q = reflect(-v, normalize(vec3(n.x * 0.35, n.y, n.z * 0.35))); q.y = max(q.y, 0.02);
        vec2 out2 = normalize(q.xz); float up = q.y / length(q.xz);
        float hit = 0.0, top = 0.0;
        for (int i = 0; i < 4; i++) { float d = 7.0 * pow(2.0, float(i)); float h = groundAt(p + out2 * d) - ${WATER_Y.toFixed(1)};
          float c = smoothstep(-0.10, 0.10, h / d - up); hit = max(hit, c); top = max(top, h * c); }
        vec3 land = mix(vec3(${tint.land[0]}), vec3(${tint.land[1]}), smoothstep(4.0, 12.0, top)) * (0.8 + 0.5 * s.z);
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
        vec3 seen = mix(sky, land, hit);
        // On a fast machine there is a true picture of the land upside down, and the waves push it about.
        vec4 m = uMirrorAt * vec4(vW, 1.0);
        vec2 at = m.xy / m.w + n.xz * vec2(0.022, 0.05) * smoothstep(0.0, 12.0, far) / (1.0 + far * 0.012);
        seen = mix(seen, min(texture2D(uMirror, clamp(at, 0.002, 0.998)).rgb, vec3(1.6)), uMirrorOn);
        col = mix(col, seen, mix(fres * 0.7, min(0.7, 0.06 + fres * 0.9), uMirrorOn));
        col += vec3(1.0, 0.95, 0.82) * pow(max(dot(r, uSun), 0.0), 220.0) * 2.2 * river.a;

        // Foam laps at the banks, gathers around rocks and runs in streaks down the middle.
        float bubbles = 1.0 - mix(lace(p1), lace(p2), k) * 1.5;
        float lap = sin(uT * 1.3 + texture2D(uTile, p * 0.013).r * 14.0) * 0.05;
        float much = max(0.82 * (1.0 - smoothstep(-0.02, 0.32, depth + lap)), river.b * (0.78 + lap * 3.0));
        vec2 along = normalize(river.xy + 1e-4) * 0.9;
        float streak = (texture2D(uTile, p1 * 0.05).b + texture2D(uTile, (p1 + along) * 0.05).b + texture2D(uTile, (p1 - along) * 0.05).b) / 3.0;
        much = max(much, smoothstep(0.60, 0.80, streak) * 0.62 * smoothstep(0.7, 2.0, length(river.xy)) * (1.0 - k * 0.6));
        float foam = smoothstep(1.0 - much, 1.22 - much, bubbles + 0.12);
        col = mix(col, vec3(0.93, 0.99, 1.0) * (0.66 + 0.34 * river.a), foam * 0.93);
        float clear = mix(0.42, 0.95, deep);
        gl_FragColor = vec4(col, max(max(clear, fres), foam * 0.93) * smoothstep(-0.12, 0.03, depth + lap * 0.5));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(track.world.halfX * 2, track.world.halfZ * 2).rotateX(-Math.PI / 2), mat);
  mesh.position.y = WATER_Y;
  mesh.renderOrder = 1;
  mesh.userData.own = [uniforms.uRiver.value];
  return { mesh, stream, reflect: (m) => void Object.assign(uniforms, m.uniforms), tick: (t) => (uniforms.uT.value = t) };
}
