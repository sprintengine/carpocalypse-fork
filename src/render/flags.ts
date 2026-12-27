import * as THREE from 'three';
import { TEAMS } from '../sim/arena';
import { RULES } from '../sim/flags';
import type { Race } from '../sim/race';
import type { Actors } from './actors';
import { light, Marks } from './marks';

const TALL = 5;
const CLOTH = { long: 2.6, high: 1.6, parts: [12, 5] as const };
/** How high the light over a flag goes, so that it is seen from everywhere. */
const BEAM = 70;

interface Flagpole {
  root: THREE.Group;
  cloth: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  beam: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
}

/** The two flags, the places where they belong, and a mark under every vehicle that says whose it is. */
export class FlagModels {
  readonly group = new THREE.Group();
  private readonly poles: Flagpole[];
  private readonly marks: Marks;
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
    this.marks = this.keep(new Marks(race, actors, mine));
    this.group.add(this.marks.group);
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
    this.marks.draw();
  }

  dispose(): void {
    for (const o of this.gone) o.dispose();
  }
}
