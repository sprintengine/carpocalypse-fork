import * as THREE from 'three';
import type { Heist } from '../sim/heist';
import { light } from './marks';

/** How high the light over a checkpoint is, in metres. */
const HIGH = 16;
/** The colour of the next checkpoint, and of the zone. */
const COLOURS = { next: '#ffc21f', zone: '#3dff7a' };

/** In a heist: a wall of light across the road at the next checkpoint, and another one around the zone. Everybody sees them, because the attackers want to know where the tanker goes. */
export class HaulMarks {
  readonly group = new THREE.Group();
  private readonly shape = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0);
  private readonly paints = [light(COLOURS.next), light(COLOURS.zone)];
  private readonly next: THREE.Mesh;
  private readonly zone: THREE.Mesh;

  constructor(private readonly game: Heist) {
    this.next = new THREE.Mesh(this.shape, this.paints[0]);
    this.zone = new THREE.Mesh(this.shape, this.paints[1]);
    const { zone } = game.road.haul;
    this.put(this.zone, zone.s, zone.radius);
    this.group.add(this.next, this.zone);
  }

  private put(o: THREE.Mesh, at: number, wide: number): void {
    const { p } = this.game.road.on(at);
    o.position.set(p.x, p.y - 0.4, p.z);
    o.scale.set(wide, HIGH, wide);
  }

  /** Call this once per frame. */
  draw(): void {
    const { game } = this;
    const { checkpoints } = game.road.haul;
    const at = checkpoints[game.passed];
    this.next.visible = at !== undefined && game.ended === null;
    if (this.next.visible) this.put(this.next, at, game.road.on(at).p.half);
  }

  dispose(): void {
    this.shape.dispose();
    for (const p of this.paints) p.dispose();
  }
}
