import * as THREE from 'three';
import { BOMB, type Bomb } from '../sim/bombs';
import { keepWarm } from './warm';

const ball = new THREE.SphereGeometry(0.42, 18, 12);
const cap = new THREE.CylinderGeometry(0.13, 0.15, 0.16, 10).translate(0, 0.44, 0);
const lamp = new THREE.SphereGeometry(0.13, 10, 8).translate(0, 0.58, 0);

const shell = new THREE.MeshStandardMaterial({ color: '#1d1a1c', roughness: 0.35, metalness: 0.6 });
const iron = new THREE.MeshStandardMaterial({ color: '#8b837b', roughness: 0.5, metalness: 0.8 });
const light = new THREE.MeshBasicMaterial({ toneMapped: false });
keepWarm([shell, iron, light]);

/** The bombs on the road. Their lamp blinks, and faster towards the end, so that people see them in time. */
export class BombModels {
  readonly group = new THREE.Group();
  private readonly spare: THREE.Group[] = [];
  private readonly shown = new Map<number, { model: THREE.Group; glow: THREE.MeshBasicMaterial }>();

  constructor(private readonly list: readonly Bomb[], private readonly shadows: boolean) {}

  private build(): THREE.Group {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(ball, shell), new THREE.Mesh(cap, iron), new THREE.Mesh(lamp, light.clone()));
    g.children[0].castShadow = this.shadows;
    this.group.add(g);
    return g;
  }

  /** Call this once per frame. */
  draw(): void {
    for (const [id, { model }] of this.shown) {
      if (this.list.some((b) => b.id === id)) continue;
      model.visible = false;
      this.spare.push(model);
      this.shown.delete(id);
    }
    for (const b of this.list) {
      let s = this.shown.get(b.id);
      if (!s) {
        const model = this.spare.pop() ?? this.build();
        model.visible = true;
        s = { model, glow: (model.children[2] as THREE.Mesh).material as THREE.MeshBasicMaterial };
        this.shown.set(b.id, s);
      }
      s.model.position.set(b.pos.x, b.pos.y + 0.05, b.pos.z);
      const on = (b.age * (b.age > BOMB.fuse - 3 ? 6 : 2.5)) % 1 < 0.5;
      s.glow.color.set(on ? '#ff2a12' : '#4a0d08');
      s.model.children[2].scale.setScalar(on ? 1.5 : 1);
    }
  }

  dispose(): void {
    for (const g of this.group.children) ((g.children[2] as THREE.Mesh).material as THREE.Material).dispose();
  }
}
