import * as THREE from 'three';
import { seen } from '../sim/glide';
import { BARRELS, FIRE, OIL, RING, type Missile, type Moves } from '../sim/moves';
import { DT, type Race } from '../sim/race';
import { Kit, mat } from './kit';
import type { VehicleModel } from './models';
import { Oil } from './oil';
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

/** The truck slams the ground: all of it drops at once and comes back up on its springs, for `seconds`. The nose goes down by `nose` radians. */
const STOMP = { seconds: 0.55, down: 0.26, nose: 0.07 };
export function stomp(model: VehicleModel, used: number): void {
  const t = Math.min(1, used / STOMP.seconds);
  const down = (1 - t) ** 2 * Math.cos(t * 7);
  model.tilt.position.set(0, -STOMP.down * down, 0);
  model.tilt.rotation.x = STOMP.nose * down;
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

/** A red barrel with two hoops, on its side. */
function barrel(): THREE.Group {
  const k = new Kit();
  const lie: [number, number, number] = [0, 0, Math.PI / 2];
  k.cyl(BARRELS.high * 0.9, 1.25, [0, 0, 0], '#c22a17', 'paint', lie, 18);
  for (const x of [-0.6, -0.2, 0.2, 0.6]) k.cyl(BARRELS.high * 0.95, 0.07, [x, 0, 0], '#8b8580', 'metal', lie, 18);
  for (let i = 0; i < 3; i++) k.box([0.34, 0.16, 0.16], [0, Math.cos(i * 2.1) * BARRELS.high * 0.86, Math.sin(i * 2.1) * BARRELS.high * 0.86], '#ffd21f', 'glow', [-i * 2.1, 0, 0], 0);
  return k.build();
}

/** Copies of one shape for things that come and go. */
class Pool {
  private readonly spare: THREE.Group[] = [];
  private readonly shown = new Map<number, THREE.Group>();

  constructor(private readonly group: THREE.Group, private readonly shape: THREE.Group) {}

  /** Puts one copy in the place of each thing in the list. */
  show<T extends { id: number }>(list: readonly T[], place: (model: THREE.Group, of: T) => void): void {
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
      place(model, m);
    }
  }

  dispose(): void {
    // The copies go with the group, but the first shape may never have been in it.
    this.shape.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }
}

/** The fire around a car: so many tongues, on phones and elsewhere, and so many cars can have it at once. */
const [AROUND, CARS] = [[12, 22], 4];
/** So many barrels show their flame. */
const MANY = 12;
/** So many flames can burn at once, on phones and elsewhere. */
const MOST = [70, 190];
/** Each of them has so many tongues, on phones and elsewhere. */
const TONGUES = [2, 4];
/** The tongues of a flame stand this far from its middle, in metres: on the road and on burning oil. */
const APART = [0.65, 1.5];
/** So many tongues can burn on tyres: on phones and elsewhere. */
const TYRES = [24, 96];
/** A tongue on a burning tyre. `seed` makes it flicker in its own way, and `left` is how much of the fire is left. Above 1 it is taller. */
export interface Torch { x: number; y: number; z: number; seed: number; left: number }

