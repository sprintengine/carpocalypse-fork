import * as THREE from 'three';
import { FIRE, OIL, type Missile, type Moves, type Spot } from '../sim/moves';
import { DT } from '../sim/race';
import { Kit, mat } from './kit';
import type { VehicleModel } from './models';
import { noiseTile } from './rock';
import { keepWarm } from './warm';

/** The bumper of a truck goes up to `high` radians in `up` seconds and is down again after `down`. The nose jumps by `nose` radians around the back wheels, which are at `z`. */
const SWING = { up: 0.09, down: 0.75, high: 1.45, nose: 0.13, z: -1.54, y: -1.1 };

/** Moves the bumper of a truck, `used` seconds after its driver has pressed the button. */
export function swing(model: VehicleModel, used: number): void {
  const t = used < SWING.up ? used / SWING.up : Math.max(0, 1 - (used - SWING.up) / (SWING.down - SWING.up));
  // It falls back slowly at first.
  const up = used < SWING.up ? t : t * t * (3 - 2 * t);
  model.bumper!.rotation.x = -SWING.high * up;
  const nose = -SWING.nose * up;
  const [c, s] = [Math.cos(nose), Math.sin(nose)];
  model.tilt.rotation.x = nose;
  model.tilt.position.set(0, SWING.y - (SWING.y * c - SWING.z * s), SWING.z - (SWING.y * s + SWING.z * c));
}

/** A steel tube with an orange nose and four fins. It points along z. */
function missile(): THREE.Group {
  const k = new Kit();
  const along: [number, number, number] = [Math.PI / 2, 0, 0];
  k.cyl(0.13, 0.9, [0, 0, 0], '#8b8580', 'metal', along, 14);
  k.cyl(0.136, 0.1, [0, 0, 0.28], '#ff7a12', 'paint', along, 14);
  k.add(new THREE.ConeGeometry(0.13, 0.36, 14), '#ff7a12', 'paint', mat([0, 0, 0.63], along));
  for (let i = 0; i < 4; i++) k.add(new THREE.BoxGeometry(0.02, 0.26, 0.3).translate(0, 0.22, -0.34), '#3a3431', 'iron', mat([0, 0, 0], [0, 0, Math.PI / 4 + (i * Math.PI) / 2]));
  k.cyl(0.1, 0.06, [0, 0, -0.48], '#fff3c4', 'glow', along, 12);
  k.add(new THREE.ConeGeometry(0.1, 0.7, 10), '#ffb23a', 'glow', mat([0, 0, -0.85], [-Math.PI / 2, 0, 0]));
  return k.build();
}

/** So many flames can burn at once, and each has so many tongues: on phones and elsewhere. */
const [MOST, TONGUES] = [[60, 2], [150, 4]];

/** The time in the fire. */
const clock = { value: 0 };
/** What the fire looks like: where each corner of a square goes, and which colour it has. */
const burning = (place: string, colour: string): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40,
  // The colour is already multiplied with how solid it is, so light can add up while the hottest part still covers what is behind it.
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  uniforms: { uTile: { value: noiseTile() }, uTime: clock },
  vertexShader: /* glsl */ `
    attribute vec4 iAt; varying vec2 vU; varying vec3 vP; varying float vLeft, vSeed;
    void main(){
      vU = uv * 2.0 - 1.0; vLeft = iAt.w; vSeed = iAt.x * 0.37 + iAt.z * 0.73;
      ${place}
      vP = at;
      gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D uTile; uniform float uTime; varying vec2 vU; varying vec3 vP; varying float vLeft, vSeed;
    void main(){
      ${colour}
      if (a < 0.01) discard;
      gl_FragColor = vec4(c, a * 0.88);
      #include <colorspace_fragment>
    }`,
});
const GLOW = burning(/* glsl */ `
        vec3 at = iAt.xyz + position * 4.6;`, /* glsl */ `
        float d = length(vU);
        // Charred ground that still glows, and light around it.
        float ember = smoothstep(0.35, 0.8, texture2D(uTile, vP.xz * 0.22).r + 0.12 * sin(uTime * 5.0 + vP.x));
        // The light lies on top of the black.
        float burnt = smoothstep(0.85, 0.35, d + 0.3 * (texture2D(uTile, vP.xz * 0.4).g - 0.5)) * vLeft;
        vec3 light = mix(vec3(0.9, 0.12, 0.01), vec3(1.0, 0.42, 0.04), ember) * (smoothstep(1.0, 0.0, d) * 0.3 + burnt * ember * 0.9) * vLeft;
        float a = max(burnt, light.r * 0.5);
        vec3 c = light + vec3(0.02, 0.012, 0.01) * burnt;`);
