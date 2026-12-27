import * as THREE from 'three';
import { TEAMS } from '../sim/arena';
import type { Race } from '../sim/race';
import { teamOf } from '../sim/teams';
import { SPECS } from '../sim/vehicle';
import type { Actors } from './actors';

/** A light that stands on the ground and fades towards the top. */
export function light(colour: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uColour: { value: new THREE.Color(colour) } },
    vertexShader: 'varying float vUp; void main() { vUp = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uColour; varying float vUp; void main() { gl_FragColor = vec4(mix(uColour, vec3(1.0), 0.1), 0.42 * pow(max(1.0 - vUp, 0.0), 1.6)); }',
  });
}

/** A mark on the ground: a whole ring for friends, and four pieces with points between them for foes, so that nobody needs the colours. */
function ring(friend: boolean): THREE.BufferGeometry {
  if (friend) return new THREE.RingGeometry(0.88, 1, 40).rotateX(-Math.PI / 2);
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const at = (turn: number, far: number): [number, number, number] => [Math.cos(a + turn) * far, 0, Math.sin(a + turn) * far];
    // Each is an arrow that points at the vehicle.
    out.push(...at(0, 0.66), ...at(0.34, 1.12), ...at(0, 0.98), ...at(0, 0.66), ...at(0, 0.98), ...at(-0.34, 1.12));
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
}

/** A mark under every vehicle that says whose it is, in a game between two teams. */
export class Marks {
  readonly group = new THREE.Group();
  private readonly marks: THREE.Mesh[];
  private readonly gone: { dispose: () => void }[];

  constructor(private readonly race: Race, private readonly actors: Actors, mine: number) {
    const shapes = [true, false].map(ring);
    const paints = TEAMS.map((t) => new THREE.MeshBasicMaterial({ color: t.colour, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.gone = [...shapes, ...paints];
    this.marks = race.racers.map((r) => {
      const s = SPECS[r.vehicle.kind];
      const mark = new THREE.Mesh(shapes[teamOf(r.id) === teamOf(mine) ? 0 : 1], paints[teamOf(r.id)]);
      mark.scale.setScalar(Math.max(2, s.half.z + 0.9));
      // Your own vehicle needs no mark.
      mark.visible = r.id !== mine;
      this.group.add(mark);
      return mark;
    });
  }

  /** Call this once per frame, after the vehicles. */
  draw(): void {
    this.race.racers.forEach((r, i) => {
      const mark = this.marks[i];
      const { position, quaternion } = this.actors.list[i].model.root;
      const s = r.vehicle.spec;
      mark.quaternion.copy(quaternion);
      mark.position.set(0, s.wheelY - s.wheelR + 0.16, 0).applyQuaternion(quaternion).add(position);
    });
  }

  dispose(): void {
    for (const o of this.gone) o.dispose();
  }
}
