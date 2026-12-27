import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SUN_DIR } from './rock';
import type { Look } from './level';
import type { Air } from './stage';
import type { Sun } from './sun';

/*
 * What a camera adds to the picture. Only computers load this file.
 *
 * Every material leaves a hint for these passes in the alpha of its pixels: below one is how wet the ground is there, and
 * MOVING marks vehicles, because the motion of the camera says nothing about how fast those go past.
 */
const MOVING = 4;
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
  float grain(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

export class Film {
  private readonly shot: THREE.WebGLRenderTarget;
  /** Light that comes from other parts of the picture, and in the alpha how open each corner is to the sky. */
  private readonly glance: THREE.WebGLRenderTarget;
  private readonly soft: THREE.WebGLRenderTarget;
  private readonly mixed: THREE.WebGLRenderTarget;
  private readonly bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.5, 0.92);
  private readonly quad = new FullScreenQuad();
  private readonly trace: THREE.ShaderMaterial;
  private readonly smooth: THREE.ShaderMaterial;
  private readonly mix: THREE.ShaderMaterial;
  private readonly print: THREE.ShaderMaterial;
  private readonly before = new THREE.Matrix4();
  private readonly now = new THREE.Matrix4();
  private readonly sun = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly place = new THREE.Vector3();
  private readonly was = new THREE.Color();
  private clock = 0;
  private fresh = true;

  private look!: Look;
  /** How the sunlight in the air is drawn, which is not always what the player picked. */
  private beams = 0;
  private wide = 1;
  private high = 1;

  /** `sun` has the pictures of the shadows, which show where its light passes through the air. */
  constructor(private readonly renderer: THREE.WebGLRenderer, look: Look, private readonly light: Sun) {
    const plain = { type: THREE.HalfFloatType, depthBuffer: false };
    this.shot = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: look.smooth, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
    [this.glance, this.soft, this.mixed] = [0, 0, 0].map(() => new THREE.WebGLRenderTarget(1, 1, plain));
    const shared = { uDepth: { value: this.shot.depthTexture }, uBack: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() } };
    const make = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({ uniforms: { ...shared, ...uniforms }, vertexShader: PLAIN, fragmentShader, depthTest: false, depthWrite: false });

    this.trace = make({ uShot: { value: this.shot.texture }, uSun: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uShaft: { value: new THREE.Color() }, uSunAt: { value: new THREE.Vector3() }, uNear: { value: null }, uFar: { value: null }, uNearAt: { value: new THREE.Matrix4() }, uFarAt: { value: new THREE.Matrix4() } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D uShot; uniform vec3 uSun, uUp, uShaft; ${PLACE}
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
          const float R = 1.3;
          float reach = min(R * uProj[1][1] * 0.5 / away, 0.22);
          if (away < 160.0 && reach > uPx.y * 2.0) {
            float sum = 0.0;
            for (int i = 0; i < TAPS; i++) {
              float a = (float(i) + 0.5) / float(TAPS), turn = (a * 7.0 + dice) * 6.2831853;
              vec3 v = place(mid + vec2(cos(turn) * uProj[0][0] / uProj[1][1], sin(turn)) * a * reach) - p;
              float d = length(v);
              sum += max(dot(v, n) / (d + 0.02) - 0.10 - 0.02 * away / (1.0 + d * 20.0), 0.0) * smoothstep(R, R * 0.25, d);
            }
            open = 1.0 - min(sum * 4.0 / float(TAPS), 0.82);
            open = mix(open, 1.0, smoothstep(90.0, 160.0, away));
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
            // How much of it this surface throws back is not known, so its own colour has to say that.
            vec3 own = here.rgb / (max(here.r, max(here.g, here.b)) + 0.12);
            light += sum / float(BOUNCE) * own * 1.6;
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
          light += uShaft * uSun.z * sum * (1.0 - exp(-far * 0.006)) * (0.03 + 0.32 * toward * toward + 0.75 * pow(toward, 10.0));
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
          light += uShaft * uSun.z * sum / 20.0 * exp(-length((uSun.xy - vUv) * vec2(uPx.y / uPx.x, 1.0)) * 2.2);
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

    this.mix = make({ uShot: { value: this.shot.texture }, uGlance: { value: this.glance.texture }, uBefore: { value: new THREE.Matrix4() }, uFocus: { value: 0 }, uHeat: { value: 0 }, uT: { value: 0 }, uShutter: { value: 0 } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D uShot, uGlance; uniform mat4 uBefore; uniform float uFocus, uHeat, uT, uShutter; ${PLACE}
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
          uv += wave * much * 0.0011;
        }
        #endif
        vec3 c = lit(uv);
        float dice = grain(gl_FragCoord.xy);
        float kind = texture2D(uShot, uv).a;
        if (uFocus > 0.0) {
          #ifdef BLUR
          // In the garage, what is far behind the vehicle is out of focus.
          float wide = smoothstep(uFocus * 1.35, uFocus * 5.0, -p.z) * 0.0085;
          if (wide > 0.0004) {
            float all = 1.0;
            for (int i = 0; i < 28; i++) {
              float a = sqrt((float(i) + 0.5) / 28.0), turn = float(i) * 2.39996 + dice * 6.28;
              vec2 at = uv + vec2(cos(turn) * uPx.x / uPx.y, sin(turn)) * a * wide;
              float w = step(uFocus * 1.3, -place(at).z);
              vec3 s = lit(at);
              // Bright spots stay bright and turn into discs.
              w *= 1.0 + min(max(s.r, max(s.g, s.b)), 6.0);
              c += s * w; all += w;
            }
            c /= all;
          }
          #endif
        } else if (kind < 1.5) {
          #ifdef STREAKS
          // The land streaks past while the shutter is open.
          vec4 was = uBefore * vec4(p, 1.0);
          vec2 move = (uv - (was.xy / was.w * 0.5 + 0.5)) * uShutter;
          float far = length(move);
          move *= min(1.0, 0.035 / max(far, 1e-5));
          if (far > uPx.y) {
            float all = 1.0;
            for (int i = 0; i < 9; i++) {
              vec2 at = uv + move * ((float(i) + dice) / 9.0 - 0.5);
              float w = 1.0 - step(1.5, texture2D(uShot, at).a);
              c += lit(at) * w; all += w;
            }
            c /= all;
          }
          #endif
        }
        gl_FragColor = vec4(c, 1.0);
      }`);

    this.print = make({ uIn: { value: this.mixed.texture }, uT: { value: 0 }, uSun: { value: new THREE.Vector3() }, uFlare: { value: new THREE.Color() } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D uIn; uniform float uT; uniform vec3 uSun, uFlare; ${PLACE}
      void main(){
        vec3 c = texture2D(uIn, vUv).rgb;
        #ifdef SHARPEN
        // Bring out fine detail, without a bright line along the edges.
        vec3 round1 = (texture2D(uIn, vUv + vec2(uPx.x, 0.0)).rgb + texture2D(uIn, vUv - vec2(uPx.x, 0.0)).rgb + texture2D(uIn, vUv + vec2(0.0, uPx.y)).rgb + texture2D(uIn, vUv - vec2(0.0, uPx.y)).rgb) * 0.25;
        c = max(c + clamp((c - round1) * 0.45, -0.12 * c, 0.12 * c + 0.01), 0.0);
        #endif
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
            c += sum * uFlare * uSun.z * seen * 0.05;
          }
        }
        #endif
        // More contrast around the middle, a little less colour in the dark, and darker corners.
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, mix(0.86, 1.04, smoothstep(0.0, 0.25, l)));
        // Real leaves are far less green than people paint them.
        float leaf = clamp((c.g - max(c.r, c.b)) / max(c.g, 0.01) * 1.8, 0.0, 1.0);
        // Whoever is infected glows in a green that no leaf has.
        leaf *= 1.0 - smoothstep(0.1, 0.3, c.g) * (1.0 - smoothstep(0.12, 0.3, c.r / max(c.g, 0.01)));
        c = mix(c, l * vec3(0.98, 1.06, 0.52), leaf * 0.5);
        c *= pow(max(l, 1e-4) / 0.2, 0.10);
        vec2 q = vUv - 0.5;
        c *= 1.0 - dot(q, q) * 0.42;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        vec3 k = fract(vec3(gl_FragCoord.xyx + fract(uT * 7.13) * 311.0) * 0.1031);
        k += dot(k, k.yzx + 33.33);
        float dice = fract((k.x + k.y) * k.z) - 0.5;
        gl_FragColor.rgb += dice * GRAIN;
      }`);
    this.print.toneMapped = true;
    this.set(look);
  }

  /** Takes over what the player has just changed. */
  set(look: Look): void {
    this.look = { ...look };
    const { trace, mix, print, shot, light } = this;
    // Without shadows there is nothing to measure the light with.
    this.beams = light.light.castShadow ? look.beams : Math.min(1, look.beams);
    const on = (names: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(names).filter(([, v]) => v));
    // The last step works out more rays for each pixel, and not only more pixels.
    const rays = look.fine === 2 ? 2.5 : 1;
    trace.defines = {
      ...on({ TAPS: Math.round([0, 9, 18][look.corners] * rays), PUDDLES: look.puddles && (rays > 1 ? 66 : 34), BOUNCE: Math.round(look.bounce * 16 * rays), SOFT: Number(this.renderer.shadowMap.type === THREE.BasicShadowMap), DISTANT: Number(!!light.far) }),
      BEAMS: this.beams, BEAM_STEPS: Math.round(28 * rays), PUDDLE_STEP: rays > 1 ? '1.1' : '1.2', FAR_LIGHT: rays > 1 ? '10.0' : '7.0', REACH: light.far ? '170.0' : '70.0',
    };
    mix.defines = on({ HEAT: look.heat, BLUR: look.blur, STREAKS: look.streaks });
    print.defines = { ...on({ SHARPEN: look.sharpen, FLARE: look.flare }), GRAIN: look.grain ? '0.022' : '0.006' };
    for (const m of [trace, mix, print]) m.needsUpdate = true;
    if (shot.samples !== look.smooth) {
      shot.samples = look.smooth;
      shot.dispose();
    }
    this.setSize(this.wide, this.high);
  }

  setSize(w: number, h: number): void {
    [this.wide, this.high] = [w, h];
    const part = this.look.fine ? 1 : 2;
    this.shot.setSize(w, h);
    this.mixed.setSize(w, h);
    this.bloom.setSize(w, h);
    this.glance.setSize(Math.ceil(w / part), Math.ceil(h / part));
    this.soft.setSize(Math.ceil(w / part), Math.ceil(h / part));
    (this.trace.uniforms.uPx.value as THREE.Vector2).set(1 / w, 1 / h);
    this.fresh = true;
  }

  /** `focus` is how far away the sharp part of the picture is in the garage, and 0 on the road. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, air: Air, dt: number, focus: number): void {
    const { renderer, trace, smooth, mix, print, look, beams, light } = this;
    this.clock += dt;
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
    if (look.corners || look.bounce || look.puddles || beams) {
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
    this.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    (mix.uniforms.uBefore.value as THREE.Matrix4).multiplyMatrices(this.fresh ? this.now : this.before, camera.matrixWorld);
    this.before.copy(this.now);
    mix.uniforms.uFocus.value = focus;
    mix.uniforms.uHeat.value = air.heat;
    mix.uniforms.uT.value = this.clock;
    // The shutter is open for as long at any frame rate.
    mix.uniforms.uShutter.value = dt > 0 ? Math.min(1, 0.006 / dt) : 0;
    this.fresh = false;
    this.draw(mix, this.mixed);

    this.bloom.strength = air.bloom;
    if (look.glow) this.bloom.render(renderer, this.mixed, this.mixed, dt, false);
    print.uniforms.uT.value = this.clock;
    this.draw(print, null);
    renderer.autoClear = autoClear;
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
