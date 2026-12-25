import { add, len, mul, qmul, sub, type Q4, type V3 } from './vec';

/** A picture glides over at most this many metres, and only to a vehicle that is faster than this. Anything else is a cut. */
export const GLIDE = { most: 22, least: 4 };

interface Pose { pos: V3; rot: Q4 }
type Floor = (x: number, y: number, z: number) => number;

/**
 * Hides a big correction. The physics puts the vehicle where it belongs at once, and only its picture takes a moment to get
 * there. It starts and ends gently, so nobody sees a jerk.
 */
export class Ease {
  private readonly off: V3;
  private readonly turn: Q4;
  private readonly time: number;
  /** The picture stays at least this high above the ground, because the straight way may lead through a hill. */
  private readonly clear: number;
  private t = 0;

  constructor(from: Pose, pos: V3, rot: Q4, private readonly floor: Floor) {
    this.off = sub(from.pos, pos);
    const d = qmul(from.rot, { x: -rot.x, y: -rot.y, z: -rot.z, w: rot.w });
    this.turn = d.w < 0 ? { x: -d.x, y: -d.y, z: -d.z, w: -d.w } : d;
    this.clear = Math.min(1.1, ...[from.pos, pos].map((p) => p.y - floor(p.x, p.y + 1, p.z)));
    this.time = 0.3 + len(this.off) * 0.035;
  }

  /** Goes on by one step. It says whether there is still something to hide. */
  step(dt: number): boolean {
    this.t += dt / this.time;
    return this.t < 1;
  }

  /** Where the picture belongs while the vehicle is here. */
  pose(pos: V3, rot: Q4): Pose {
    const k = 1 - this.t * this.t * (3 - 2 * this.t);
    const { x, y, z, w } = this.turn;
    const part = { x: x * k, y: y * k, z: z * k, w: 1 - k + w * k };
    const l = Math.hypot(part.x, part.y, part.z, part.w) || 1;
    const at = add(pos, mul(this.off, k));
    // At the end it is as high as the vehicle itself, which may have landed meanwhile, or it would drop there.
    const own = Math.min(this.clear, pos.y - this.floor(pos.x, pos.y + 1, pos.z));
    at.y = Math.max(at.y, this.floor(at.x, at.y + 1, at.z) + own + (this.clear - own) * k);
    return { pos: at, rot: qmul({ x: part.x / l, y: part.y / l, z: part.z / l, w: part.w / l }, rot) };
  }
}

/** Where a vehicle is on the screen. Whatever is drawn at a vehicle belongs here, and not where the physics has it. */
export const seen = (r: { ease: Ease | null; vehicle: Pose }): Pose => r.ease?.pose(r.vehicle.pos, r.vehicle.rot) ?? r.vehicle;
