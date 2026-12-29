import * as THREE from 'three';
import type { Sky } from '../sim/weather';
import { GREY } from './dome';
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
 * The drops go along with the camera for `carried` of its way, so they do not stream so hard towards whoever drives fast.
 * In the middle of the screen, where the road is, only `middle` of them is left.
 */
const CALM = { near: 5, full: 11, carried: { rain: 0.5, snow: 0.8 }, middle: 0.35 };

/** Rain or snow around the camera, and grey clouds in front of the sky. */
export class WeatherModel {
  readonly group = new THREE.Group();
  private readonly look: (typeof LOOKS)[Sky];
  private readonly drops: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly clouds: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly before = new THREE.Vector3();
  private readonly went = new THREE.Vector3();
  private readonly haze: THREE.Color;
  private readonly gone = new THREE.Vector3();
  private much = 0;
  /** How much gets past the roof over the camera, from 0 to 1. */
  private open = 1;

  constructor(private readonly what: Sky, air: Air, lean: boolean) {
    const look = (this.look = LOOKS[what]);
    // At night, and over a volcano, the clouds are as dark as everything else.
    const { r, g, b } = new THREE.Color(air.haze);
    this.haze = new THREE.Color(look.haze).multiplyScalar(THREE.MathUtils.clamp((r * 0.3 + g * 0.6 + b * 0.1) * 2.6, 0.12, 1));
    const shape = new THREE.InstancedBufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    shape.setIndex([0, 1, 2, 0, 2, 3]);
    const n = look.many[lean ? 1 : 0];
    const seeds = new Float32Array(n * 4).map(() => Math.random());
    shape.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    shape.instanceCount = n;
    this.drops = new THREE.Mesh(shape, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uGone: { value: this.gone }, uEye: { value: new THREE.Vector3() }, uWay: { value: new THREE.Vector3(0, -1, 0) }, uMuch: { value: 0 }, uColour: { value: new THREE.Color(look.colour) }, uTime: { value: 0 } },
      vertexShader: `
        attribute vec4 aSeed;
        uniform vec3 uGone, uEye, uWay; uniform float uMuch, uTime;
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
          vA = step(aSeed.w, uMuch) * (1.0 - smoothstep(0.75, 1.0, max(edge.x, max(edge.y, edge.z)))) * smoothstep(${CALM.near.toFixed(1)}, ${CALM.full.toFixed(1)}, far);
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
      uniforms: { uMuch: { value: 0 }, uHaze: { value: this.haze }, uTime: { value: 0 } },
      vertexShader: 'varying vec3 vD; void main() { vD = normalize(position); gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }',
      fragmentShader: `
        uniform float uMuch, uTime; uniform vec3 uHaze; varying vec3 vD;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          vec3 d = normalize(vD);
          vec2 p = d.xz / max(d.y + 0.18, 0.12) * 1.6 + uTime * vec2(0.03, 0.012);
          float n = noise(p) * 0.5 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3) * 0.2;
          // Dark bellies further up, and the colour of the haze at the horizon.
          vec3 c = uHaze * mix(1.0, 0.62 + 0.5 * n, smoothstep(0.0, 0.3, d.y));
          gl_FragColor = vec4(c, clamp(uMuch * 1.6 - (1.0 - n) * 0.6 * (1.0 - uMuch), 0.0, 0.97));
          #include <colorspace_fragment>
        }`,
    }));
    this.clouds.frustumCulled = false;
    // The sky is solid, so it is there already. Everything else that is see-through comes in front of the clouds.
    this.clouds.renderOrder = -2;
    this.group.add(this.clouds, this.drops);
    this.group.visible = false;
  }

  /** Call this once per frame, when the camera is where it will be. `much` runs from 0 to 1, and under a roof nothing falls. */
  draw(dt: number, much: number, eye: THREE.Vector3, covered: boolean): void {
    this.much = GREY.value = much;
    this.group.visible = much > 0;
    if (!much) return;
    this.open = THREE.MathUtils.clamp(this.open + (covered ? -dt : dt) * 4, 0, 1);
    const [x, y, z] = this.look.fall;
    this.gone.set(this.gone.x + x * dt, this.gone.y + y * dt, this.gone.z + z * dt);
    const { uEye, uWay, uMuch, uTime } = this.drops.material.uniforms;
    // Drops lean towards whoever drives into them.
    const way = uWay.value as THREE.Vector3;
    const went = this.before.distanceTo(eye) < 8 ? this.went.copy(eye).sub(this.before) : this.went.set(0, 0, 0);
    this.gone.addScaledVector(went, CALM.carried[this.what]);
    const pace = dt > 0 ? (1 - CALM.carried[this.what]) / dt : 0;
    way.set(x - went.x * pace, y - went.y * pace, z - went.z * pace).normalize();
    this.before.copy(eye);
    (uEye.value as THREE.Vector3).copy(eye);
    uMuch.value = much * this.open;
    uTime.value = (uTime.value as number) + dt;
    this.clouds.position.copy(eye);
    this.clouds.material.uniforms.uMuch.value = much;
    this.clouds.material.uniforms.uTime.value = uTime.value;
  }

  /** The light and the haze of the map, with this much of the weather in it. */
  dim(air: Air, out: Air): Air {
    const { look, much } = this;
    const mix = (to: number): number => 1 - (1 - to) * much;
    Object.assign(out, air, {
      haze: new THREE.Color(air.haze).lerp(this.haze, much * 0.85),
      fog: [air.fog[0] * mix(look.far * 0.6), air.fog[1] * mix(look.far)],
      sun: [air.sun[0], air.sun[1] * mix(look.sun)],
      ambient: air.ambient * mix(look.light), shine: air.shine * mix(look.light), shafts: air.shafts * mix(0), heat: air.heat * mix(0),
    });
    return out;
  }

  dispose(): void {
    GREY.value = 0;
    for (const m of [this.drops, this.clouds]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
