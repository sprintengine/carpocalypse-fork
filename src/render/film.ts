import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { SUN_DIR } from './rock';
import { DAMP } from './dome';
import type { Look } from './level';
import { LAMPS, type Lamps } from './fx';
import type { Air } from './stage';
import type { Sun } from './sun';

/*
 * What a camera adds to the picture. Only computers load this file.
 *
 * Every material leaves a hint for these passes in the alpha of its pixels: below one is how wet the ground is there, and
 * MOVING marks vehicles, because the motion of the camera says nothing about how fast those go past.
 */
const MOVING = 4;
/** What smooths the edges of the finished picture. The last one puts many frames together. */
const [FXAA, SMAA, TAA] = [1, 2, 3];
/** Where in a pixel each frame looks, when the frames are put together. */
const SPOTS = Array.from({ length: 8 }, (_, i) => [2, 3].map((base) => {
  let [at, part] = [0, 1];
  for (let n = i + 1; n > 0; n = Math.floor(n / base)) at += (part /= base) * (n % base);
  return at - 0.5;
}));
/** How a bright light fits on the screen. */
const CURVES = ['Neutral', 'ACESFilmic', 'AgX', 'Reinhard'];
const PLAIN = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** Turns the depth of a pixel into its place, as seen from the camera. */
const PLACE = /* glsl */ `
  uniform sampler2D uDepth; uniform mat4 uBack, uProj; uniform vec2 uPx;
  vec3 place(vec2 uv){
    // The depth is that of the middle of a pixel, so the place has to be as well.
    uv = (floor(uv / uPx) + 0.5) * uPx;
    vec4 p = uBack * vec4(vec3(uv, texture2D(uDepth, uv).r) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
  // Another dice in every frame, when the frames are put together afterwards.
  uniform float uRoll;
  float grain(vec2 p){ return fract(52.9829189 * fract(dot(p + uRoll, vec2(0.06711056, 0.00583715)))); }
`;

/** Fine noise that changes in every frame. A little of it also hides the steps between the shades of a smooth sky. */
const NOISE = /* glsl */ `
  float noise(float t){
    vec3 k = fract(vec3(gl_FragCoord.xyx + fract(t * 7.13) * 311.0) * 0.1031);
    k += dot(k, k.yzx + 33.33);
    return fract((k.x + k.y) * k.z) - 0.5;
  }
`;

/**
 * Makes a small picture larger without making it soft: it finds which way every edge goes, and blends along it. This is the first
 * version of FidelityFX Super Resolution (EASU). Copyright (c) 2021 Advanced Micro Devices, Inc., MIT license.
 */
const LARGER = /* glsl */ `
  float bright(vec3 c){ return c.g + 0.5 * (c.r + c.b); }
  void slope(inout vec2 dir, inout float len, float w, float a, float b, float c, float d, float e){
    vec2 way = vec2(d - b, e - a);
    vec2 most = max(max(abs(vec2(d, e) - c), abs(c - vec2(b, a))), 1e-5), l = clamp(abs(way) / most, 0.0, 1.0);
    dir += way * w;
    len += dot(l, l) * w;
  }
  void tap(inout vec4 sum, vec2 off, vec2 dir, vec2 len, float lobe, float ends, vec3 c){
    vec2 v = vec2(dot(off, dir), dot(off, vec2(-dir.y, dir.x))) * len;
    float d = min(dot(v, v), ends), b = 0.4 * d - 1.0, a = lobe * d - 1.0;
    sum += vec4(c, 1.0) * (1.5625 * b * b - 0.5625) * a * a;
  }
  vec3 larger(sampler2D map, vec2 uv, vec2 px){
    vec2 p = uv / px - 0.5, at = floor(p);
    p -= at;
    #define SPOT(x, y) texture2D(map, (at + vec2(x, y) + 0.5) * px).rgb
    vec3 b = SPOT(0.0, -1.0), c = SPOT(1.0, -1.0), e = SPOT(-1.0, 0.0), f = SPOT(0.0, 0.0), g = SPOT(1.0, 0.0), h = SPOT(2.0, 0.0);
    vec3 i = SPOT(-1.0, 1.0), j = SPOT(0.0, 1.0), k = SPOT(1.0, 1.0), l = SPOT(2.0, 1.0), n = SPOT(0.0, 2.0), o = SPOT(1.0, 2.0);
    float lb = bright(b), lc = bright(c), le = bright(e), lf = bright(f), lg = bright(g), lh = bright(h), li = bright(i), lj = bright(j), lk = bright(k), ll = bright(l), ln = bright(n), lo = bright(o);
    vec2 dir = vec2(0.0);
    float len = 0.0;
    slope(dir, len, (1.0 - p.x) * (1.0 - p.y), lb, le, lf, lg, lj);
    slope(dir, len, p.x * (1.0 - p.y), lc, lf, lg, lh, lk);
    slope(dir, len, (1.0 - p.x) * p.y, lf, li, lj, lk, ln);
    slope(dir, len, p.x * p.y, lg, lj, lk, ll, lo);
    dir = dot(dir, dir) < 1.0 / 32768.0 ? vec2(1.0, 0.0) : normalize(dir);
    len *= 0.5;
    len *= len;
    vec2 far = vec2(1.0 + (1.0 / max(abs(dir.x), abs(dir.y)) - 1.0) * len, 1.0 - 0.5 * len);
    float lobe = 0.5 - 0.29 * len, ends = 1.0 / lobe;
    vec4 sum = vec4(0.0);
    #define TAP(x, y, c) tap(sum, vec2(x, y) - p, dir, far, lobe, ends, c);
    TAP(0.0, -1.0, b) TAP(1.0, -1.0, c) TAP(-1.0, 0.0, e) TAP(0.0, 0.0, f) TAP(1.0, 0.0, g) TAP(2.0, 0.0, h)
    TAP(-1.0, 1.0, i) TAP(0.0, 1.0, j) TAP(1.0, 1.0, k) TAP(2.0, 1.0, l) TAP(0.0, 2.0, n) TAP(1.0, 2.0, o)
    return clamp(sum.rgb / sum.a, min(min(f, g), min(j, k)), max(max(f, g), max(j, k)));
  }
`;