/** The time in the fire. */
const clock = { value: 0 };
/** What the fire looks like: where each corner of a square goes, and which colour it has. */
const burning = (place: string, colour: string): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40,
  // The colour is already multiplied with how solid it is, so light can add up while the hottest part still covers what is behind it.
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  uniforms: { uTile: { value: noiseTile() }, uTime: clock },
  vertexShader: /* glsl */ `
    attribute vec4 iAt; attribute float iSeed; varying vec2 vU; varying vec3 vP; varying float vLeft, vSeed;
    void main(){
      vU = uv * 2.0 - 1.0; vLeft = iAt.w; vSeed = iSeed;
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
        float grow = 0.75 + 0.5 * fract(iSeed * 7.3);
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
keepWarm([GLOW, FLAME], new THREE.PlaneGeometry().deleteAttribute('normal'));

/** Where each light is, how much of it is left, and what makes it flicker. */
interface Lights { at: THREE.InstancedBufferAttribute; seed: THREE.InstancedBufferAttribute }
const lights = (n: number): Lights => {
  const [at, seed] = [4, 1].map((size) => new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage));
  return { at, seed };
};
const light = ({ at, seed }: Lights, i: number, x: number, y: number, z: number, left: number, flicker: number): void => {
  at.setXYZW(i, x, y, z, left);
  seed.setX(i, flicker);
};

/** The missiles in the air, the barrels, and the fire and the oil on the road. */
export class MoveModels {
  readonly group = new THREE.Group();
  private readonly moves: Moves;
  private readonly rockets = new Pool(this.group, missile());
  private readonly barrels = new Pool(this.group, barrel());
  private readonly around: number;
  private readonly most: number;
  private readonly tongues: number;
  /** Where each flame is and how much of it is left, once for the glow on the ground and once for every tongue. */
  private readonly glow: Lights;
  private readonly fire: Lights;
  private readonly tyres: number;
  private readonly oil: Oil;
  private readonly meshes: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>[];

  constructor(private readonly race: Race, few: boolean) {
    this.moves = race.moves;
    this.oil = new Oil(race);
    [this.most, this.tongues] = few ? [MOST[0], TONGUES[0]] : [MOST[1], TONGUES[1]];
    this.tyres = TYRES[few ? 0 : 1];
    this.around = AROUND[few ? 0 : 1];
    this.glow = lights(this.most);
    this.fire = lights(this.most * this.tongues + this.tyres + this.around * CARS + MANY);
    this.meshes = [
      this.layer(this.glow, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), GLOW),
      this.layer(this.fire, new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), FLAME),
    ];
    this.group.add(...this.meshes, this.oil.mesh);
  }

  /** One draw call for all flames. */
  private layer({ at, seed }: Lights, quad: THREE.PlaneGeometry, look: THREE.ShaderMaterial): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    geo.setAttribute('iAt', at);
    geo.setAttribute('iSeed', seed);
    geo.instanceCount = 0;
    const mesh = new THREE.Mesh(geo, look);
    mesh.frustumCulled = false;
    // Oil lies below it, also oil that burns.
    mesh.renderOrder = 3;
    mesh.visible = false;
    return mesh;
  }

  /** Call this once per frame. `t` says how far the frame is between the last two steps. */
  draw(t: number, torches: readonly Torch[]): void {
    const late = (t - 1) * DT;
    this.fly(this.moves.missiles, late);
    this.barrels.show(this.moves.barrels, (model, { pos, vel, age }) => {
      model.position.set(pos.x + vel.x * late, pos.y + vel.y * late, pos.z + vel.z * late);
      model.rotation.set((age * Math.hypot(vel.x, vel.z)) / BARRELS.high, Math.atan2(vel.x, vel.z), 0, 'YXZ');
    });
    this.burn([...torches.slice(0, this.tyres), ...this.rings(), ...this.moves.barrels.slice(-MANY).map(({ id, pos, vel }): Torch => ({ x: pos.x + vel.x * late, y: pos.y, z: pos.z + vel.z * late, seed: id * 1.7, left: 1 }))]);
    this.oil.draw();
  }

  private fly(list: readonly Missile[], late: number): void {
    this.rockets.show(list, (model, { pos, vel, age, small }) => {
      model.position.set(pos.x + vel.x * late, pos.y + vel.y * late, pos.z + vel.z * late);
      model.rotation.set(-Math.atan2(vel.y, Math.hypot(vel.x, vel.z)), Math.atan2(vel.x, vel.z), age * 7, 'YXZ');
      model.scale.setScalar(small ? 0.7 : 1);
    });
  }

  /** The tongues of the fire around cars. They go round slowly, and flare up and die down. */
  private rings(): Torch[] {
    const { racers } = this.race;
    return racers.filter((r) => this.moves.ringed(r)).slice(0, CARS).flatMap((r) => {
      const { pos } = seen(r);
      const { half, boxY } = r.vehicle.spec;
      const left = Math.min(1.25, r.used * 8, (RING.seconds - r.used) * 2.5);
      const way = Math.atan2(r.vehicle.fwd.x, r.vehicle.fwd.z);
      return Array.from({ length: this.around }, (_, i): Torch => {
        const a = (i / this.around) * Math.PI * 2 + r.used * 1.6;
        const [x, z] = [Math.sin(a) * (half.x + RING.reach * 0.55), Math.cos(a) * (half.z + RING.reach * 0.45)];
        return { x: pos.x + x * Math.cos(way) + z * Math.sin(way), y: pos.y + boxY - half.y - 0.5, z: pos.z + z * Math.cos(way) - x * Math.sin(way), seed: i * 1.31 + r.id, left };
      });
    });
  }

  private burn(torches: readonly Torch[]): void {
    const { flames, pools } = this.moves;
    const oil = pools.filter((p) => p.lit);
    // What does not fit is oil, because it burns in long trails that still show without a part of them.
    const shown = [...oil, ...flames].slice(-this.most);
    this.meshes[0].visible = shown.length > 0;
    this.meshes[1].visible = shown.length + torches.length > 0;
    if (!this.meshes[1].visible) return;
    clock.value = (performance.now() / 1000) % 1000;
    shown.forEach((f, i) => {
      // They flare up at once, and the last second and a half they die down.
      const left = f.lit ? Math.min(1, (this.race.time - f.lit.at) * 6, (OIL.lasts - f.age) / 1.5) : Math.min(1, f.age * 6, (FIRE.burns - f.age) / 1.5);
      light(this.glow, i, f.pos.x, f.pos.y + 0.08, f.pos.z, left, f.pos.x * 0.37 + f.pos.z * 0.73);
      for (let k = 0; k < this.tongues; k++) {
        const a = f.id * 2.4 + (k * Math.PI * 2) / this.tongues;
        const far = APART[f.lit ? 1 : 0];
        const [x, z] = [f.pos.x + Math.cos(a) * far, f.pos.z + Math.sin(a) * far];
        light(this.fire, i * this.tongues + k, x, f.pos.y, z, left, x * 0.37 + z * 0.73);
      }
    });
    const first = shown.length * this.tongues;
    torches.forEach((q, i) => light(this.fire, first + i, q.x, q.y, q.z, q.left, q.seed));
    for (const l of [this.glow, this.fire]) l.at.needsUpdate = l.seed.needsUpdate = true;
    this.meshes[0].geometry.instanceCount = shown.length;
    this.meshes[1].geometry.instanceCount = first + torches.length;
  }

  dispose(): void {
    this.rockets.dispose();
    this.barrels.dispose();
    for (const m of this.meshes) m.geometry.dispose();
    this.oil.mesh.geometry.dispose();
  }
}
