import * as THREE from 'three';
import type { Convoy } from '../sim/convoy';
import { CREWS } from '../sim/crew';
import type { Race, Racer } from '../sim/race';
import { SPECS } from '../sim/vehicle';
import type { Actors } from './actors';

/** How high the hose rises between the two, and how thick it is, in metres. */
const HOSE = { high: 1.6, thick: 0.1 };

/** In Convoy: a ring in the colour of the team under each teammate, and a hose from the tanker to everybody whom it fills. Nobody needs a ring under the other teams. */
export class CrewMarks {
  readonly group = new THREE.Group();
  private readonly rings: { r: Racer; ring: THREE.Mesh; hose: THREE.Mesh }[];
  private readonly shape = new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2);
  /** It goes from 0 to 1 along z, and rises to 1 on the way. */
  private readonly tube: THREE.BufferGeometry;
  private readonly paint: THREE.MeshBasicMaterial;
  private readonly flow: THREE.ShaderMaterial;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly tanker: Racer;

  constructor(race: Race, private readonly game: Convoy, private readonly actors: Actors, private readonly mine: number) {
    const side = game.side(race.racers[mine]);
    const crew = game.team(side);
    this.tanker = crew.find((r) => r.vehicle.kind === 'tanker') ?? crew[0];
    this.paint = new THREE.MeshBasicMaterial({ color: CREWS[side].colour, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const line = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 2, 0.5), new THREE.Vector3(0, 0, 1));
    this.tube = new THREE.TubeGeometry(line, 24, 1, 6);
    this.flow = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: { uTime: { value: 0 }, uThick: { value: HOSE.thick }, uHigh: { value: HOSE.high } },
      // It is as thick everywhere, however long it is, so its round shape is made here.
      vertexShader: `
        uniform float uThick, uHigh; varying float vAlong, vFar, vUp;
        void main() {
          float t = uv.x;
          float turn = uv.y * 6.2832;
          vec3 mid = vec3(0.0, 4.0 * t * (1.0 - t) * uHigh, t);
          vec4 at = modelMatrix * vec4(mid, 1.0);
          vec3 away = normalize(mat3(modelMatrix) * vec3(cos(turn), sin(turn), 0.0));
          vAlong = t * length(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0)); vUp = away.y;
          vec4 eye = viewMatrix * vec4(at.xyz + away * uThick, 1.0);
          vFar = -eye.z;
          gl_Position = projectionMatrix * eye;
        }`,
      fragmentShader: `
        uniform float uTime; varying float vAlong, vFar, vUp;
        void main() {
          // Light runs through it towards whoever is filled.
          float wave = fract(vAlong * 0.32 - uTime * 2.2);
          float bright = smoothstep(0.45, 0.6, wave) * (1.0 - smoothstep(0.85, 1.0, wave));
          vec3 c = mix(vec3(0.02, 0.05, 0.08), vec3(0.25, 0.85, 1.0), bright);
          gl_FragColor = vec4(c * (0.75 + 0.35 * vUp), smoothstep(3.0, 7.0, vFar));
          // Right in front of the camera it would only be in the way.
          if (gl_FragColor.a < 0.02) discard;
          #include <colorspace_fragment>
        }`,
    });
    this.rings = crew.map((r) => {
      const ring = new THREE.Mesh(this.shape, this.paint);
      ring.scale.setScalar(Math.max(2, SPECS[r.vehicle.kind].half.z + 0.9));
      ring.visible = r.id !== mine;
      const hose = new THREE.Mesh(this.tube, this.flow);
      hose.frustumCulled = hose.visible = false;
      this.group.add(ring, hose);
      return { r, ring, hose };
    });
  }

  /** The place on a vehicle where the hose ends: the back of the tanker, and the middle of the others. */
  private end(r: Racer, out: THREE.Vector3): THREE.Vector3 {
    const { position, quaternion } = this.actors.list[r.id].model.root;
    const { spec } = r.vehicle;
    return out.set(0, spec.boxY + spec.half.y * 0.8, r === this.tanker ? -spec.half.z * 0.5 : 0).applyQuaternion(quaternion).add(position);
  }

  /** Call this once per frame, after the vehicles. */
  draw(dt: number): void {
    this.flow.uniforms.uTime.value = (this.flow.uniforms.uTime.value as number) + dt;
    for (const { r, ring, hose } of this.rings) {
      const { position, quaternion } = this.actors.list[r.id].model.root;
      const s = r.vehicle.spec;
      ring.visible = r.id !== this.mine && r.vehicle.crewed && !r.burn;
      ring.quaternion.copy(quaternion);
      ring.position.set(0, s.wheelY - s.wheelR + 0.16, 0).applyQuaternion(quaternion).add(position);
      hose.visible = !!this.game.fills(r);
      if (!hose.visible) continue;
      hose.position.copy(this.end(this.tanker, this.from));
      hose.lookAt(this.end(r, this.to));
      hose.scale.set(1, 1, this.from.distanceTo(this.to));
    }
  }

  dispose(): void {
    for (const o of [this.shape, this.tube, this.paint, this.flow]) o.dispose();
  }
}
