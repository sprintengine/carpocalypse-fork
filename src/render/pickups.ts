import * as THREE from 'three';
import { clamp, smoothstep } from '../sim/noise';
import { DOOM, PICKUP, pieceAt, type Pickup, type Pickups, type Strike, type Theme } from '../sim/pickups';
import { DT, type Race } from '../sim/race';
import { add, v3, type V3 } from '../sim/vec';
import { molten, rubble, type Noises } from './calamity';
import type { Particles } from './fx';
import { boulderGeometry, noiseTile } from './rock';
import { keepWarm } from './warm';

/** What they look like from far away: red fills up the special move, violet is a disaster, gold is a stronger boost, and green is a bomb. */
const COLOUR: Record<Pickup, string> = { charge: '#ff1a1a', doom: '#a02bff', gold: '#ffa800', bomb: '#6dff2a' };
const { sin, PI, random } = Math;
const any = (n: number): number => (random() - 0.5) * 2 * n;
const times = (rate: number, dt: number): number => Math.floor(rate * dt + random());

const clock = { value: 0 };
const VERTEX = /* glsl */ `
  varying vec2 vU; varying vec3 vP, vN;
  void main(){
    vU = uv; vN = normalize(mat3(modelMatrix) * normal);
    vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
/** Light in the air. It is not simply added to what is behind it, because then nobody would see it in front of snow. */
const light = (fragment: string): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -20,
  uniforms: { uT: clock, uColour: { value: new THREE.Color() }, uLevel: { value: 1 }, uTile: { value: noiseTile() } },
  vertexShader: VERTEX,
  fragmentShader: /* glsl */ `
    varying vec2 vU; varying vec3 vP, vN; uniform float uT, uLevel; uniform vec3 uColour; uniform sampler2D uTile;
    void main(){
      ${fragment}
      gl_FragColor = vec4(c, a);
      #include <colorspace_fragment>
    }`,
});
/** The beam that stands on the road, with lines that run up through it. */
const BEAM = light(/* glsl */ `
      float line = 0.65 + 0.35 * sin(vU.y * 60.0 - uT * 9.0);
      // At its upper edge a pixel can lie just past the end, and the power of a number below zero would leave a black line there.
      float low = max(1.0 - vU.y, 0.0);
      float a = pow(low, 1.3) * 0.85 * line * uLevel;
      vec3 c = mix(uColour, vec3(1.0), 0.25 * pow(low, 5.0));`);
/** The ring on the road below it. What is away leaves a faint one, which fills up until it is back. */
const RING = light(/* glsl */ `
      float d = length(vU - 0.5) * 2.0;
      float rim = smoothstep(0.78, 0.86, d) * smoothstep(1.0, 0.94, d);
      float run = smoothstep(0.35, 0.5, fract(d * 2.0 - uT * 0.9)) * smoothstep(0.8, 0.2, d);
      float round = atan(vU.y - 0.5, vU.x - 0.5) / 6.2832 + 0.5;
      float full = step(1.0, uLevel);
      float a = max(rim * mix(0.12 + 0.5 * step(round, uLevel), 1.0, full), (0.28 + run * 0.4) * full * smoothstep(1.0, 0.8, d));
      vec3 c = mix(uColour, vec3(1.0), 0.35 * rim * full);`);
/** The thing itself, bright at its edges. */
const HOLO = light(/* glsl */ `
      float edge = 1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vP)));
      float line = 0.8 + 0.2 * sin(vP.y * 42.0 - uT * 12.0);
      vec3 c = mix(uColour, vec3(1.0), 0.12 + 0.65 * edge * edge) * line;
      float a = (0.72 + 0.28 * edge) * uLevel;`);
/** A warning on the road where something is about to land. */
const MARK = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40,
  uniforms: { uT: clock },
  vertexShader: /* glsl */ `
    attribute vec4 iAt; attribute vec3 iUp; varying vec2 vU; varying float vL;
    void main(){
      vU = uv * 2.0 - 1.0; vL = iAt.w;
      // It lies on the slope of the road.
      vec3 at = iAt.xyz + vec3(position.x, -(iUp.x * position.x + iUp.z * position.z) / iUp.y, position.z) * 5.6;
      gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec2 vU; varying float vL; uniform float uT;
    void main(){
      float d = length(vU);
      // One ring closes in on the other, and they meet when it lands.
      float still = smoothstep(0.42, 0.47, d) * smoothstep(0.56, 0.51, d);
      float r = mix(1.0, 0.5, vL);
      float closing = smoothstep(r - 0.09, r - 0.04, d) * smoothstep(r, r - 0.03, d);
      float a = max(max(still, closing), smoothstep(0.5, 0.42, d) * (0.45 + 0.4 * vL)) * smoothstep(0.0, 0.12, vL);
      gl_FragColor = vec4(mix(vec3(0.85, 0.0, 0.0), vec3(1.0, 0.95, 0.85), max(still, closing)), a);
      #include <colorspace_fragment>
    }`,
});

/** A flash of lightning. */
function bolt(): THREE.BufferGeometry {
  const s = new THREE.Shape(([[0.18, 1], [-0.55, -0.12], [-0.05, -0.12], [-0.2, -1], [0.55, 0.22], [0.06, 0.22]] as const).map(([x, y]) => new THREE.Vector2(x * 1.05, y * 1.05).multiplyScalar(1.2)));
  return new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 1 }).translate(0, 0, -0.11);
}
/** Two arrows that point up, one above the other, like those on a double strip. */
function arrows(): THREE.BufferGeometry {
  const s = [0.2, -1].map((y) => new THREE.Shape([[0, 1.05], [0.95, 0.2], [0.95, -0.3], [0, 0.5], [-0.95, -0.3], [-0.95, 0.2]].map(([x, up]) => new THREE.Vector2(x, y + up))));
  return new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 1 }).translate(0, 0.35, -0.25);
}
const ARROWS = arrows();
const BOLT = bolt();
const ROCK = boulderGeometry(4, true).scale(0.62, 0.62, 0.62);
ROCK.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(ROCK.attributes.position.count * 2), 2));
/** Three flames that trail behind the rock, and the ring around it. */
const TAIL = new THREE.ConeGeometry(0.42, 1.5, 7, 1, true).translate(0, 1.05, 0);
/** A round bomb and its fuse. */
const BALL = new THREE.SphereGeometry(0.85, 18, 12);
const WICK = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0.8, 0], [0, 1.15, 0], [0.22, 1.4, 0], [0.55, 1.45, 0]].map((p) => new THREE.Vector3(...p))), 12, 0.12, 7);
const HOOP = new THREE.TorusGeometry(1.15, 0.05, 6, 36);
const TUBE = new THREE.CylinderGeometry(1.7, 1.35, 5.5, 28, 1, true).translate(0, 2.75, 0);
const DISC = new THREE.PlaneGeometry(4.6, 4.6, 6, 6).rotateX(-PI / 2);
const QUAD = new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2);
keepWarm([BEAM, RING, HOLO], TUBE);
keepWarm([MARK], QUAD);

interface Shown { group: THREE.Group; icon: THREE.Group; beam: THREE.ShaderMaterial; ring: THREE.ShaderMaterial; holo: THREE.ShaderMaterial; level: number; own: THREE.BufferGeometry }

/** So many pieces can come down at once, where the road has several ways. */
const MOST = 32;
/** What flies off a piece in the air, and from the road where it lands. */
const DUST: Record<Exclude<Theme, 'rocks'>, { trail: string[]; cloud: string; bits: string; glows: boolean }> = {
  logs: { trail: ['#5f9a34', '#8ab84a'], cloud: '#a08a68', bits: '#5d3419', glows: false },
  snow: { trail: ['#f3f8ff', '#c6d6ee'], cloud: '#f3f8ff', bits: '#ffffff', glows: false },
  lava: { trail: ['#ff6a14', '#ffb63a'], cloud: '#54433c', bits: '#ff8a22', glows: true },
};

/** A piece of a tree trunk, which lies along x. */
function log(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.78, 0.92, 6.4, 14, 6).toNonIndexed().rotateZ(PI / 2);
  const p = geo.attributes.position;
  const colours = new Float32Array(p.count * 3);
  const [bark, wood, c] = [new THREE.Color('#5a3820'), new THREE.Color('#d2a468'), new THREE.Color()];
  for (let i = 0; i < p.count; i++) {
    const end = Math.abs(p.getX(i)) > 3.19 && Math.abs(p.getX(i - (i % 3)) - p.getX(i - (i % 3) + 1)) < 0.01 && Math.abs(p.getX(i - (i % 3)) - p.getX(i - (i % 3) + 2)) < 0.01;
    const a = Math.atan2(p.getZ(i), p.getY(i));
    c.copy(end ? wood : bark).multiplyScalar(end ? 1 : 0.8 + 0.35 * sin(a * 7 + p.getX(i)));
    c.toArray(colours, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  return geo;
}

/** What people can pick up on the road, and the disasters that they call down with it. */
export class PickupModels {
  readonly group = new THREE.Group();
  private readonly shown: Shown[];
  private readonly pieces: THREE.Mesh[];
  private readonly heat = { value: 1.4 };
  private readonly stuff: THREE.Material;
  private readonly marks: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly iAt = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly iUp = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private strike: Strike | null = null;
  private was = 0;
  private frames = 0;
  private readonly broken = new Set<number>();

  /** `mine` is the racer that this player drives, or -1 when nobody plays. */
  constructor(private readonly race: Race, private readonly pickups: Pickups, private readonly mine: number, private readonly fx: Particles, private readonly lean: boolean, private readonly noises: Noises | null) {
    this.shown = pickups.places.map((p) => this.build(p.what, p));
    const { theme } = pickups;
    this.stuff = theme === 'rocks' ? rubble(race.track).rock() : theme === 'lava' ? molten(this.heat)
      : new THREE.MeshStandardMaterial(theme === 'snow' ? { color: '#dce8fa', roughness: 0.9, vertexColors: true, emissive: '#7f9fd0', emissiveIntensity: 0.12 } : { roughness: 0.95, vertexColors: true });
    const size = { rocks: 1.85, logs: 1, snow: 2.15, lava: 1.6 }[theme];
    const shapes = theme === 'logs' ? [log()] : [0, 1, 2].map((i) => boulderGeometry(i + 1, lean).scale(size, size, size));
    this.pieces = Array.from({ length: MOST }, (_, i) => {
      const m = new THREE.Mesh(shapes[i % shapes.length], this.stuff);
      m.castShadow = m.receiveShadow = true;
      m.visible = false;
      return m;
    });
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = QUAD.index;
    geo.setAttribute('position', QUAD.attributes.position);
    geo.setAttribute('uv', QUAD.attributes.uv);
    geo.setAttribute('iAt', this.iAt);
    geo.setAttribute('iUp', this.iUp);
    geo.instanceCount = 0;
    this.marks = new THREE.Mesh(geo, MARK);
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 2;
    this.group.add(...this.shown.map((s) => s.group), ...this.pieces, this.marks);
  }

  private build(what: Pickup, at: V3): Shown {
    const group = new THREE.Group();
    const icon = new THREE.Group();
    const [beam, ring, holo] = [BEAM, RING, HOLO].map((m) => {
      const own = m.clone();
      own.uniforms.uT = clock;
      own.uniforms.uColour.value = new THREE.Color(COLOUR[what]);
      return own;
    });
    if (what === 'bomb') icon.add(new THREE.Mesh(BALL, holo), new THREE.Mesh(WICK, holo));
    else if (what !== 'doom') {
      // Red in front of red would not be seen, nor gold in front of gold.
      holo.uniforms.uColour.value.set(what === 'gold' ? '#ffc21f' : '#ffb3a0');
      icon.add(new THREE.Mesh(what === 'gold' ? ARROWS : BOLT, holo));
      if (what === 'charge') {
        // Two of them, crossed, so that one always faces the road. Crossed arrows would look like a tree.
        const other = new THREE.Mesh(BOLT, holo);
        other.rotation.y = PI / 2;
        icon.add(other);
      }
    }
    else {
      icon.add(new THREE.Mesh(ROCK, holo), new THREE.Mesh(HOOP, holo));
      const tail = new THREE.Mesh(TAIL, holo);
      tail.rotation.z = -0.55;
      icon.add(tail);
    }
    icon.position.y = 1.75;
    // The ring lies on the road, however steep that is.
    const own = DISC.clone();
    const p = own.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, this.race.track.floorAt(at.x + p.getX(i), at.y + 1, at.z + p.getZ(i)) + 0.08 - at.y);
    const disc = new THREE.Mesh(own, ring);
    disc.renderOrder = 1;
    const tube = new THREE.Mesh(TUBE, beam);
    tube.renderOrder = 2;
    icon.children.forEach((c) => (c.renderOrder = 3));
    group.add(disc, tube, icon);
    group.position.set(at.x, at.y, at.z);
    return { group, icon, beam, ring, holo, level: 0, own };
  }

  /** Call this once per frame. `part` says how far the frame is between the last two steps. It returns how much the camera shakes. */
  draw(part: number, dt: number, eye: THREE.Vector3): number {
    const { race, pickups } = this;
    const time = race.time - DT * (1 - part);
    clock.value = (performance.now() / 1000) % 1000;
    const me = race.racers[this.mine];
    this.shown.forEach((s, i) => {
      const { what } = pickups.places[i];
      s.group.visible = eye.distanceToSquared(s.group.position) < 320 ** 2;
      if (!s.group.visible) return;
      const up = pickups.up(i);
      // It is dim while this player cannot have it.
      const want = !up ? 0 : me && !pickups.mayTake(me, what) ? 0.3 : 1;
      s.level += (want - s.level) * (1 - Math.exp(-dt * (up ? 6 : 22)));
      const { at } = pickups.taken[i];
      s.ring.uniforms.uLevel.value = up ? 1 : clamp(at === null ? time / PICKUP[what].from : (time - at) / PICKUP[what].again, 0, 0.99);
      s.beam.uniforms.uLevel.value = s.holo.uniforms.uLevel.value = s.level;
      s.icon.visible = s.level > 0.02;
      s.icon.scale.setScalar(0.4 + 0.6 * Math.min(1, s.level * 2));
      s.icon.rotation.y = clock.value * 2.2;
      s.icon.position.y = 1.75 + sin(clock.value * 2.6 + i) * 0.14;
    });
    return this.fall(time, dt, eye);
  }

  private fall(time: number, dt: number, eye: THREE.Vector3): number {
    const s = this.pickups.strike;
    // The shader of the pieces gets ready during the countdown, so that nothing jerks later.
    const first = this.frames++ < 4;
    if (first) for (const m of this.pieces.slice(0, 1)) {
      m.visible = true;
      m.frustumCulled = false;
      m.scale.setScalar(0.001);
    }
    if (s !== this.strike) {
      if (!s) this.noises?.quake(0);
      this.strike = s;
      this.was = -1;
      this.broken.clear();
      this.iAt.array.fill(0);
    }
    if (!s) {
      if (!first) for (const m of this.pieces) m.visible = false;
      this.marks.geometry.instanceCount = 0;
      return 0;
    }
    const t = time - s.since;
    const { theme } = this.pickups;
    const look = theme === 'rocks' ? { ...rubble(this.race.track), glows: false } : DUST[theme];
    const few = this.lean ? 0.4 : 1;
    const { fx } = this;
    let [shake, near, n] = [0, 0, 0];
    this.pieces.forEach((m, i) => {
      const q = s.pieces[i];
      const at = q && !s.broken.has(i) ? pieceAt(q, t) : null;
      m.visible = !!at;
      if (!q) return;
      const past = t - q.hit;
      const far = eye.distanceTo(q.to as THREE.Vector3);
      const close = clamp(1.15 - far / 220, 0, 1);
      near = Math.max(near, close);
      if (past < 0) {
        const { x, y, z } = q.to;
        const { track } = this.race;
        const high = (dx: number, dz: number): number => track.floorAt(x + dx, y + 1, z + dz);
        this.iAt.setXYZW(n, x, high(0, 0) + 0.1, z, clamp(t / q.hit, 0.02, 1));
        this.iUp.setXYZ(n++, high(-1, 0) - high(1, 0), 2, high(0, -1) - high(0, 1));
      }
      if (at) {
        m.frustumCulled = true;
        const going = past < 0;
        // Whatever is left sinks away at the end.
        const left = 1 - smoothstep(DOOM.lies - 0.3, DOOM.lies, past);
        m.scale.setScalar(Math.max(0.001, left));
        m.position.set(at.x, at.y - (1 - left) * 1.2, at.z);
        const spin = Math.min(t, q.hit) * (theme === 'logs' ? 3 : 5.5) + i;
        if (theme === 'logs') m.rotation.set(spin, Math.atan2(-q.along.z, q.along.x), going ? sin(t * 4 + i) * 0.5 * clamp(-past * 2, 0, 1) : 0, 'YZX');
        else m.rotation.set(spin, i * 1.7, spin * 0.6);
        // So close to the camera the smoke would hide everything.
        if (going && eye.distanceTo(at as THREE.Vector3) > 12 && far < 260) for (let k = times(34 * few, dt); k > 0; k--) {
          fx.emit(add(at, v3(any(1.4), any(1.4), any(1.4))), v3(any(1), 1, any(1)), { kind: look.glows ? 'glow' : 'dust', colour: look.trail[k % 2], size: look.glows ? 2.6 : 2, life: look.glows ? 0.6 : 0.9, alpha: 0.7, grow: look.glows ? -0.6 : 1.6 });
        }
      }
      if (this.was < q.hit && t >= q.hit && t - this.was < 0.5) {
        this.noises?.blast(close * 0.8);
        if (theme === 'logs' && i % 2) this.noises?.crack(close * 0.7);
        if (far < 260) {
          fx.burst(q.to, Math.round(12 * few), 7, 4, { colour: look.cloud, size: 3, life: 1.3, alpha: 0.6, grow: 1.9 });
          fx.burst(q.to, Math.round(18 * few), 8, 8, { kind: look.glows ? 'glow' : 'drop', colour: look.bits, size: look.glows ? 0.8 : 0.42, life: 1.1, alpha: 1, gravity: 13, grow: look.glows ? -0.3 : 0 });
        }
      }
      if (past > 0) shake = Math.max(shake, Math.exp(-past * 6) * clamp(1.1 - far / 90, 0, 1));
      // It bursts on whoever it has hit, and falls apart by itself otherwise.
      if (!this.broken.has(i) && (s.broken.has(i) || past > DOOM.lies - 0.25)) {
        this.broken.add(i);
        if (far < 260) fx.burst(q.to, Math.round(16 * few), 7, 6, { kind: 'drop', colour: look.glows ? '#2b2322' : look.bits, size: 0.5, life: 1.2, alpha: 1, gravity: 13, grow: 0 });
      }
    });
    this.heat.value = 1.4;
    this.iAt.needsUpdate = this.iUp.needsUpdate = true;
    this.marks.geometry.instanceCount = n;
    this.was = t;
    this.noises?.quake(near * 0.7 * smoothstep(0, 0.5, t) * (1 - smoothstep(s.end - 2, s.end - 0.6, t)));
    return shake * 0.5;
  }

  dispose(): void {
    this.noises?.quake(0);
    for (const s of this.shown) {
      s.own.dispose();
      for (const m of [s.beam, s.ring, s.holo]) m.dispose();
    }
    // The rock of the canyon belongs to everybody.
    if (this.pickups.theme !== 'rocks') this.stuff.dispose();
    new Set(this.pieces.map((m) => m.geometry)).forEach((g) => g.dispose());
    this.marks.geometry.dispose();
  }
}
