import * as THREE from 'three';
import { clamp, smoothstep } from '../sim/noise';
import type { MapId } from '../sim/maps';
import type { Sky, Strike } from '../sim/weather';
import { DAMP, GREY } from './dome';
import { Rime } from './rime';
import type { Air } from './stage';

/** The box around the camera that is full of drops, in metres. Whatever leaves it on one side comes back on the other. */
const BOX = new THREE.Vector3(44, 26, 44);
/**
 * How many there are, on a good graphics card and on a phone. How fast they fall, how the wind drives them, how wide and long each is, and how much of the view is left when it comes down in full.
 * Players feel sick when big drops rush past, so each one is about as thin as a pixel and mostly see-through.
 */
const LOOKS = {
  rain: { many: [5200, 1700], fall: [3, -22, 1.5], wide: 0.0011, long: 0.5, alpha: 0.26, colour: '#dbe8f2', haze: '#7e8c98', far: 0.42, sun: 0.22, light: 0.86 },
  snow: { many: [6000, 2000], fall: [2.6, -3.2, 1.2], wide: 0.0021, long: 0.0021, alpha: 0.5, colour: '#ffffff', haze: '#c3ced9', far: 0.3, sun: 0.35, light: 0.95 },
} as const;
/**
 * What keeps the view calm. Nothing is drawn nearer to the camera than `near` metres, and it is there in full from `full` metres on.
 * The drops go along with the camera for `carried` of its way. So rain falls straight down on whoever stands still and comes
 * towards whoever drives, but not quite as hard as it really would. At `fast` metres per second only `streak` of it is left,
 * because that is when there are the most streaks.
 * In the middle of the screen, where the road is, only `middle` of them is left.
 */
const CALM = { near: 5, full: 11, carried: { rain: 0.25, snow: 0.8 }, fast: 36, streak: 0.65, middle: 0.35 };

/**
 * What the storm is like on a map. `blow` is how much harder than usual the wind drives what falls, `gusts` is how much that
 * comes and goes, `thick` is how much of the view is left compared with other storms, and `tint` is the colour that the clouds take on.
 */
interface Storm { blow: number; gusts: number; thick: number; tint?: string; bolt: string }
const PLAIN: Storm = { blow: 1, gusts: 0.3, thick: 1, bolt: '#dfe9ff' };
const STORMS: Partial<Record<MapId, Storm>> = {
  // A warm downpour that falls nearly straight.
  jungle: { blow: 0.4, gusts: 0.2, thick: 0.95, tint: '#6f8474', bolt: '#e4f2ff' },
  // The wind drives the snow along the slope.
  snowpark: { blow: 2.2, gusts: 0.4, thick: 0.9, bolt: '#ffffff' },
  runaway: { blow: 1.2, gusts: 0.4, thick: 1, bolt: '#e3ecff' },
  stormcoast: { blow: 1.5, gusts: 0.4, thick: 1, bolt: '#dcecff' },
};
/** How much of the grey the clouds bring on their own. The rest comes with the rain. */
const CLOUDS = 0.62;

/** How bright a flash is so many seconds after it began: it lights up at once, flickers one time, and fades. */
export const flash = (ago: number): number => smoothstep(0, 0.04, ago) * Math.exp(-ago * 7) + 0.6 * smoothstep(0.2, 0.25, ago) * Math.exp(-Math.max(0, ago - 0.25) * 4);
/** The same for whoever asked for less motion: the clouds glow for a moment, and nothing flickers. */
const glow = (ago: number): number => 0.3 * smoothstep(0, 0.6, ago) * Math.exp(-Math.max(0, ago - 0.6) * 1.8);