const PLANE = new THREE.PlaneGeometry(2, 2);
// What draws them has no normals either, and that alone would make other shaders.
PLANE.deleteAttribute('normal');
const EYE = new THREE.OrthographicCamera();
/** Whether something still happens to the picture after its colours are done. */
const isLater = (look: Look, small: boolean): boolean => small || look.filter === FXAA || look.filter === SMAA;

export class Film {
  private readonly shot: THREE.WebGLRenderTarget;
  /** Light that comes from other parts of the picture, and in the alpha how open each corner is to the sky. */
  private readonly glance: THREE.WebGLRenderTarget;
  private readonly soft: THREE.WebGLRenderTarget;
  private readonly mixed: THREE.WebGLRenderTarget;
  /** The frames before, put together. The newest one is first. */
  private readonly past: THREE.WebGLRenderTarget[];
  /** The finished picture, when its edges still have to be smoothed. */
  private readonly graded: THREE.WebGLRenderTarget;
  private readonly edged: THREE.WebGLRenderTarget;
  private readonly bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.5, 0.92);
  private readonly quad = new FullScreenQuad();
  private readonly trace: THREE.ShaderMaterial;
  private readonly smooth: THREE.ShaderMaterial;
  private readonly mix: THREE.ShaderMaterial;
  private readonly settle: THREE.ShaderMaterial;
  private readonly copy: THREE.ShaderMaterial;
  private readonly print: THREE.ShaderMaterial;
  private readonly fxaa: THREE.ShaderMaterial;
  /** This one is loaded when somebody picks it. */
  private smaa: SMAAPass | null = null;
  private readonly finish: THREE.ShaderMaterial;
  private readonly before = new THREE.Matrix4();
  private readonly now = new THREE.Matrix4();
  private readonly sun = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly place = new THREE.Vector3();
  private readonly was = new THREE.Color();
  private readonly lamps = Array.from({ length: LAMPS }, () => new THREE.Vector4());
  private readonly lens = [new THREE.Matrix4(), new THREE.Matrix4()];
  private clock = 0;
  private frames = 0;
  /** How many of them are put together so far. */
  private together = 0;
  private fresh = true;

  private look!: Look;
  /** How the sunlight in the air is drawn, which is not always what the player picked. */
  private beams = 0;
  private wide = 1;
  private high = 1;
  /** Whether the screen has more pixels than the picture. */
  private small = false;
  /** What the graphics card is still making the shaders for. */
  private wanted: { look: Look; small: boolean } | null = null;
  /** What only helped with that. Its shaders must stay until the next picture has taken them over. */
  private readonly spare: THREE.Material[] = [];

  /** `sun` has the pictures of the shadows, which show where its light passes through the air. */
  constructor(private readonly renderer: THREE.WebGLRenderer, look: Look, private readonly light: Sun) {
    const plain = { type: THREE.HalfFloatType, depthBuffer: false };
    this.shot = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: look.smooth, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
    [this.glance, this.soft, this.mixed, this.graded, this.edged, ...this.past] = Array.from({ length: 7 }, () => new THREE.WebGLRenderTarget(1, 1, plain));
    const shared = { uDepth: { value: this.shot.depthTexture }, uBack: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() }, uRoll: { value: 0 } };
    const make = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({ uniforms: { ...shared, ...uniforms }, vertexShader: PLAIN, fragmentShader, depthTest: false, depthWrite: false });

    this.trace = make({ uShot: { value: this.shot.texture }, uSun: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uShaft: { value: new THREE.Color() }, uSunAt: { value: new THREE.Vector3() }, uNear: { value: null }, uFar: { value: null }, uLamps: { value: null }, uTints: { value: null }, uNearAt: { value: new THREE.Matrix4() }, uFarAt: { value: new THREE.Matrix4() } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D uShot; uniform vec3 uSun, uUp, uShaft; ${PLACE}
      #ifdef LAMPS
      uniform vec4 uLamps[LAMPS]; uniform vec3 uTints[LAMPS];
      #endif
      vec3 facing(vec2 uv, vec3 p, vec2 d){
        // On each side, the neighbour that lies closest in depth belongs to the same surface.
        vec3 l = p - place(uv - vec2(d.x, 0.0)), r = place(uv + vec2(d.x, 0.0)) - p, b = p - place(uv - vec2(0.0, d.y)), t = place(uv + vec2(0.0, d.y)) - p;
        return normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
      }
      #if BEAMS == 2
      uniform mat4 uNearAt, uFarAt; uniform vec3 uSunAt;
      #ifdef SOFT
      uniform highp sampler2D uNear, uFar;
      #define LIT(map, c) step(c.z, textureLod(map, c.xy, 0.0).r)
      #else
      uniform highp sampler2DShadow uNear, uFar;
      #define LIT(map, c) textureLod(map, c, 0.0)
      #endif
      // Whether the sun reaches a place in the air. Nobody knows that outside of the pictures of the shadows.
      float sunny(vec3 p){
        vec3 c = (uNearAt * vec4(p, 1.0)).xyz, e = abs(c - 0.5);
        if (max(e.x, max(e.y, e.z)) < 0.5) return LIT(uNear, c);
        #ifdef DISTANT
        c = (uFarAt * vec4(p, 1.0)).xyz; e = abs(c - 0.5);
        if (max(e.x, max(e.y, e.z)) < 0.5) return LIT(uFar, c);
        #endif
        return 1.0;
      }
      #endif
      void main(){
        vec4 here = texture2D(uShot, vUv);
        float raw = texture2D(uDepth, vUv).r;
        float dice = grain(gl_FragCoord.xy);
        vec3 light = vec3(0.0);
        float open = 1.0;
        if (raw < 0.99999) {
          // This picture is half as big, so the middle of its pixels lies on the line between two pixels of the depth. A rounding
          // error would then take a pixel for its own neighbour in some columns, and those would show as stripes.
          vec2 mid = (floor(vUv / uPx - 0.25) + 0.5) * uPx;
          vec3 p = place(mid);
          float away = -p.z;
          vec3 n = facing(mid, p, uPx);
          #ifdef TAPS
          const float R = SHADE_REACH;
          float reach = min(R * uProj[1][1] * 0.5 / away, 0.22);
          if (away < 160.0 && reach > uPx.y * 2.0) {
            float sum = 0.0;
            for (int i = 0; i < TAPS; i++) {
              float a = (float(i) + 0.5) / float(TAPS), turn = (a * 7.0 + dice) * 6.2831853;
              vec3 v = place(mid + vec2(cos(turn) * uProj[0][0] / uProj[1][1], sin(turn)) * a * reach) - p;
              float d = length(v);
              sum += max(dot(v, n) / (d + 0.02) - 0.10 - 0.02 * away / (1.0 + d * 20.0), 0.0) * smoothstep(R, R * 0.25, d);
            }
            open = 1.0 - min(sum * 4.0 * SHADE / float(TAPS), 0.82);
            open = mix(open, 1.0, smoothstep(90.0, 160.0, away));
          }
          #endif
          // How much of the light a surface throws back is not known, so its own colour has to say that.
          vec3 own = here.rgb / (max(here.r, max(here.g, here.b)) + 0.12);
          #ifdef LAMPS
          // Explosions and flames light up whatever is turned towards them.
          vec3 lit = here.rgb / (max(here.r, max(here.g, here.b)) + 0.45);
          for (int i = 0; i < LAMPS; i++) {
            if (uLamps[i].w <= 0.0) break;
            vec3 to = uLamps[i].xyz - p;
            float d = dot(to, to);
            light += lit * uTints[i] * uLamps[i].w * (0.15 + 0.85 * max(dot(n, to) / sqrt(d + 0.01), 0.0)) / (2.0 + d);
          }
          #endif
          #ifdef BOUNCE
          // Light that has hit something nearby goes on from there and takes its colour along. Each step looks further away.
          float around = min(FAR_LIGHT * uProj[1][1] * 0.5 / away, 0.35);
          if (around > uPx.y * 3.0) {
            vec3 sum = vec3(0.0);
            for (int i = 0; i < BOUNCE; i++) {
              float a = (float(i) + 0.5) / float(BOUNCE), turn = (a * 5.0 + dice) * 6.2831853;
              vec2 at = mid + vec2(cos(turn) * uProj[0][0] / uProj[1][1], sin(turn)) * a * around;
              if (any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) continue;
              vec3 v = place(at) - p;
              float d = length(v);
              sum += min(texture2D(uShot, at).rgb, 2.5) * max(dot(v, n) / (d + 0.05) - 0.08, 0.0) * smoothstep(FAR_LIGHT, 1.0, d);
            }
            light += sum / float(BOUNCE) * own * 1.6 * BOUNCED;
          }
          #endif
          #ifdef PUDDLES
          float wet = 1.0 - here.a;
          if (wet > 0.03) {
            // The ground is made of flat pieces, so look further around for its slope, and trust the vertical more.
            vec2 wide = max(uPx, vec2(uProj[0][0], uProj[1][1]) * 0.35 / away);
            vec3 m = normalize(facing(mid, p, wide) + uUp * 1.5);
            vec3 look = normalize(p);
            vec3 rough = vec3(grain(gl_FragCoord.xy + 7.0), grain(gl_FragCoord.yx + 31.0), grain(gl_FragCoord.xy + 59.0)) - 0.5;
            vec3 ray = reflect(look, normalize(m + rough * (0.05 + 0.13 * (1.0 - wet))));
            float t = 0.25 * (0.6 + dice), was = 0.0;
            for (int i = 0; i < PUDDLES; i++) {
              vec3 q = p + ray * t;
              vec4 c = uProj * vec4(q, 1.0);
              vec2 at = c.xy / c.w * 0.5 + 0.5;
              if (c.w <= 0.0 || any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) break;
              float gap = place(at).z - q.z;
              if (gap > 0.0 && gap < 0.4 + (t - was) * 1.6) {
                float lo = was, hi = t;
                for (int j = 0; j < 5; j++) {
                  float mid = (lo + hi) * 0.5;
                  vec4 k = uProj * vec4(p + ray * mid, 1.0);
                  vec2 u = k.xy / k.w * 0.5 + 0.5;
                  if (place(u).z > (p + ray * mid).z) { hi = mid; at = u; } else lo = mid;
                }
                if (texture2D(uDepth, at).r > 0.99999) break;
                vec2 side = smoothstep(0.0, 0.12, at) * smoothstep(1.0, 0.88, at);
                float grazing = 0.08 + 0.92 * pow(1.0 - max(dot(-look, m), 0.0), 3.0);
                light += min(texture2D(uShot, at).rgb, 3.0) * wet * grazing * side.x * side.y;
                break;
              }
              was = t;
              t *= PUDDLE_STEP;
            }
          }
          #endif
        }
        #if BEAMS == 2
        {
          // Goes along the view through the dusty air, and counts how much of it is in the sun.
          vec3 end = place(vUv);
          float whole = length(end), far = min(whole, REACH), sum = 0.0;
          vec3 way = end / whole;
          for (int i = 0; i < BEAM_STEPS; i++) sum += sunny(way * far * (float(i) + dice) / float(BEAM_STEPS));
          float toward = max(dot(way, uSunAt), 0.0);
          sum /= float(BEAM_STEPS);
          // Where nothing casts a shadow there is no beam to see, only haze, and too much of that would wash out the land.
          sum *= mix(0.4, 1.0, min(1.0, 4.0 * sum * (1.0 - sum) + 2.0 * (1.0 - sum)));
          light += BEAM * uShaft * uSun.z * sum * (1.0 - exp(-far * 0.006)) * (0.03 + 0.32 * toward * toward + 0.75 * pow(toward, 10.0));
        }
        #elif BEAMS == 1
        // The sun shines past the edges of things, through dust in the air.
        if (uSun.z > 0.0) {
          vec2 step1 = (uSun.xy - vUv) / 20.0;
          float sum = 0.0;
          for (int i = 0; i < 20; i++) {
            vec2 at = vUv + step1 * (float(i) + dice);
            if (all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0)))) sum += step(0.99999, texture2D(uDepth, at).r) * (1.0 - float(i) / 26.0);
          }
          light += BEAM * uShaft * uSun.z * sum / 20.0 * exp(-length((uSun.xy - vUv) * vec2(uPx.y / uPx.x, 1.0)) * 2.2);
        }
        #endif
        gl_FragColor = vec4(light, open);
      }`);

    this.smooth = make({ uIn: { value: null }, uStep: { value: new THREE.Vector2() } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D uIn; uniform vec2 uStep; ${PLACE}
      void main(){
        float z = place(vUv).z;
        vec4 sum = texture2D(uIn, vUv);
        float all = 1.0;
        for (int i = -3; i <= 3; i++) {
          if (i == 0) continue;
          vec2 at = vUv + uStep * float(i);
          float w = exp(-float(i * i) * 0.16) * max(0.0, 1.0 - abs(place(at).z - z) / (0.12 - z * 0.03));
          sum += texture2D(uIn, at) * w;
          all += w;
        }
        gl_FragColor = sum / all;
      }`);

    this.mix = make({ uShot: { value: this.shot.texture }, uGlance: { value: this.glance.texture }, uBefore: { value: new THREE.Matrix4() }, uShift: { value: new THREE.Vector2() }, uFocus: { value: 0 }, uHeat: { value: 0 }, uT: { value: 0 }, uShutter: { value: 0 } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D uShot, uGlance; uniform mat4 uBefore; uniform vec2 uShift; uniform float uFocus, uHeat, uT, uShutter; ${PLACE}
      vec3 lit(vec2 uv){
        vec4 c = texture2D(uShot, uv), g = texture2D(uGlance, uv);
        // Corners get darker, but lamps and lava do not.
        return c.rgb * mix(g.a, 1.0, smoothstep(0.7, 2.0, max(c.r, max(c.g, c.b)))) + g.rgb;
      }
      void main(){
        vec2 uv = vUv;
        vec3 p = place(uv);
        #ifdef HEAT
        // Hot air above lava bends the light from whatever is behind it.
        if (uHeat > 0.0) {
          float much = uHeat * smoothstep(40.0, 260.0, -p.z);
          vec2 wave = vec2(sin(uv.y * 190.0 - uT * 5.0 + sin(uv.x * 60.0 + uT * 1.7) * 2.0), sin(uv.x * 150.0 + uT * 3.1 + sin(uv.y * 90.0 - uT * 2.3) * 2.0));
          uv += wave * much * 0.0011 * HEAT;
        }
        #endif
        vec3 c = lit(uv);
        float dice = grain(gl_FragCoord.xy);
        float kind = texture2D(uShot, uv).a;
        #ifdef STREAKS
        // The land streaks past while the shutter is open.
        vec4 was = uBefore * vec4(p, 1.0);
        vec2 move = (uv - uShift - (was.xy / was.w * 0.5 + 0.5)) * uShutter;
        float far = length(move);
        move *= min(1.0, 0.035 * max(1.0, STREAKS) / max(far, 1e-5));
        if (uFocus > 0.0 || kind > 1.5) far = 0.0;
        #else
        const float far = 0.0;
        #endif
        #ifdef BLUR
        // In the garage, what is far behind the vehicle is out of focus. On the road that is the distance, if anything.
        float sharp = uFocus > 0.0 ? uFocus * 1.3 : 45.0;
        float wide = uFocus > 0.0 ? smoothstep(uFocus * 1.35, uFocus * 5.0, -p.z) * 0.0085 : smoothstep(60.0, 420.0, -p.z) * ROAD_BLUR;
        if (wide > max(0.0004, far * 0.5)) {
          float all = 1.0;
          for (int i = 0; i < 28; i++) {
            float a = sqrt((float(i) + 0.5) / 28.0), turn = float(i) * 2.39996 + dice * 6.28;
            vec2 at = uv + vec2(cos(turn) * uPx.x / uPx.y, sin(turn)) * a * wide;
            float w = step(sharp, -place(at).z);
            vec3 s = lit(at);
            // Bright spots stay bright and turn into discs.
            w *= 1.0 + min(max(s.r, max(s.g, s.b)), 6.0);
            c += s * w; all += w;
          }
          c /= all;
        }
        #else
        const float wide = 0.0;
        #endif
        #ifdef STREAKS
        if (far > uPx.y && wide <= max(0.0004, far * 0.5)) {
          float all = 1.0;
          for (int i = 0; i < 9; i++) {
            vec2 at = uv + move * ((float(i) + dice) / 9.0 - 0.5);
            float w = 1.0 - step(1.5, texture2D(uShot, at).a);
            c += lit(at) * w; all += w;
          }
          c /= all;
        }
        #endif
        gl_FragColor = vec4(c, 1.0);
      }`);

    this.settle = make({ uIn: { value: this.mixed.texture }, uShot: { value: this.shot.texture }, uPast: { value: null }, uBefore: this.mix.uniforms.uBefore, uShift: this.mix.uniforms.uShift, uFresh: { value: 1 } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D uIn, uShot, uPast; uniform mat4 uBefore; uniform vec2 uShift; uniform float uFresh; ${PLACE}
      // Bright spots would win over everything around them, so they are squeezed first. Light and colour are kept apart.
      vec3 squeeze(vec3 c){ c /= 1.0 + max(c.r, max(c.g, c.b)); return vec3(dot(c, vec3(0.25, 0.5, 0.25)), c.r - c.b, c.g - (c.r + c.b) * 0.5); }
      vec3 loosen(vec3 c){ float s = c.x - c.z * 0.5; c = vec3(s + c.y * 0.5, c.x + c.z * 0.5, s - c.y * 0.5); return max(c / max(1.0 - max(c.r, max(c.g, c.b)), 0.004), 0.0); }
      // Reads the frames before between their pixels, without making them softer every time.
      vec3 past(vec2 uv){
        vec2 p = uv / uPx, mid = floor(p - 0.5) + 0.5, f = p - mid;
        vec2 a = f * (-0.5 + f * (1.0 - 0.5 * f)), b = 1.0 + f * f * (-2.5 + 1.5 * f), c = f * (0.5 + f * (2.0 - 1.5 * f)), d = f * f * (-0.5 + 0.5 * f);
        vec2 e = b + c, l = (mid - 1.0) * uPx, m = (mid + c / e) * uPx, r = (mid + 2.0) * uPx;
        vec4 s = vec4(texture2D(uPast, m).rgb, 1.0) * e.x * e.y + vec4(texture2D(uPast, vec2(l.x, m.y)).rgb, 1.0) * a.x * e.y + vec4(texture2D(uPast, vec2(r.x, m.y)).rgb, 1.0) * d.x * e.y
          + vec4(texture2D(uPast, vec2(m.x, l.y)).rgb, 1.0) * e.x * a.y + vec4(texture2D(uPast, vec2(m.x, r.y)).rgb, 1.0) * e.x * d.y;
        return max(s.rgb / s.a, 0.0);
      }
      void main(){
        // This frame looks at another spot of every pixel than the one before. What lies nearest says how this place has moved.
        vec3 sum = vec3(0.0), mean = vec3(0.0), square = vec3(0.0);
        vec2 off = uShift / uPx, front = vUv;
        float all = 0.0, near = 2.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 o = vec2(float(x), float(y)), at = vUv + o * uPx;
          vec3 c = squeeze(texture2D(uIn, at).rgb);
          float w = exp(-2.3 * dot(o - off, o - off)), z = texture2D(uDepth, at).r;
          sum += c * w; all += w; mean += c; square += c * c;
          if (z < near) { near = z; front = at; }
        }
        vec3 now = sum / all;
        mean /= 9.0;
        vec3 wide = sqrt(max(square / 9.0 - mean * mean, 0.0)) * 1.1 + 0.002;
        vec4 was = uBefore * vec4(place(front), 1.0);
        vec2 move = front - uShift - (was.xy / was.w * 0.5 + 0.5);
        // Nobody knows how a vehicle moves, but the camera follows the one that people look at.
        // Names go along with it, and have to stay easy to read.
        float kind = max(texture2D(uShot, front).a, texture2D(uShot, vUv).a);
        float moving = kind < 1.5 ? 0.0 : kind < 2.5 ? 0.6 : 0.3;
        if (moving > 0.0) move = vec2(0.0);
        vec2 from = vUv - move;
        float fresh = max(uFresh, step(0.5, max(abs(from.x - 0.5), abs(from.y - 0.5))));
        if (fresh < 0.5) {
          vec3 old = squeeze(past(from));
          // What does not fit in with this frame is something else that was here before, and would leave a ghost.
          vec3 way = old - mean, over = abs(way) / wide;
          old = mean + way / max(1.0, max(over.x, max(over.y, over.z)));
          now = mix(old, now, max(moving, min(0.07 + length(move / uPx) * 0.004, 0.3)));
        }
        gl_FragColor = vec4(loosen(now), 1.0);
      }`);
    this.copy = make({ uIn: { value: null } }, 'varying vec2 vUv; uniform sampler2D uIn; void main(){ gl_FragColor = texture2D(uIn, vUv); }');

    this.print = make({ uIn: { value: this.mixed.texture }, uT: { value: 0 }, uSun: { value: new THREE.Vector3() }, uFlare: { value: new THREE.Color() }, uDamp: DAMP, toneMappingExposure: { value: 1 } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D uIn; uniform float uT, uDamp; uniform vec3 uSun, uFlare; ${PLACE}
      #include <tonemapping_pars_fragment>
      ${NOISE}
      vec3 see(vec2 uv){
        #ifdef FRINGE
        // A cheap lens bends each colour a little differently, and most of all near the edges.
        vec2 q = uv - 0.5;
        q *= dot(q, q) * FRINGE * 0.011;
        return vec3(texture2D(uIn, uv - q).r, texture2D(uIn, uv).g, texture2D(uIn, uv + q).b);
        #else
        return texture2D(uIn, uv).rgb;
        #endif
      }
      void main(){
        vec3 c = see(vUv);
        #ifdef SHARPEN
        // Bring out fine detail, without a bright line along the edges.
        vec3 round1 = (see(vUv + vec2(uPx.x, 0.0)) + see(vUv - vec2(uPx.x, 0.0)) + see(vUv + vec2(0.0, uPx.y)) + see(vUv - vec2(0.0, uPx.y))) * 0.25;
        c = max(c + clamp((c - round1) * 0.45 * SHARPEN, -0.12 * SHARPEN * c, 0.12 * SHARPEN * c + 0.01), 0.0);
        #endif
        // Rain wets the glass at the edges, and what is behind it gets soft. It keeps still, and the middle stays sharp.
        float wet = uDamp * smoothstep(0.42, 0.64, length((vUv - 0.5) * vec2(1.0, 0.95)));
        if (wet > 0.01) {
          vec2 wide = vec2(uPx.x / uPx.y, 1.0) * wet * 0.016;
          vec3 sum = c;
          for (int i = 1; i < 14; i++) sum += texture2D(uIn, vUv + vec2(cos(float(i) * 2.39996), sin(float(i) * 2.39996)) * sqrt(float(i) / 14.0) * wide).rgb;
          c = mix(c, sum / 14.0, min(1.0, wet * 2.0));
        }
        #ifdef FLARE
        if (uSun.z > 0.0) {
          // How much of the sun is not behind something.
          float seen = 0.0;
          for (int i = 0; i < 12; i++) {
            float a = float(i) * 2.39996;
            vec2 at = uSun.xy + vec2(cos(a) * uPx.x / uPx.y, sin(a)) * sqrt((float(i) + 0.5) / 12.0) * 0.012;
            if (all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0)))) seen += step(0.99999, texture2D(uDepth, at).r) / 12.0;
          }
          if (seen > 0.0) {
            // Light bounces between the lenses, and leaves spots on the line from the sun through the middle.
            vec2 wide = vec2(uPx.y / uPx.x, 1.0), from = (uSun.xy - 0.5) * wide, me = (vUv - 0.5) * wide;
            vec3 sum = vec3(0.0);
            for (int i = 0; i < 5; i++) {
              float k = float(i), size = 0.035 + 0.05 * fract(k * 0.618 + 0.3);
              float d = length(me + from * (0.35 + k * 0.38)) / size;
              sum += mix(vec3(1.0, 0.55, 0.25), vec3(0.35, 0.75, 1.0), fract(k * 0.41)) * (smoothstep(1.0, 0.85, d) * (0.35 + 0.65 * d * d));
            }
            vec2 off = me - from;
            sum += vec3(0.6, 0.75, 1.0) * exp(-abs(off.y) * 130.0) * exp(-abs(off.x) * 3.0) * 1.6;
            c += sum * uFlare * uSun.z * seen * 0.05 * FLARE;
          }
        }
        #endif
        // More contrast around the middle, a little less colour in the dark, and darker corners.
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, mix(0.86, 1.04, smoothstep(0.0, 0.25, l)) * COLOURS);
        // Real leaves are far less green than people paint them.
        float leaf = clamp((c.g - max(c.r, c.b)) / max(c.g, 0.01) * 1.8, 0.0, 1.0);
        // Whoever is infected glows in a green that no leaf has.
        leaf *= 1.0 - smoothstep(0.1, 0.3, c.g) * (1.0 - smoothstep(0.12, 0.3, c.r / max(c.g, 0.01)));
        c = mix(c, l * vec3(0.98, 1.06, 0.52), leaf * 0.5);
        c = max(c, 0.0) * pow(max(l, 1e-4) / 0.2, CONTRAST) * BRIGHT;
        #if MOOD == 1
        c *= vec3(1.10, 1.0, 0.84);
        #elif MOOD == 2
        c *= vec3(0.88, 1.0, 1.14);
        #elif MOOD == 3
        // As in the cinema: cold shadows and warm light.
        c *= mix(vec3(0.80, 1.02, 1.20), vec3(1.12, 1.0, 0.84), smoothstep(0.02, 0.6, l));
        #elif MOOD == 4
        c = vec3(dot(c, vec3(0.30, 0.59, 0.11)));
        #endif
        vec2 q = vUv - 0.5;
        c *= max(0.0, 1.0 - dot(q, q) * 0.42 * VIGNETTE);
        gl_FragColor = sRGBTransferOETF(vec4(CURVE(c), 1.0));
        #ifdef GRAIN
        gl_FragColor.rgb += noise(uT) * GRAIN;
        #endif
      }`);
    this.print.toneMapped = false;
    this.fxaa = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: this.graded.texture }, resolution: { value: new THREE.Vector2() } }, vertexShader: FXAAShader.vertexShader, fragmentShader: FXAAShader.fragmentShader, depthTest: false, depthWrite: false });
    this.finish = make({ uIn: { value: null }, uT: this.print.uniforms.uT }, `
      varying vec2 vUv; uniform sampler2D uIn; uniform vec2 uPx; uniform float uT; ${NOISE}
      #ifdef SMALL
      ${LARGER}
      #define READ larger(uIn, vUv, uPx)
      #else
      #define READ texture2D(uIn, vUv).rgb
      #endif
      void main(){ gl_FragColor = vec4(READ + noise(uT) * GRAIN, 1.0); }`);
    this.apply(look, false);
  }

  /** Takes over what the player has just changed, as soon as the graphics card has the shaders for it. Until then the picture stays as it was, or it would stand still for a while. */
  set(look: Look, small = this.small): void {
    const now = (this.wanted = { look: { ...look }, small });
    const defines = this.definesFor(look, small);
    // These are only here to have their shaders made, which the real ones then share.
    const next = [this.trace, this.mix, this.print, this.finish].map((m, i) => new THREE.ShaderMaterial({ uniforms: m.uniforms, vertexShader: m.vertexShader, fragmentShader: m.fragmentShader, defines: defines[i], depthTest: false, depthWrite: false, toneMapped: m.toneMapped }));
    const later = isLater(look, small);
    void this.warm(later ? next.slice(0, 3) : next.slice(0, 2), later ? next.slice(3) : next.slice(2, 3)).then(() => {
      if (this.wanted === now) {
        this.wanted = null;
        this.apply(now.look, small);
      }
      this.spare.push(...next);
    });
  }

  /** Has the shaders made for everything that this look needs, while the game loads. */
  ready(): Promise<unknown> {
    const { look, bloom, later } = this;
    const last = later ? this.finish : this.print;
    const inside = [this.trace, this.smooth, this.mix];
    if (look.filter === TAA) inside.push(this.settle, this.copy);
    if (look.filter === FXAA) inside.push(this.fxaa);
    if (later) inside.push(this.print);
    if (look.glow) inside.push(bloom.materialHighPassFilter, ...bloom.separableBlurMaterials, bloom.compositeMaterial, bloom.blendMaterial);
    return this.warm(inside, [last]);
  }

  /** `inside` are drawn into pictures, and `last` onto the screen, which needs other shaders. */
  private warm(inside: THREE.Material[], last: THREE.Material[]): Promise<unknown> {
    const { renderer } = this;
    const was = renderer.getRenderTarget();
    const made = [[inside, this.glance], [last, null]].map(([materials, target]) => {
      const group = new THREE.Scene();
      for (const m of materials as THREE.Material[]) group.add(new THREE.Mesh(PLANE, m));
      renderer.setRenderTarget(target as THREE.WebGLRenderTarget | null);
      return renderer.compileAsync(group, EYE);
    });
    renderer.setRenderTarget(was);
    return Promise.all(made);
  }

  private definesFor(look: Look, small: boolean): Record<string, string | number>[] {
    const { light } = this;
    const beams = this.beamsFor(look);
    const on = (names: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(names).filter(([, v]) => v));
    const real = (v: number): string => v.toFixed(4);
    /** The strength of everything that is on. */
    const some = (names: Record<string, number>): Record<string, string> => Object.fromEntries(Object.entries(names).filter(([, v]) => v).map(([k, v]) => [k, real(v)]));
    // The last step works out more rays for each pixel, and not only more pixels.
    const rays = look.fine === 2 ? 2.5 : 1;
    const trace = {
      ...on({ TAPS: Math.round([0, 9, 18, 32][look.corners] * rays), PUDDLES: look.puddles && (rays > 1 ? 66 : 34), BOUNCE: look.bounce && Math.round(16 * rays), SOFT: Number(this.renderer.shadowMap.type === THREE.BasicShadowMap), DISTANT: Number(!!light.far), LAMPS: look.fire && LAMPS }),
      BEAMS: beams, BEAM_STEPS: Math.round(28 * rays), PUDDLE_STEP: rays > 1 ? '1.1' : '1.2', FAR_LIGHT: rays > 1 ? '10.0' : '7.0', REACH: light.far ? '170.0' : '70.0',
      SHADE: real(look.dark), SHADE_REACH: real(1.3 * look.around), BOUNCED: real(look.bounce), BEAM: real(look.rays),
    };
    const mix = { ...some({ HEAT: look.heat, BLUR: look.blur, STREAKS: look.streaks }), ROAD_BLUR: ['0.0', '0.0', '0.0022', '0.0045'][look.blur] };
    // The noise comes last, or it would look like edges.
    const GRAIN = real(Math.max(0.006, look.grain * 0.022));
    const print = {
      ...some({ SHARPEN: look.sharpen, FLARE: look.flare, FRINGE: look.fringe }), ...(isLater(look, small) ? {} : { GRAIN }), VIGNETTE: real(look.vignette), CURVE: `${CURVES[look.curve]}ToneMapping`,
      BRIGHT: real(2 ** (look.bright * 0.3)), CONTRAST: real(0.1 + look.contrast * 0.12), COLOURS: real(1 + look.colours * 0.22), MOOD: look.mood,
    };
    return [trace, mix, print, { GRAIN, ...(small ? { SMALL: 1 } : {}) }];
  }

  /** Without shadows there is nothing to measure the light with. */
  private beamsFor(look: Look): number {
    return this.light.light.castShadow ? look.beams : Math.min(1, look.beams);
  }

  private apply(look: Look, small: boolean): void {
    this.look = { ...look };
    this.small = small;
    this.beams = this.beamsFor(look);
    const { shot } = this;
    const defines = this.definesFor(look, small);
    for (const [i, m] of [this.trace, this.mix, this.print, this.finish].entries()) {
      m.defines = defines[i];
      m.needsUpdate = true;
    }
    if (look.filter === SMAA && !this.smaa) void import('three/examples/jsm/postprocessing/SMAAPass.js').then(({ SMAAPass: Pass }) => {
      this.smaa = new Pass();
      // Or the edges of every frame before would stay in it.
      this.smaa.clear = true;
      this.smaa.setSize(this.wide, this.high);
    });
    if (shot.samples !== look.smooth) {
      shot.samples = look.smooth;
      shot.dispose();
    }
    this.fit();
  }

  /** Whether something still happens to the picture after its colours are done. */
  private get later(): boolean {
    return isLater(this.look, this.small);
  }

  /** The size of the picture, and of the screen that it is for. */
  setSize(w: number, h: number, screen: { width: number; height: number }): void {
    [this.wide, this.high] = [w, h];
    this.fit();
    const { look, small: was } = this.wanted ?? { look: this.look, small: this.small };
    const small = !!look.upscale && screen.width > w * 1.01;
    if (small !== was) this.set(look, small);
  }

  get size(): { width: number; height: number } {
    return { width: this.wide, height: this.high };
  }

  private fit(): void {
    const { wide: w, high: h } = this;
    const part = this.look.fine ? 1 : 2;
    this.shot.setSize(w, h);
    this.mixed.setSize(w, h);
    this.bloom.setSize(w, h);
    // What nobody uses takes no memory.
    const { filter } = this.look;
    const { later } = this;
    for (const t of this.past) t.setSize(filter === TAA ? w : 1, filter === TAA ? h : 1);
    this.graded.setSize(later ? w : 1, later ? h : 1);
    const edged = filter === FXAA || filter === SMAA;
    this.edged.setSize(edged ? w : 1, edged ? h : 1);
    (this.fxaa.uniforms.resolution.value as THREE.Vector2).set(1 / w, 1 / h);
    this.smaa?.setSize(filter === SMAA ? w : 1, filter === SMAA ? h : 1);
    this.glance.setSize(Math.ceil(w / part), Math.ceil(h / part));
    this.soft.setSize(Math.ceil(w / part), Math.ceil(h / part));
    (this.trace.uniforms.uPx.value as THREE.Vector2).set(1 / w, 1 / h);
    this.fresh = true;
  }

  /** `focus` is how far away the sharp part of the picture is in the garage, and 0 on the road. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, air: Air, dt: number, focus: number, lamps: Lamps): void {
    const { renderer, trace, smooth, mix, print, look, beams, light } = this;
    this.clock += dt;
    const { lens, past } = this;
    const [plain, back] = [lens[0].copy(camera.projectionMatrix), lens[1].copy(camera.projectionMatrixInverse)];
    const shift = mix.uniforms.uShift.value as THREE.Vector2;
    shift.set(0, 0);
    trace.uniforms.uRoll.value = 0;
    if (look.filter === TAA) {
      // Every frame looks at another spot of each pixel, and together they see all of it.
      const [x, y] = SPOTS[++this.frames % SPOTS.length];
      shift.set(x / this.wide, y / this.high);
      camera.projectionMatrix.elements[8] -= shift.x * 2;
      camera.projectionMatrix.elements[9] -= shift.y * 2;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      trace.uniforms.uRoll.value = (this.frames % 32) * 5.588238;
    }
    renderer.setRenderTarget(this.shot);
    renderer.render(scene, camera);
    const { autoClear } = renderer;
    renderer.autoClear = false;

    (trace.uniforms.uBack.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    (trace.uniforms.uProj.value as THREE.Matrix4).copy(camera.projectionMatrix);
    (trace.uniforms.uUp.value as THREE.Vector3).set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
    const sun = this.sun.copy(SUN_DIR).multiplyScalar(1000).add(camera.position).project(camera);
    const ahead = camera.getWorldDirection(this.eye).dot(SUN_DIR);
    (trace.uniforms.uSun.value as THREE.Vector3).set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5, beams === 2 ? air.shafts : THREE.MathUtils.smoothstep(ahead, 0.25, 0.7) * air.shafts);
    (trace.uniforms.uShaft.value as THREE.Color).set(air.sun[0]);
    (print.uniforms.uSun.value as THREE.Vector3).set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5, air.shafts > 0 ? THREE.MathUtils.smoothstep(ahead, 0.3, 0.6) : 0);
    (print.uniforms.uFlare.value as THREE.Color).set(air.sun[0]);
    if (beams === 2) {
      (trace.uniforms.uSunAt.value as THREE.Vector3).copy(SUN_DIR).transformDirection(camera.matrixWorldInverse);
      for (const [map, at, from] of [['uNear', 'uNearAt', light.light], ['uFar', 'uFarAt', light.far]] as const) {
        if (!from) continue;
        trace.uniforms[map].value = from.shadow.map!.depthTexture;
        (trace.uniforms[at].value as THREE.Matrix4).multiplyMatrices(from.shadow.matrix, camera.matrixWorld);
      }
    }
    if (look.fire) {
      trace.uniforms.uLamps.value = this.lamps;
      trace.uniforms.uTints.value = lamps.tints;
      for (const [i, at] of this.lamps.entries()) {
        const { x, y, z, w } = lamps.at[i];
        this.eye.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
        at.set(this.eye.x, this.eye.y, this.eye.z, w * look.fire);
      }
    }
    if (look.corners || look.bounce || look.puddles || beams || (look.fire && lamps.at[0].w > 0)) {
      this.draw(trace, this.glance);
      for (const [from, to, x, y] of [[this.glance, this.soft, 1, 0], [this.soft, this.glance, 0, 1]] as const) {
        smooth.uniforms.uIn.value = from.texture;
        (smooth.uniforms.uStep.value as THREE.Vector2).set(x / from.width, y / from.height);
        this.draw(smooth, to);
      }
    } else {
      // Nothing gets darker, and nothing gets brighter.
      renderer.getClearColor(this.was);
      const alpha = renderer.getClearAlpha();
      renderer.setRenderTarget(this.glance);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.setClearColor(this.was, alpha);
    }

    // From a place as the camera sees it now to where it was in the picture before.
    // Nothing streaks when the camera jumps to another place.
    if (this.place.distanceToSquared(camera.position) > 64) this.fresh = true;
    this.place.copy(camera.position);
    camera.projectionMatrix.copy(plain);
    camera.projectionMatrixInverse.copy(back);
    this.now.multiplyMatrices(plain, camera.matrixWorldInverse);
    (mix.uniforms.uBefore.value as THREE.Matrix4).multiplyMatrices(this.fresh ? this.now : this.before, camera.matrixWorld);
    this.before.copy(this.now);
    mix.uniforms.uFocus.value = focus;
    mix.uniforms.uHeat.value = air.heat;
    mix.uniforms.uT.value = this.clock;
    // The shutter is open for as long at any frame rate.
    mix.uniforms.uShutter.value = dt > 0 ? Math.min(1, (0.006 * look.streaks) / dt) : 0;
    this.draw(mix, this.mixed);
    if (look.filter === TAA) {
      this.together = this.fresh ? 1 : this.together + 1;
      this.settle.uniforms.uFresh.value = Number(this.fresh);
      this.settle.uniforms.uPast.value = past[0].texture;
      this.draw(this.settle, past[1]);
      past.reverse();
      // The glow would be put together as well, and get brighter in every frame.
      this.copy.uniforms.uIn.value = past[0].texture;
      this.draw(this.copy, this.mixed);
    }
    this.fresh = false;

    this.bloom.strength = air.bloom * look.glow;
    if (look.glow) this.bloom.render(renderer, this.mixed, this.mixed, dt, false);
    print.uniforms.uT.value = this.clock;
    print.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
    if (!this.later) this.draw(print, null);
    else {
      const edged = look.filter === FXAA || (look.filter === SMAA && this.smaa);
      this.draw(print, this.graded);
      if (look.filter === FXAA) this.draw(this.fxaa, this.edged);
      else if (edged) this.smaa!.render(renderer, this.edged, this.graded, dt, false);
      this.finish.uniforms.uIn.value = (edged ? this.edged : this.graded).texture;
      this.draw(this.finish, null);
    }
    renderer.autoClear = autoClear;
    for (const m of this.spare.splice(0)) m.dispose();
  }

  /** Whether the next picture of the same thing would look better, which matters when nothing moves. */
  get settling(): boolean {
    const { filter } = this.look;
    if (this.wanted) return true;
    return filter === TAA ? this.together < 24 : filter === SMAA && !this.smaa;
  }

  /** Forgets the picture before, for when the camera jumps. */
  cut(): void {
    this.fresh = true;
  }

  private draw(mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.renderer.setRenderTarget(to);
    this.quad.material = mat;
    this.quad.render(this.renderer);
  }
}

// Materials of vehicles have the word MOVING in their defines, so that they stay sharp while the land streaks past.
THREE.ShaderChunk.dithering_fragment += `\n#ifdef MOVING\ngl_FragColor.a = ${MOVING.toFixed(1)};\n#endif`;
