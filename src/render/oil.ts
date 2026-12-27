import * as THREE from 'three';
import { clamp } from '../sim/noise';
import { OIL, type Spot } from '../sim/moves';
import type { Race } from '../sim/race';
import { keepWarm } from './warm';

/** So many puddles can lie on the road at once. Whoever drives through one has to see it, so there is room for a whole field of tankers. */
const MOST = 640;
/** A puddle is a square of `size` metres with `cells` by `cells` parts, which follow the ground. */
const [SIZE, CELLS] = [6, 6];
/** How far it lies above the ground, in metres, and the steepest slope that it follows, so that it does not hang down from a bridge. */
const [LIFT, STEEP] = [0.06, 0.9];
const CORNERS = (CELLS + 1) ** 2;

/** The colour depends only on the place and never on the puddle, so puddles that overlap look like one. */
const POOL = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40,
  // The colour is already multiplied with how solid it is.
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  uniforms: { uNow: { value: 0 }, uSky: { value: new THREE.Color() } },
  vertexShader: /* glsl */ `
    attribute vec2 aSpot; uniform float uNow; varying vec2 vU; varying vec3 vP; varying float vLeft, vSeed;
    void main(){
      float age = uNow - aSpot.y;
      // They spread out quickly, and in the last two seconds the ground soaks them up.
      vLeft = min(min(1.0, 0.6 + age * 1.6), (${OIL.lasts.toFixed(1)} - age) / 2.0);
      vU = uv; vSeed = aSpot.x; vP = position;
      gl_Position = vLeft > 0.0 ? projectionMatrix * viewMatrix * vec4(position, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec2 vU; varying vec3 vP; varying float vLeft, vSeed; uniform vec3 uSky;
    void main(){
      vec2 q = vP.xz;
      float a1 = atan(vU.y, vU.x);
      // A round puddle with a few soft bulges.
      float rim = 0.86 + 0.07 * sin(a1 * 3.0 + vSeed * 9.0) + 0.05 * sin(a1 * 5.0 - vSeed * 5.0);
      float a = smoothstep(0.0, 0.07, vLeft * rim - length(vU));
      // The surface is not quite flat, so the sky lies on it in slow bands.
      vec2 bent = q + 0.7 * vec2(sin(q.y * 0.9 + 1.3), sin(q.x * 0.8));
      float swell = 0.5 + 0.5 * sin(bent.x * 1.5 + bent.y * 0.8 + 0.8 * sin(bent.y * 1.9));
      vec3 eye = normalize(cameraPosition - vP);
      float sky = 0.03 + 0.75 * pow(1.0 - clamp(eye.y, 0.0, 1.0), 4.0);
      // A thin film shows all colours, here and there.
      vec3 film = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + swell * 1.3 + bent.y * 0.12));
      vec3 c = vec3(0.004, 0.003, 0.005) + uSky * sky * smoothstep(0.45, 1.0, swell) + film * 0.035 * smoothstep(0.2, 0.6, swell) * smoothstep(1.0, 0.6, swell);
      c *= a;
      if (a < 0.01) discard;
      gl_FragColor = vec4(c, a * 0.88);
      #include <colorspace_fragment>
    }`,
});
keepWarm([POOL], new THREE.PlaneGeometry().deleteAttribute('normal'));

/** The oil on the road, in one draw call. Each puddle is laid over the ground once, when it is new. */
export class Oil {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** Where each corner is, and for each puddle its seed and when it was spilt. */
  private readonly at = new THREE.BufferAttribute(new Float32Array(MOST * CORNERS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly spot = new THREE.BufferAttribute(new Float32Array(MOST * CORNERS * 2), 2).setUsage(THREE.DynamicDrawUsage);
  /** The newest puddle that is laid already, and how many there have been. New ones take the room of the oldest. */
  private last = -1;
  /** Where the puddles lie that may still catch fire, by their number. */
  private readonly slots = new Map<number, number>();
  private count = 0;

  constructor(private readonly race: Race) {
    const uv = new Float32Array(MOST * CORNERS * 2);
    const index: number[] = [];
    for (let k = 0; k < MOST * CORNERS; k++) {
      const [i, j] = [Math.floor((k % CORNERS) / (CELLS + 1)), k % (CELLS + 1)];
      uv.set([(i / CELLS) * 2 - 1, (j / CELLS) * 2 - 1], k * 2);
      if (i < CELLS && j < CELLS) index.push(k, k + 1, k + CELLS + 1, k + 1, k + CELLS + 2, k + CELLS + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.at);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('aSpot', this.spot);
    geo.setIndex(index);
    geo.setDrawRange(0, 0);
    // Under a sky at night there is little that it could mirror.
    if (race.track.map.look === 'carnival') POOL.uniforms.uSky.value.setRGB(0.15, 0.13, 0.34);
    else POOL.uniforms.uSky.value.setRGB(0.55, 0.62, 0.7);
    this.mesh = new THREE.Mesh(geo, POOL);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  /** Call this once per frame. */
  draw(): void {
    const { pools } = this.race.moves;
    this.mesh.visible = pools.length > 0;
    if (!pools.length) return this.slots.clear();
    POOL.uniforms.uNow.value = this.race.time;
    for (const p of pools) {
      if (p.id > this.last) this.lay(p);
      if (p.lit && this.slots.has(p.id)) this.shorten(p);
    }
    this.mesh.geometry.setDrawRange(0, Math.min(this.count, MOST) * CELLS * CELLS * 6);
  }

  private lay(p: Spot): void {
    const { track } = this.race;
    const slot = this.count++ % MOST;
    const from = slot * CORNERS;
    this.slots.set(p.id, slot);
    this.last = p.id;
    for (let k = from; k < from + CORNERS; k++) {
      const [dx, dz] = [this.mesh.geometry.attributes.uv.getX(k) * SIZE / 2, this.mesh.geometry.attributes.uv.getY(k) * SIZE / 2];
      const [x, z] = [p.pos.x + dx, p.pos.z + dz];
      const most = Math.hypot(dx, dz) * STEEP;
      this.at.setXYZ(k, x, p.pos.y + clamp(track.floorAt(x, p.pos.y + 1, z) - p.pos.y, -most, most) + LIFT, z);
      this.spot.setXY(k, p.pos.x * 0.37 + p.pos.z * 0.73, p.born);
    }
    for (const a of [this.at, this.spot]) {
      a.addUpdateRange(from * a.itemSize, CORNERS * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** Oil that burns is gone sooner. The race has moved the time at which it was spilt, so that it fits. */
  private shorten(p: Spot): void {
    const from = this.slots.get(p.id)! * CORNERS;
    this.slots.delete(p.id);
    for (let k = from; k < from + CORNERS; k++) this.spot.setY(k, p.born);
    this.spot.addUpdateRange(from * 2, CORNERS * 2);
    this.spot.needsUpdate = true;
  }
}
