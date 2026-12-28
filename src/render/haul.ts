import * as THREE from 'three';
import { CREWS } from '../sim/crew';
import type { Heist } from '../sim/heist';
import type { Tank } from '../sim/tank';
import { SPECS } from '../sim/vehicle';
import type { Actors } from './actors';
import { light } from './marks';

/** How high the light over a checkpoint is, in metres. */
const HIGH = 16;
/** All of them are green, so that the driver only has to know one thing: go to the green light. */
const GREEN = '#3dff7a';

/** The arrows at the back of the tanker: how wide and how high they are, in metres. */
const ARROWS = { wide: 1.9, high: 1.7 };

/** Three arrows that run upwards, which is forward for whoever is behind them. Whoever pushes is right in front of them, so they show through that Jeep. They are faint until somebody pushes, and then they are bright and quick. */
const arrows = (): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false,
  uniforms: { uColour: { value: new THREE.Color() }, uRun: { value: 0 }, uPush: { value: 0 } },
  vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform vec3 uColour; uniform float uRun, uPush; varying vec2 vAt;
    void main() {
      float up = vAt.y * 3.0 + abs(vAt.x - 0.5) * 1.7 - uRun;
      float line = smoothstep(0.38, 0.44, fract(up)) * (1.0 - smoothstep(0.86, 0.92, fract(up)));
      float edge = smoothstep(0.0, 0.12, vAt.y) * smoothstep(1.0, 0.88, vAt.y) * smoothstep(0.0, 0.05, vAt.x) * smoothstep(1.0, 0.95, vAt.x);
      gl_FragColor = vec4(mix(uColour, vec3(1.0, 0.95, 0.6), uPush * 0.7), edge * (line * mix(0.7, 1.0, uPush) + 0.25 * uPush));
      if (gl_FragColor.a < 0.02) discard;
      #include <colorspace_fragment>
    }`,
});

/** In a heist: a wall of light across the road at the next checkpoint, and another one around the zone. Each team sees the one where its own tanker goes next, and once that is gone the one of the leading tanker. At the back of their own tanker they also see arrows, where they can push. */
export class HaulMarks {
  readonly group = new THREE.Group();
  private readonly shape = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0);
  private readonly paints = [light(GREEN), light(GREEN)];
  private readonly next: THREE.Mesh;
  private readonly zone: THREE.Mesh;
  /** The tanker of the team at this screen. */
  private readonly own: Tank;
  private readonly back: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  constructor(private readonly game: Heist, private readonly actors: Actors, private readonly mine: number, own: number) {
    this.own = game.tanks[own];
    this.back = new THREE.Mesh(new THREE.PlaneGeometry(ARROWS.wide, ARROWS.high), arrows());
    (this.back.material.uniforms.uColour.value as THREE.Color).set(CREWS[own].colour);
    // The plane looks backwards, and is not there from any other side.
    this.back.geometry.rotateY(Math.PI);
    this.back.renderOrder = 15;
    this.next = new THREE.Mesh(this.shape, this.paints[0]);
    this.zone = new THREE.Mesh(this.shape, this.paints[1]);
    const { zone } = game.road.haul;
    this.put(this.zone, zone.s, zone.radius);
    this.group.add(this.next, this.zone, this.back);
  }

  private put(o: THREE.Mesh, at: number, wide: number): void {
    const { p } = this.game.road.on(at);
    o.position.set(p.x, p.y - 0.4, p.z);
    o.scale.set(wide, HIGH, wide);
  }

  /** Call this once per frame. */
  draw(dt: number): void {
    const { game } = this;
    const { checkpoints } = game.road.haul;
    const at = checkpoints[(this.own.fate === null ? this.own : game.lead).passed];
    this.next.visible = at !== undefined && game.ended === null;
    if (this.next.visible) this.put(this.next, at, game.road.on(at).p.half);
    this.behind(dt);
  }

  /** The arrows at the back of the own tanker. Its driver only sees them while somebody pushes. */
  private behind(dt: number): void {
    const { game, back, mine, own } = this;
    const pushed = own.push;
    back.visible = game.ended === null && own.fate === null && (own.driver !== mine || pushed > 0.1);
    if (!back.visible) return;
    const { position, quaternion } = this.actors.list[own.driver].model.root;
    const s = SPECS.tanker;
    back.quaternion.copy(quaternion);
    back.position.set(0, s.boxY + s.half.y * 0.75, -s.half.z - 0.12).applyQuaternion(quaternion).add(position);
    const { uRun, uPush } = back.material.uniforms;
    uPush.value = pushed;
    uRun.value = ((uRun.value as number) + dt * (0.7 + pushed * 2.6)) % 1;
  }

  dispose(): void {
    this.back.geometry.dispose();
    this.back.material.dispose();
    this.shape.dispose();
    for (const p of this.paints) p.dispose();
  }
}
