import * as THREE from 'three';
import { TEAMS } from '../sim/arena';
import { RULES, teamOf } from '../sim/flags';
import type { Race } from '../sim/race';
import { SPECS } from '../sim/vehicle';
import type { Actors } from './actors';

const TALL = 5;
const CLOTH = { long: 2.6, high: 1.6, parts: [12, 5] as const };
/** How high the light over a flag goes, so that it is seen from everywhere. */
const BEAM = 70;

interface Flagpole {
  root: THREE.Group;
  cloth: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  beam: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
}

/** A light that fades towards the top. */
function light(colour: string): THREE.ShaderMaterial {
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

/** The two flags, the places where they belong, and a mark under every vehicle that says whose it is. */
export class FlagModels {
  readonly group = new THREE.Group();
  private readonly poles: Flagpole[];
  private readonly marks: THREE.Mesh[];
  private readonly gone: { dispose: () => void }[] = [];
  private time = 0;

  constructor(private readonly race: Race, private readonly actors: Actors, private readonly mine: number) {
    const { flags } = race;
    const iron = this.keep(new THREE.MeshStandardMaterial({ color: '#d8d2c8', roughness: 0.4, metalness: 0.7 }));
    const pole = this.keep(new THREE.CylinderGeometry(0.07, 0.09, TALL, 8).translate(0, TALL / 2, 0));
    const spot = this.keep(new THREE.RingGeometry(RULES.score - 0.5, RULES.score, 48).rotateX(-Math.PI / 2));
    this.poles = flags!.flags.map((f) => {
      const { colour } = TEAMS[f.team];
      const root = new THREE.Group();
      const cloth = new THREE.Mesh(
        this.keep(new THREE.PlaneGeometry(CLOTH.long, CLOTH.high, ...CLOTH.parts).translate(CLOTH.long / 2 + 0.06, TALL - CLOTH.high / 2 - 0.1, 0)),
        this.keep(new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.55, side: THREE.DoubleSide, roughness: 0.8 })),
      );
      cloth.castShadow = true;
      const beam = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(0.2, 0.2, BEAM, 10, 1, true).translate(0, BEAM / 2, 0)), this.keep(light(colour)));
      beam.renderOrder = 5;
      root.add(new THREE.Mesh(pole, iron), cloth);
      const b = flags!.arena.bases[f.team];
      const place = new THREE.Mesh(spot, this.keep(new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.8, depthWrite: false })));
      place.position.set(b.x, race.track.heightAt(b.x, b.z) + 0.12, b.z);
      this.group.add(root, beam, place);
      return { root, cloth, beam };
    });
    const shapes = [true, false].map((friend) => this.keep(ring(friend)));
    const paints = TEAMS.map((t) => this.keep(new THREE.MeshBasicMaterial({ color: t.colour, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })));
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

  private keep<T extends { dispose: () => void }>(o: T): T {
    this.gone.push(o);
    return o;
  }

  /** Call this once per frame, after the vehicles. */
  draw(dt: number): void {
    this.time += dt;
    const { flags, racers } = this.race;
    flags!.flags.forEach((f, i) => {
      const { root, cloth, beam } = this.poles[i];
      if (f.by === null) {
        root.position.copy(f.pos as THREE.Vector3);
        root.quaternion.identity();
        // Somebody has to pick it up, so it stands crooked.
        if (!f.home) root.rotation.set(0.35, 0, 0.3);
      } else {
        const { position, quaternion } = this.actors.list[f.by].model.root;
        const s = racers[f.by].vehicle.spec;
        root.quaternion.copy(quaternion);
        // It stands on the back corner, out of the way of the road ahead.
        root.position.set(s.half.x * 0.85, s.boxY, -s.half.z * 0.9).applyQuaternion(quaternion).add(position);
        // The cloth streams backwards.
        root.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2));
      }
      // On your own vehicle it is small and has no light, or you would not see where you are going.
      root.scale.setScalar(f.by === this.mine ? 0.5 : 1);
      beam.visible = f.by !== this.mine;
      beam.position.copy(root.position);
      const p = cloth.geometry.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const far = p.getX(k) / CLOTH.long;
        p.setZ(k, Math.sin(far * 5 - this.time * 7 + p.getY(k)) * 0.24 * far);
      }
      p.needsUpdate = true;
      cloth.geometry.computeVertexNormals();
    });
    racers.forEach((r, i) => {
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