const FLAME = burning(/* glsl */ `
        // It turns to the camera, but always stands up straight.
        vec3 side = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
        float grow = 0.75 + 0.5 * fract(iAt.x * 3.7 + iAt.z * 1.9);
        vec3 at = iAt.xyz + side * position.x * 1.15 * grow + vec3(0.0, (position.y * 1.5 * grow - 0.1) * (0.35 + 0.65 * iAt.w), 0.0);`, /* glsl */ `
        float y = vU.y * 0.5 + 0.5, seed = fract(vSeed) * 9.0;
        float n = texture2D(uTile, vec2(vU.x * 0.06 + seed, y * 0.09 - uTime * 0.16 + seed)).r;
        float m = texture2D(uTile, vec2(vU.x * 0.13 - seed, y * 0.16 - uTime * 0.3)).g;
        // Wide below and pointed above, with an edge that the noise eats into.
        float x = abs(vU.x + (n - 0.5) * 1.3 * y);
        float heat = (1.0 - x / mix(0.8, 0.12, y * y)) * 0.8 + (m - 0.5) * 1.1 + (1.0 - y) * 0.35 - y * 0.25;
        heat *= smoothstep(1.0, 0.75, y) * smoothstep(1.0, 0.7, abs(vU.x)) * smoothstep(0.0, 0.1, y);
        // Right in front of the camera it would hide the road.
        float a = smoothstep(0.1, 0.4, heat) * smoothstep(0.0, 0.3, vLeft) * smoothstep(2.0, 7.0, distance(vP, cameraPosition));
        // The dark red edge keeps the tongues apart where many of them stand behind each other.
        vec3 c = mix(vec3(0.55, 0.02, 0.0), vec3(1.0, 0.24, 0.01), smoothstep(0.2, 0.6, heat));
        c = mix(c, vec3(1.0, 0.7, 0.16), smoothstep(0.7, 1.15, heat)) * a;`);
/** Oil on the road. Its colour depends only on the place and never on the puddle, so puddles that overlap look like one. */
const POOL = burning(/* glsl */ `
        vec3 at = iAt.xyz + position * 6.0;`, /* glsl */ `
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
        vec3 c = vec3(0.004, 0.003, 0.005) + vec3(0.55, 0.62, 0.7) * sky * smoothstep(0.45, 1.0, swell) + film * 0.035 * smoothstep(0.2, 0.6, swell) * smoothstep(1.0, 0.6, swell);
        c *= a;`);
keepWarm([GLOW, FLAME, POOL], new THREE.PlaneGeometry().deleteAttribute('normal'));

/** The missiles in the air, and the fire and the oil on the road. */
export class MoveModels {
  readonly group = new THREE.Group();
  private readonly shape = missile();
  private readonly spare: THREE.Group[] = [];
  private readonly shown = new Map<number, THREE.Group>();
  private readonly most: number;
  private readonly tongues: number;
  /** Where each flame is and how much of it is left, once for the glow on the ground and once for every tongue. */
  private readonly glow: THREE.InstancedBufferAttribute;
  private readonly fire: THREE.InstancedBufferAttribute;
  /** The same for each puddle of oil. */
  private readonly oil: THREE.InstancedBufferAttribute;
  private readonly meshes: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>[];