/** Clouds that gather in front of the sky, rain or snow around the camera, and lightning. */
export class WeatherModel {
  readonly group = new THREE.Group();
  private readonly look: (typeof LOOKS)[Sky];
  private readonly drops: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly clouds: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly before = new THREE.Vector3();
  private readonly went = new THREE.Vector3();
  /** How fast the camera goes. It is smooth, so that the streaks do not shiver when the camera does. */
  private readonly speed = new THREE.Vector3();
  private readonly rime: Rime | null;
  private readonly haze: THREE.Color;
  private readonly gone = new THREE.Vector3();
  private readonly storm: Storm;
  private readonly pale: THREE.Color;
  /** How grey the sky is, how much comes down, and how bright the lightning is now, each from 0 to 1. */
  private grey = 0;
  private much = 0;
  private lit = 0;
  private time = 0;
  /** How much gets past the roof over the camera, from 0 to 1. */
  private open = 1;

  constructor(private readonly what: Sky, map: MapId, air: Air, lean: boolean, private readonly calm: () => boolean, /** Whether the picture itself gets blurred at the edges. */ filmed: boolean) {
    this.rime = what === 'snow' || !filmed ? new Rime(what) : null;
    const look = (this.look = LOOKS[what]);
    const storm = (this.storm = STORMS[map] ?? PLAIN);
    this.pale = new THREE.Color(storm.bolt);
    // At night, and over a volcano, the clouds are as dark as everything else.
    const { r, g, b } = new THREE.Color(air.haze);
    this.haze = new THREE.Color(look.haze).lerp(new THREE.Color(storm.tint ?? look.haze), 0.6).multiplyScalar(THREE.MathUtils.clamp((r * 0.3 + g * 0.6 + b * 0.1) * 2.6, 0.12, 1));
    const shape = new THREE.InstancedBufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    shape.setIndex([0, 1, 2, 0, 2, 3]);
    const n = look.many[lean ? 1 : 0];
    const seeds = new Float32Array(n * 4).map(() => Math.random());
    shape.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    shape.instanceCount = n;
    this.drops = new THREE.Mesh(shape, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uGone: { value: this.gone }, uEye: { value: new THREE.Vector3() }, uWay: { value: new THREE.Vector3(0, -1, 0) }, uMuch: { value: 0 }, uThin: { value: 1 }, uColour: { value: new THREE.Color(look.colour) }, uTime: { value: 0 } },
      vertexShader: `
        attribute vec4 aSeed;
        uniform vec3 uGone, uEye, uWay; uniform float uMuch, uTime, uThin;
        varying float vA; varying vec2 vAt;
        const vec3 BOX = vec3(${[BOX.x, BOX.y, BOX.z].map((v) => v.toFixed(1)).join(', ')});
        void main() {
          // They fall through the world, and the box goes along with the camera.
          vec3 at = aSeed.xyz * BOX + uGone * (0.85 + aSeed.w * 0.3);
          ${what === 'snow' ? 'at.xz += sin(uTime * (0.7 + aSeed.w) + aSeed.yx * 6.3) * 0.5;' : ''}
          at = mod(at - uEye + BOX * 0.5, BOX) - BOX * 0.5;
          float far = length(at);
          vec3 side = normalize(cross(uWay, at) + vec3(1e-4));
          // It is equally thin on the screen, however far away it is.
          float wide = ${look.wide.toFixed(4)} * far;
          vec3 p = at + side * position.x * wide + ${what === 'snow' ? 'normalize(cross(side, at)) * (position.y * 2.0 - 1.0) * wide' : `uWay * (position.y - 0.5) * ${look.long.toFixed(2)}`};
          vAt = vec2(position.x, position.y * 2.0 - 1.0);
          // Nothing pops up at the edge of the box, or hangs right in front of the eye.
          vec3 edge = abs(at) / (BOX * 0.5);
          vA = uThin * step(aSeed.w, uMuch) * (1.0 - smoothstep(0.75, 1.0, max(edge.x, max(edge.y, edge.z)))) * smoothstep(${CALM.near.toFixed(1)}, ${CALM.full.toFixed(1)}, far);
          gl_Position = projectionMatrix * viewMatrix * vec4(p + uEye, 1.0);
          vA *= mix(${CALM.middle.toFixed(2)}, 1.0, smoothstep(0.15, 0.85, length(gl_Position.xy / max(gl_Position.w, 0.01))));
        }`,
      fragmentShader: `
        uniform vec3 uColour; varying float vA; varying vec2 vAt;
        void main() {
          float a = vA * ${look.alpha.toFixed(2)} * ${what === 'snow' ? 'smoothstep(1.0, 0.45, length(vAt))' : '(1.0 - vAt.x * vAt.x) * (1.0 - vAt.y * vAt.y)'};
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColour, a);
          #include <colorspace_fragment>
        }`,
    }));
    this.drops.frustumCulled = false;
    this.drops.renderOrder = 6;
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(1400, 24, 12), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.BackSide,
      uniforms: { uMuch: { value: 0 }, uHaze: { value: this.haze }, uTime: { value: 0 }, uLit: { value: 0 }, uBolt: { value: new THREE.Vector4(0, 1, 0, 0) }, uPale: { value: this.pale } },
      vertexShader: 'varying vec3 vD; void main() { vD = normalize(position); gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }',
      fragmentShader: `
        uniform float uMuch, uTime, uLit; uniform vec3 uHaze, uPale; uniform vec4 uBolt; varying vec3 vD;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          vec3 d = normalize(vD);
          vec2 p = d.xz / max(d.y + 0.18, 0.12) * 1.6 + uTime * vec2(0.03, 0.012);
          float n = noise(p) * 0.5 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3) * 0.2;
          // Dark bellies further up, and the colour of the haze at the horizon.
          vec3 c = uHaze * mix(1.0, 0.62 + 0.5 * n, smoothstep(0.0, 0.3, d.y));
          float a = clamp(uMuch * 1.6 - (1.0 - n) * 0.6 * (1.0 - uMuch), 0.0, 0.97);
          if (uLit > 0.003) {
            // The clouds glow around the strike, and the rest of them a little.
            vec2 way = uBolt.xy;
            float ahead = dot(normalize(d.xz + 1e-5), way);
            c += uPale * uLit * (0.10 + 0.55 * pow(max(ahead, 0.0), 10.0) * (0.4 + n) * smoothstep(-0.05, 0.12, d.y));
            // The bolt runs down from the clouds in a crooked line, with one branch. It is wider when it is near.
            float up = d.y / max(length(d.xz), 0.05), top = uBolt.w;
            float side = dot(d.xz, vec2(-way.y, way.x)) / max(length(d.xz), 0.05);
            float crook = (noise(vec2(up * 26.0 / top * 0.3, uBolt.z)) - 0.5) * 0.30 * top + (noise(vec2(up * 90.0 / top * 0.3, uBolt.z + 9.0)) - 0.5) * 0.09 * top;
            float fork = (noise(vec2(up * 40.0 / top * 0.3, uBolt.z + 3.0)) - 0.5) * 0.16 * top + (top * 0.62 - up) * 0.55;
            float wide = 0.002 + 0.005 * top;
            float line = smoothstep(wide, 0.0, abs(side - crook)) + 0.35 * smoothstep(wide * 5.0, 0.0, abs(side - crook));
            line += step(up, top * 0.62) * step(top * 0.2, up) * 0.6 * smoothstep(wide * 1.5, 0.0, abs(side - crook - fork));
            line *= step(0.0, ahead) * smoothstep(top, top * 0.8, up) * step(0.0, top - up);
            c = mix(c, uPale * 1.6, clamp(line * smoothstep(0.05, 0.4, uLit) * uBolt.w * 4.0, 0.0, 1.0));
            a = max(a, clamp(line * uLit * 3.0, 0.0, 1.0));
          }
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`,
    }));
    this.clouds.frustumCulled = false;
    // The sky is solid, so it is there already. Everything else that is see-through comes in front of the clouds.
    this.clouds.renderOrder = -2;
    this.group.add(this.clouds, this.drops);
    this.group.visible = false;
  }

  /** Call this once per frame, when the camera is where it will be. `clouds` and `much` run from 0 to 1, and under a roof nothing falls. */
  draw(dt: number, clouds: number, much: number, strike: Strike | null, eye: THREE.Vector3, covered: boolean): void {
    this.much = much;
    this.grey = GREY.value = CLOUDS * smoothstep(0, 1, clouds) + (1 - CLOUDS) * much;
    // What is far away lights up less.
    this.lit = strike ? (this.calm() ? glow : flash)(strike.ago) * clamp(1.15 - strike.far / 2600, 0.2, 1) : 0;
    this.group.visible = this.grey > 0;
    this.drops.visible = much > 0;
    this.rime?.show(much);
    DAMP.value = this.what === 'rain' ? much : much * 0.5;
    if (!this.grey) return;
    this.time += dt;
    this.open = THREE.MathUtils.clamp(this.open + (covered ? -dt : dt) * 4, 0, 1);
    const { blow, gusts } = this.storm;
    // The gusts come and go, and never quite in the same way.
    const wind = blow * (1 + gusts * (Math.sin(this.time * 0.9) * 0.6 + Math.sin(this.time * 2.3 + 1) * 0.4));
    const [x, y, z] = [this.look.fall[0] * wind, this.look.fall[1], this.look.fall[2] * wind];
    this.gone.set(this.gone.x + x * dt, this.gone.y + y * dt, this.gone.z + z * dt);
    const { uEye, uWay, uMuch, uTime, uThin } = this.drops.material.uniforms;
    // Drops lean towards whoever drives into them.
    const way = uWay.value as THREE.Vector3;
    const went = this.before.distanceTo(eye) < 8 ? this.went.copy(eye).sub(this.before) : this.went.set(0, 0, 0);
    this.gone.addScaledVector(went, CALM.carried[this.what]);
    if (dt > 0) this.speed.lerp(went.divideScalar(dt), 1 - Math.exp(-dt * 8));
    way.copy(this.speed).multiplyScalar(CALM.carried[this.what] - 1);
    way.set(way.x + x, way.y + y, way.z + z).normalize();
    this.before.copy(eye);
    (uEye.value as THREE.Vector3).copy(eye);
    uMuch.value = much * this.open;
    uThin.value = 1 - (1 - CALM.streak) * clamp(this.speed.length() / CALM.fast, 0, 1);
    uTime.value = (uTime.value as number) + dt;
    this.clouds.position.copy(eye);
    const sky = this.clouds.material.uniforms;
    sky.uMuch.value = this.grey;
    sky.uTime.value = uTime.value;
    sky.uLit.value = this.lit;
    // The nearer a strike is, the higher up it begins.
    if (strike) (sky.uBolt.value as THREE.Vector4).set(Math.cos(strike.way), Math.sin(strike.way), strike.id % 97, clamp(260 / strike.far, 0.1, 0.6));
  }

  /** The light and the haze of the map, with this much of the weather in it. */
  dim(air: Air, out: Air): Air {
    const { look, much, grey } = this;
    // Under a roof nobody sees the flash.
    const lit = this.lit * this.open;
    const mix = (to: number): number => 1 - (1 - to) * grey;
    // Nobody sees less far until something comes down.
    const thin = (to: number): number => 1 - (1 - to) * (much * 0.85 + grey * 0.15);
    Object.assign(out, air, {
      haze: new THREE.Color(air.haze).lerp(this.haze, grey * 0.85).lerp(this.pale, lit * 0.22),
      fog: [air.fog[0] * thin(look.far * 0.6), air.fog[1] * thin(look.far * this.storm.thick)],
      sun: [air.sun[0], air.sun[1] * mix(look.sun)],
      ambient: air.ambient * mix(look.light) + lit * 1.3, shine: air.shine * mix(look.light), shafts: air.shafts * mix(0), heat: air.heat * mix(0),
    });
    return out;
  }

  dispose(): void {
    GREY.value = DAMP.value = 0;
    this.rime?.dispose();
    for (const m of [this.drops, this.clouds]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
