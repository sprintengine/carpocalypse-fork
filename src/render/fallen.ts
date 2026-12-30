import * as THREE from 'three';
import type { Prop } from '../sim/props';
import type { Track } from '../sim/track';
import type { V3 } from '../sim/vec';

const smooth = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
/** How fast a tree tips over, how fast it can get with all its leaves in the wind, and how much of that is left after it hits the ground. */
const TIP = { least: 0.7, pull: 4.6, most: 2.7, bounce: 0.22 };

/** One tree on its way down. It snaps a little above the ground, slides off its stump, and comes to rest along the slope. */
export class Fallen {
  readonly matrix = new THREE.Matrix4();
  /** It lies still. */
  rests = false;
  private angle = 0.03;
  private pace: number;
  private hits = 0;
  private readonly end: number;
  private readonly axis: THREE.Vector3;
  private readonly way: { x: number; z: number };
  private readonly low: number;

  /** `high` is the height of the tree, `cut` that of its stump, and `size` its scale, all in metres. `vel` is null when it came down long ago. */
  constructor(private readonly prop: Prop, track: Track, vel: V3 | null, private readonly size: number, private readonly high: number, private readonly cut: number) {
    const fast = vel ? Math.hypot(vel.x, vel.z) : 0;
    // Nobody saw how the old ones fell, so any way will do.
    this.way = vel && fast > 0.5 ? { x: vel.x / fast, z: vel.z / fast } : { x: Math.sin(prop.yaw), z: Math.cos(prop.yaw) };
    const { x, z } = this.way;
    this.axis = new THREE.Vector3(z, 0, -x);
    const [foot, top] = [1.1, 1.1 + high * 0.6].map((d) => track.heightAt(prop.x + x * d, prop.z + z * d));
    this.low = foot - prop.y;
    // The crown is thick, so it holds the trunk up a little.
    this.end = Math.min(2.1, Math.max(0.7, Math.PI / 2 - Math.atan2(top - foot, high * 0.6) - 0.07));
    this.pace = Math.min(1.6, fast / high);
    if (!vel) {
      this.angle = this.end;
      this.rests = true;
    }
    this.pose();
  }

  /** Answers how hard it has hit the ground in this step, from 0 to 1. */
  step(dt: number): number {
    if (this.rests) return 0;
    this.pace = Math.min(TIP.most, this.pace + (TIP.least + Math.sin(this.angle) * TIP.pull) * dt);
    this.angle += this.pace * dt;
    let hit = 0;
    if (this.angle >= this.end) {
      this.angle = this.end;
      hit = this.hits++ ? 0 : this.pace / TIP.most;
      if (this.pace < 0.35 || this.hits > 3) this.rests = true;
      this.pace *= -TIP.bounce;
    }
    this.pose();
    return hit;
  }

  /** Where the middle of the crown is. */
  get crown(): V3 {
    const v = new THREE.Vector3(0, this.high * 0.6 / this.size, 0).applyMatrix4(this.matrix);
    return { x: v.x, y: v.y, z: v.z };
  }

  private pose(): void {
    const { prop: p, way, size } = this;
    const off = smooth(this.angle / 1.1);
    const at = new THREE.Vector3(p.x + way.x * off * 1.1, p.y + this.cut * (1 - off) + (this.low + 0.12 * size) * off, p.z + way.z * off * 1.1);
    const turn = new THREE.Quaternion().setFromAxisAngle(this.axis, this.angle).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw));
    this.matrix.compose(at, turn, new THREE.Vector3(size, size, size));
  }
}
