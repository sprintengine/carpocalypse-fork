import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Race, Racer } from '../sim/race';
import { PACE } from '../sim/vehicle';
import type { Actors } from './actors';

type Shot = 'beside' | 'bank' | 'above';
/** The camera sees past the vehicles, but not through the ground and the rocks. */
export const SOLID = (0x0008 << 16) | 0x0001;
const SHOTS: Shot[] = ['beside', 'bank', 'above', 'bank'];

/** Films a race for the landing page. It follows one vehicle for a few seconds and then cuts to another. */
export class Director {
  readonly focus = new THREE.Vector3();
  private subject = 0;
  private turn = -1;
  private until = 0;
  private hidden = 0;
  private yaw = 0;
  private side = 1;
  private readonly from = new THREE.Vector3();
  private readonly at = new THREE.Vector3();

  constructor(private readonly race: Race, private readonly actors: Actors) {}

  private get shot(): Shot {
    // An arena has no road to stand beside.
    const shot = SHOTS[this.turn % SHOTS.length];
    return this.race.contest && shot === 'bank' ? 'beside' : shot;
  }

  /** Something solid stands between the camera and the vehicle. */
  private blocked(from: THREE.Vector3): boolean {
    const to = this.at.clone().sub(from);
    const far = to.length();
    to.divideScalar(far);
    return !!this.race.world.castRay(new RAPIER.Ray(from, to), Math.max(0, far - 3), true, undefined, SOLID);
  }

  /** Another vehicle fills the picture. */
  private crowded(from: THREE.Vector3): boolean {
    return this.race.racers.some((r) => from.distanceToSquared(r.vehicle.pos as THREE.Vector3) < 4.2 ** 2);
  }

  private place(r: Racer): void {
    const { track } = this.race;
    if (this.shot !== 'bank') {
      const [out, up, along] = this.shot === 'beside' ? [5 * this.side, 1.2, 9] : [2.5 * this.side, 4.2, -11];
      const [s, c] = [Math.sin(this.yaw), Math.cos(this.yaw)];
      this.from.set(this.at.x + s * along - c * out, this.at.y + up, this.at.z + c * along + s * out);
    } else {
      const p = track.sampleAt(r.route, r.s + 34);
      const out = (p.half + 2.5) * this.side;
      this.from.set(p.x - p.tz * out, p.y + 1.7, p.z + p.tx * out);
    }
    this.from.y = Math.max(this.from.y, track.heightAt(this.from.x, this.from.z) + 0.9);
  }

  private cut(): void {
    const { racers } = this.race;
    this.hidden = 0;
    this.until = this.race.time + 7 * PACE;
    this.turn++;
    // Try a few vehicles from both sides, and take the first one that can be seen.
    const all = racers.filter((r) => !r.ragdoll && (this.race.time < 1 || r.vehicle.speed > 9));
    for (let i = 0; i < 16 && all.length; i++) {
      const r = all[Math.floor(Math.random() * all.length)];
      this.subject = r.id;
      this.side = i % 2 ? 1 : -1;
      this.yaw = Math.atan2(r.vehicle.fwd.x, r.vehicle.fwd.z);
      this.actors.focus(r.id, this.at);
      this.place(r);
      if (!this.blocked(this.from) && !this.crowded(this.from)) return;
    }
  }

  frame(camera: THREE.PerspectiveCamera, dt: number): void {
    let r = this.race.racers[this.subject];
    this.actors.focus(r.id, this.at);
    this.hidden = this.blocked(this.from) || (this.shot !== 'bank' && this.crowded(this.from)) ? this.hidden + dt : 0;
    // Once it has gone by, only its dust is left to see.
    const past = this.at.clone().sub(this.from).dot(r.vehicle.fwd as THREE.Vector3);
    const gone = this.shot === 'bank' && (past > 16 || this.at.distanceTo(this.from) > 60);
    if (this.turn < 0 || this.race.time > this.until || this.hidden > 0.35 || gone || (this.race.time > 3 && r.vehicle.speed < 3)) {
      this.cut();
      r = this.race.racers[this.subject];
      this.actors.focus(r.id, this.at);
      this.focus.copy(this.at);
      camera.position.copy(this.from);
    }
    const want = Math.atan2(r.vehicle.fwd.x, r.vehicle.fwd.z);
    if (r.vehicle.grounded) this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * Math.min(1, dt * 2);
    if (this.shot !== 'bank') this.place(r);
    // The camera keeps up along the ground, and moves up and down gently.
    camera.position.x = this.from.x;
    camera.position.z = this.from.z;
    camera.position.y += (this.from.y - camera.position.y) * Math.min(1, dt * 5);
    // It looks straight at the vehicle. If it lagged behind, every frame that takes longer would jerk the vehicle across the picture.
    this.focus.set(this.at.x, this.focus.y + (this.at.y - this.focus.y) * Math.min(1, dt * 14), this.at.z);
    camera.lookAt(this.focus.x, this.focus.y + 0.5, this.focus.z);
    camera.fov = this.shot === 'bank' ? THREE.MathUtils.clamp(900 / this.at.distanceTo(this.from), 24, 58) : 46;
  }
}
