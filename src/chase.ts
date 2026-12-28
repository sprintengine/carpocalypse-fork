import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Playing } from './playing';
import { SOLID } from './render/director';
import { screenNow } from './screen';
import { clamp } from './sim/noise';
import { WATER_Y } from './sim/track';
import type { V3 } from './sim/vec';
import { PACE } from './sim/vehicle';

/**
 * Moves `at` towards something that went from `was` to `now` during this frame. The distance it stays behind is the same
 * for short and long frames. Otherwise everything on the screen would jump whenever the frames are uneven.
 */
function chase(at: number, was: number, now: number, rate: number, dt: number): number {
  if (dt <= 0) return at;
  const lag = (now - was) / dt / rate;
  return now - lag - (was - at - lag) * Math.exp(-rate * dt);
}

/** The camera behind the vehicle of this player. */
export class Chase {
  private yaw = 0;
  /** Where the player looks, for as long as looking steers. */
  aim: number | null = null;
  private shake = 0;
  private readonly pos = new THREE.Vector3();
  /** Where the camera wanted to be, and to look, in the last frame. */
  private readonly was = new THREE.Vector3();
  private readonly lookWas = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  /** Where it looks in this frame, which is the other way while the player looks behind. */
  private readonly gaze = new THREE.Vector3();
  /** How steeply the road goes down, on a map that goes down a mountain. The camera leans over with it. */
  private tip = 0;
  /** How much of its usual way back the camera has, when a roof or a root is in the way. */
  private near = 1;
  private readonly arm = new THREE.Vector3();
  /** How many degrees wider the player wants to see. */
  wide = 0;
  /** The next picture is of somebody else. */
  private cuts = false;

  /** `focus` is what the camera looks at, and the light and the shadows need it too. */
  constructor(private readonly camera: THREE.PerspectiveCamera, private readonly focus: THREE.Vector3) {}

  /** Starts a race high above the vehicle and to one side. `focus` has to be on the vehicle already. */
  begin(fwd: V3): void {
    this.turn(fwd);
    this.yaw += 1.4;
    this.pos.copy(this.focus).add(new THREE.Vector3(0, 9, 0));
    this.look.copy(this.focus);
  }

  /** Looks the way that the vehicle points, at once. */
  turn(fwd: V3): void {
    this.yaw = Math.atan2(fwd.x, fwd.z);
  }

  /** Goes to another vehicle at once, instead of flying there. */
  cut(fwd: V3): void {
    this.turn(fwd);
    this.cuts = true;
  }

  /** Shakes the picture at least this much. */
  jolt(shake: number): void {
    this.shake = Math.max(this.shake, shake);
  }

