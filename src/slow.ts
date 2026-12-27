import * as THREE from 'three';
import type { Track } from './sim/track';
import type { V3 } from './sim/vec';

/** For so many seconds the picture is slow, and how slow it is then. */
const SLOW = { lasts: 1.3, rate: 0.28 };
/** Where the camera stands meanwhile, in metres from what blew up, how high, and how fast it goes round, in radians a second. */
const FROM = { far: 17, high: 6.5, turn: 0.45 };

/**
 * The camera when the tanker blows up. It goes there at once, and for about a second everything on the picture is slow. The race
 * itself goes on as fast as ever, because the others are in it as well. `Actors` keeps what happens meanwhile, to show it late.
 */
export class SlowCamera {
  private left = 0;
  private turn = 0;
  private readonly at = new THREE.Vector3();

  get on(): boolean {
    return this.left > 0;
  }

  /** How fast the picture goes, compared with the race. */
  get rate(): number {
    return this.on ? SLOW.rate : 1;
  }

  /** Looks at something from now on, from the side where the camera is already. */
  begin(at: V3, camera: THREE.Camera): void {
    this.left = SLOW.lasts;
    this.at.set(at.x, at.y, at.z);
    this.turn = Math.atan2(camera.position.x - at.x, camera.position.z - at.z);
  }

  stop(): void {
    this.left = 0;
  }

  /** Call this once per frame. It says whether the picture goes back to the race now. */
  tick(dt: number): boolean {
    if (!this.on) return false;
    this.turn += FROM.turn * dt;
    this.left -= dt;
    return !this.on;
  }

  /** Moves the camera. `focus` is what the light and the shadows need. */
  frame(camera: THREE.PerspectiveCamera, focus: THREE.Vector3, track: Track, portrait: boolean): void {
    const far = FROM.far * (portrait ? 1.35 : 1);
    const { at, turn } = this;
    camera.position.set(at.x + Math.sin(turn) * far, at.y + FROM.high, at.z + Math.cos(turn) * far);
    camera.position.y = Math.max(camera.position.y, track.floorAt(camera.position.x, camera.position.y + 4, camera.position.z) + 2);
    // It flies up, and so does the fire.
    camera.lookAt(at.x, at.y + 2.5, at.z);
    camera.fov = portrait ? 74 : 60;
    camera.updateProjectionMatrix();
    focus.copy(at);
  }
}
