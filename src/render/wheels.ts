import * as THREE from 'three';
import type { V3 } from '../sim/vec';

const GRAVITY = 12;
/** How long a wheel rolls around before it is gone, in seconds. */
const LIFE = 6;
const SHRINK = 0.4;

interface Loose {
  model: THREE.Object3D;
  v: THREE.Vector3;
  /** How large it is, half its width, and how far it can lean before it lies flat. */
  r: number;
  yaw: number;
  roll: number;
  lean: number;
  /** The side that it falls over to. */
  side: number;
  age: number;
}

/** Wheels that have come off. They bounce and roll away for show, and nobody can drive into them. */
export class LooseWheels {
  readonly group = new THREE.Group();
  private list: Loose[] = [];

  /** `most` is how many there can be at once. `floor` gives the height of the ground or of a bridge. */
  constructor(private readonly most: number, private readonly shadows: boolean, private readonly floor: (x: number, y: number, z: number) => number) {}

  /** Lets a copy of this wheel go, from where it is now. `out` points away from the vehicle. */
  add(wheel: THREE.Object3D, r: number, speed: V3, out: THREE.Vector3): void {
    if (this.list.length >= this.most) this.group.remove(this.list.shift()!.model);
    const model = wheel.clone();
    model.matrixAutoUpdate = true;
    wheel.getWorldPosition(model.position);
    model.traverse((o) => {
      if (!this.shadows) o.castShadow = false;
    });
    model.visible = true;
    this.group.add(model);
    const some = (): number => Math.random() - 0.5;
    const v = new THREE.Vector3(speed.x * 0.85, Math.max(0, speed.y) * 0.5 + 4 + Math.random() * 4, speed.z * 0.85).addScaledVector(out, 3 + Math.random() * 3);
    this.list.push({ model, v, r, yaw: Math.atan2(v.x, v.z) + some() * 0.5, roll: Math.random() * 6, lean: some() * 0.4, side: some() < 0 ? -1 : 1, age: 0 });
  }

  tick(dt: number): void {
    const step = Math.min(dt, 0.05);
    this.list = this.list.filter((w) => {
      const { model: { position: p }, v } = w;
      w.age += step;
      if (w.age > LIFE) {
        this.group.remove(w.model);
        return false;
      }
      v.y -= GRAVITY * step;
      const [x, z] = [p.x, p.z];
      p.addScaledVector(v, step);
      let ground = this.floor(p.x, p.y, p.z);
      if (ground > p.y + w.r) {
        // This is a wall, so it bounces back.
        p.x = x;
        p.z = z;
        v.x *= -0.5;
        v.z *= -0.5;
        ground = this.floor(x, p.y, z);
      }
      const pace = Math.hypot(v.x, v.z);
      // One that lies flat is only as high as it is wide.
      const high = w.r * Math.max(0.35, Math.cos(w.lean));
      if (p.y < ground + high) {
        p.y = ground + high;
        v.y = v.y < -1.5 ? v.y * -0.55 : 0;
        const slow = 1 - Math.min(1, step * (pace > 4 ? 0.35 : 1.6));
        v.x *= slow;
        v.z *= slow;
        // A slow wheel wobbles and falls over.
        if (pace < 4) w.lean += (w.side * 1.45 - w.lean) * Math.min(1, step * 2.5);
        else w.lean += (Math.sin(w.age * 7) * 0.25 - w.lean) * Math.min(1, step * 5);
        w.yaw += Math.atan2(Math.sin(Math.atan2(v.x, v.z) - w.yaw), Math.cos(Math.atan2(v.x, v.z) - w.yaw)) * Math.min(1, step * 5);
      }
      w.roll += (pace / w.r) * step * Math.max(0, Math.cos(w.lean));
      w.model.rotation.set(w.roll, w.yaw, w.lean, 'YZX');
      w.model.scale.setScalar(Math.min(1, (LIFE - w.age) / SHRINK));
      return true;
    });
  }

  /** The shapes belong to the vehicles, so there is nothing to free here. */
  clear(): void {
    this.list = [];
    this.group.clear();
  }
}