  /** Moves the camera. Call it once per frame. */
  follow(dt: number, on: Playing, behind: boolean): void {
    // It has to keep up with the race.
    dt *= PACE;
    const { camera, focus } = this;
    const { race, actors, eye } = on;
    const { track } = on.stage;
    const portrait = screenNow.wide < screenNow.high;
    const me = race.racers[eye];
    const v = me.vehicle;
    actors.focus(eye, focus);
    const flying = !!me.ragdoll;
    const lv = v.body.linvel();
    const fast = Math.hypot(lv.x, lv.z);
    if (this.aim !== null) this.yaw = this.aim;
    else if (!flying) {
      // Follow where the vehicle is going, mixed with where it points, so that slides look good.
      const nose = Math.atan2(v.fwd.x, v.fwd.z);
      let want = nose;
      if (fast > 6 && v.speed > 0) {
        const go = Math.atan2(lv.x, lv.z);
        want = nose + Math.atan2(Math.sin(go - nose), Math.cos(go - nose)) * 0.45;
      }
      this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * (1 - Math.exp(-5.5 * dt));
    }
    if (me.finishedAt !== null) this.yaw += dt * 0.7;
    const size = { jeep: 6.9, buggy: 6.7, truck: 9, tanker: 11, bike: v.chopper ? 6.2 : 5.4 }[v.kind] + (portrait ? 3 : 0);
    // A driver in the air is small, so the camera goes nearer.
    const back = flying ? 5 : size + fast * 0.05;
    if (track.net && !flying && v.grounded) this.tip += (clamp(-v.fwd.y, 0, 0.5) - this.tip) * (1 - Math.exp(-3 * dt));
    if (!track.net) this.tip = 0;
    const target = new THREE.Vector3(focus.x - Math.sin(this.yaw) * back, focus.y + size * 0.4 + 0.3 + back * this.tip * 2.3, focus.z - Math.cos(this.yaw) * back);
    // Stick to the vehicle along the ground, and follow it up and down more slowly, so that jumps feel high.
    const k = flying ? 7 : 16;
    const ahead = new THREE.Vector3(focus.x + Math.sin(this.yaw) * 4, focus.y + size * 0.17 - 7 * this.tip, focus.z + Math.cos(this.yaw) * 4);
    // After a respawn there is no path to follow.
    if (this.was.distanceToSquared(target) > 100) {
      this.was.copy(target);
      this.lookWas.copy(ahead);
    }
    if (this.cuts) {
      for (const p of [this.pos, this.was]) p.copy(target);
      for (const p of [this.look, this.lookWas]) p.copy(ahead);
      this.cuts = false;
    }
    this.pos.x = chase(this.pos.x, this.was.x, target.x, k, dt);
    this.pos.z = chase(this.pos.z, this.was.z, target.z, k, dt);
    this.pos.y = chase(this.pos.y, this.was.y, target.y, 6.5, dt);
    this.was.copy(target);
    this.pos.y = Math.max(this.pos.y, track.heightAt(this.pos.x, this.pos.z) + 1.1, WATER_Y + 0.8);
    this.look.set(chase(this.look.x, this.lookWas.x, ahead.x, 18, dt), chase(this.look.y, this.lookWas.y, ahead.y, 18, dt), chase(this.look.z, this.lookWas.z, ahead.z, 18, dt));
    this.lookWas.copy(ahead);
    camera.position.copy(this.pos);
    this.gaze.copy(this.look);
    // Where a map has roofs and roots, the camera comes nearer rather than going into them.
    if (track.map.solids) {
      this.arm.copy(this.pos).sub(focus);
      const far = this.arm.length();
      const hit = race.world.castRay(new RAPIER.Ray(focus, this.arm.divideScalar(far)), far + 0.7, true, undefined, SOLID);
      const want = hit ? Math.max(0.25, (hit.timeOfImpact - 0.7) / far) : 1;
      this.near += (want - this.near) * (1 - Math.exp((want < this.near ? -24 : -4) * dt));
      camera.position.lerpVectors(focus, this.pos, this.near);
    }
    if (behind && me.finishedAt === null) {
      // The same view from the front of the vehicle. The usual one goes on underneath, so letting go is instant.
      // It is closer, because the vehicle ahead would often be in the way.
      // Downhill the road falls away under it, and the slope behind rises.
      camera.position.set(focus.x + (focus.x - this.pos.x) * 0.6, this.pos.y - back * this.tip * 2.9, focus.z + (focus.z - this.pos.z) * 0.6);
      camera.position.y = Math.max(camera.position.y, track.heightAt(camera.position.x, camera.position.z) + 1.1);
      this.gaze.set(focus.x * 2 - this.look.x, this.look.y + 11 * this.tip, focus.z * 2 - this.look.z);
    }
    this.shake *= Math.max(0, 1 - dt * 6);
    camera.position.x += (Math.random() - 0.5) * this.shake;
    camera.position.y += (Math.random() - 0.5) * this.shake;
    camera.lookAt(this.gaze);
    const fov = (portrait ? 74 : 60) + this.wide + Math.min(16, fast * 0.42) + (v.boosting ? 13 : 0);
    camera.fov += (fov - camera.fov) * Math.min(1, dt * 4);
    camera.updateProjectionMatrix();
  }
}
