import type { Chase } from './chase';
import type { Input } from './input';
import { clamp } from './sim/noise';
import { rotate, v3 } from './sim/vec';
import type { Controls, Vehicle } from './sim/vehicle';

/** How fast the keys, the stick or a thumb turn the view, in radians a second, and how far a pixel of the mouse does. */
const TURN = 2;
const PIXEL = 0.0028;
/** The view does not run further ahead of the nose than this, unless a mouse turns it. */
const AHEAD = 1.7;
const round = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Looking around steers: the player turns the view, and the vehicle turns after it. A click on the picture hands the mouse over, and Escape gives it back. */
export class Aim {
  /** Where the player looks, as an angle like the yaw of a vehicle. */
  private yaw: number | null = null;
  private moved = 0;
  private readonly view = document.querySelector<HTMLCanvasElement>('#view')!;

  constructor(private readonly chase: Chase) {
    document.addEventListener('mousemove', this.move);
    document.addEventListener('pointerdown', this.take);
  }

  private readonly move = (e: MouseEvent): void => {
    if (document.pointerLockElement) this.moved += e.movementX;
  };

  private readonly take = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse' || document.pointerLockElement || document.body.classList.contains('settings') || (e.target as Element).closest('button, a, input, dialog')) return;
    // A browser may say no, and then the keys still work.
    void Promise.resolve(this.view.requestPointerLock()).catch(() => {});
  };

  /** Looks straight ahead again, after the vehicle has been put somewhere else. */
  reset(): void {
    this.yaw = null;
  }

  /** Forgets what the mouse did while nobody was driving. */
  rest(): void {
    this.moved = 0;
  }

  /** Turns the view by what the player does, and gives the vehicle the steering that brings its nose there. */
  steer(dt: number, v: Vehicle, c: Controls, input: Input): void {
    // `fwd` is a step old, and wrong when the vehicle has just been put somewhere else.
    const fwd = rotate(v.rot, v3(0, 0, 1));
    const nose = Math.atan2(fwd.x, fwd.z);
    let off = round((this.yaw ?? nose) - nose);
    const turn = -input.wheelAt * TURN * dt;
    // Whoever is already looking further round with the mouse keeps that.
    if (turn && (Math.abs(off) < AHEAD || off * turn < 0)) off += turn;
    off = round(off - this.moved * PIXEL);
    this.moved = 0;
    this.yaw = this.chase.aim = nose + off;
    c.steer = clamp(-off * 2, -1, 1);
  }

  dispose(): void {
    document.removeEventListener('mousemove', this.move);
    document.removeEventListener('pointerdown', this.take);
    if (document.pointerLockElement) document.exitPointerLock();
    this.chase.aim = null;
  }
}
