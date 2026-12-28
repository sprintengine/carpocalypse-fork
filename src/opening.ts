import * as THREE from 'three';
import { clamp } from './sim/noise';
import type { Track } from './sim/track';
import type { V3 } from './sim/vec';

/** The camera gets back to the own vehicle so many seconds before a round begins, and it takes so long to fly there. */
const BACK = { by: 1.4, takes: 1.5 };
/** Where it stands before that: so many metres ahead of the tanker and a little beside it, because the tankers of the others stand right next to it, how high, and how fast it goes round, in radians a second. */
const STANDS = { ahead: 11.5, aside: 1, high: 4, turn: 0.05 };
/** It flies in an arc that is so much higher in the middle, for each metre of the way and at most. */
const ARC = { each: 0.2, most: 45 };

/** Before each round of a heist everybody sees what it is about: first the camera stands in front of the tanker of their team, and then it flies back to their own vehicle. */
export class Opening {
  private readonly at = new THREE.Vector3();
  private readonly look = new THREE.Matrix4();
  private readonly turned = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly aim = new THREE.Vector3();

  /** Whether the tanker still has the picture, `left` seconds before the round. */
  static on(left: number): boolean {
    return left > BACK.by + BACK.takes * 0.5;
  }

  /** Call this once per frame, once the camera stands where it would without it. `tanker` is in the middle of the picture, and points along `fwd`. */
  frame(camera: THREE.PerspectiveCamera, focus: THREE.Vector3, track: Track, tanker: THREE.Vector3, fwd: V3, left: number, portrait: boolean, still: boolean): void {
    const t = clamp((BACK.by + BACK.takes - left) / BACK.takes, 0, 1);
    // Whoever wants less movement gets a cut instead of the flight.
    const k = still ? Math.round(t) : t * t * (3 - 2 * t);
    if (k >= 1) return;
    const { at, aim } = this;
    const far = portrait ? 1.5 : 1;
    const yaw = Math.atan2(fwd.x, fwd.z) + Math.atan2(STANDS.aside, STANDS.ahead) + left * STANDS.turn;
    const away = Math.hypot(STANDS.ahead, STANDS.aside) * far;
    at.set(tanker.x + Math.sin(yaw) * away, tanker.y + STANDS.high * far, tanker.z + Math.cos(yaw) * away);
    at.y = Math.max(at.y, track.floorAt(at.x, at.y, at.z) + 1.2);
    aim.copy(tanker).y += 1;
    this.turned.setFromRotationMatrix(this.look.lookAt(at, aim, this.up));
    const high = Math.sin(k * Math.PI) * Math.min(ARC.most, at.distanceTo(camera.position) * ARC.each);
    camera.position.lerpVectors(at, camera.position, k).y += high;
    camera.quaternion.slerpQuaternions(this.turned, camera.quaternion, k);
    camera.fov = THREE.MathUtils.lerp(portrait ? 66 : 50, camera.fov, k);
    camera.updateProjectionMatrix();
    focus.lerpVectors(tanker, focus, k);
  }
}