  constructor(private readonly moves: Moves, few: boolean) {
    [this.most, this.tongues] = few ? [MOST[0], TONGUES[0]] : [MOST[1], TONGUES[1]];
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(this.most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.fire = new THREE.InstancedBufferAttribute(new Float32Array(this.most * this.tongues * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.oil = new THREE.InstancedBufferAttribute(new Float32Array(this.most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.meshes = [
      this.layer(this.glow, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), GLOW),
      this.layer(this.fire, new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), FLAME),
      this.layer(this.oil, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), POOL),
    ];
    this.group.add(...this.meshes);
  }

  /** One draw call for all flames. */
  private layer(at: THREE.InstancedBufferAttribute, quad: THREE.PlaneGeometry, look: THREE.ShaderMaterial): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    geo.setAttribute('iAt', at);
    geo.instanceCount = 0;
    const mesh = new THREE.Mesh(geo, look);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.visible = false;
    return mesh;
  }

  /** Call this once per frame. `t` says how far the frame is between the last two steps. */
  draw(t: number): void {
    this.fly(this.moves.missiles, (t - 1) * DT);
    this.burn(this.moves.flames);
    this.spill(this.moves.pools);
  }

  private fly(list: readonly Missile[], late: number): void {
    for (const [id, model] of this.shown) {
      if (list.some((m) => m.id === id)) continue;
      model.visible = false;
      this.spare.push(model);
      this.shown.delete(id);
    }
    for (const m of list) {
      let model = this.shown.get(m.id);
      if (!model) {
        this.shown.set(m.id, (model = this.spare.pop() ?? this.shape.clone()));
        model.visible = true;
        this.group.add(model);
      }
      const { pos, vel } = m;
      model.position.set(pos.x + vel.x * late, pos.y + vel.y * late, pos.z + vel.z * late);
      model.rotation.set(-Math.atan2(vel.y, Math.hypot(vel.x, vel.z)), Math.atan2(vel.x, vel.z), m.age * 7, 'YXZ');
    }
  }

  private burn(list: readonly Spot[]): void {
    const shown = list.slice(-this.most);
    this.meshes[0].visible = this.meshes[1].visible = shown.length > 0;
    if (!shown.length) return;
    clock.value = (performance.now() / 1000) % 1000;
    shown.forEach((f, i) => {
      // They flare up at once, and the last second and a half they die down.
      const left = Math.min(1, f.age * 6, (FIRE.burns - f.age) / 1.5);
      this.glow.setXYZW(i, f.pos.x, f.pos.y + 0.08, f.pos.z, left);
      for (let k = 0; k < this.tongues; k++) {
        const a = f.id * 2.4 + (k * Math.PI * 2) / this.tongues;
        this.fire.setXYZW(i * this.tongues + k, f.pos.x + Math.cos(a) * 0.65, f.pos.y, f.pos.z + Math.sin(a) * 0.65, left);
      }
    });
    this.glow.needsUpdate = this.fire.needsUpdate = true;
    this.meshes[0].geometry.instanceCount = shown.length;
    this.meshes[1].geometry.instanceCount = shown.length * this.tongues;
  }

  private spill(list: readonly Spot[]): void {
    const shown = list.slice(-this.most);
    const pool = this.meshes[2];
    pool.visible = shown.length > 0;
    // They spread out quickly, and in the last two seconds the ground soaks them up.
    shown.forEach((p, i) => this.oil.setXYZW(i, p.pos.x, p.pos.y + 0.06, p.pos.z, Math.min(1, 0.6 + p.age * 1.6, (OIL.lasts - p.age) / 2)));
    this.oil.needsUpdate = true;
    pool.geometry.instanceCount = shown.length;
  }

  dispose(): void {
    // The shapes go with the group that this is in, but the missile that the others are copies of may never have been in it.
    this.shape.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.meshes) m.geometry.dispose();
  }
}
