import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Playing } from './playing';
import { SOLID } from './render/director';
import { screenNow } from './screen';
import { clamp } from './sim/noise';
import { WATER_Y } from './sim/track';
import type { V3 } from './sim/vec';
import { PACE, type VehicleKind } from './sim/vehicle';
import type { RallyCar } from './sim/rallycars';

/**
 * Moves `at` towards something that went from `was` to `now` during this frame. The distance it stays behind is the same
 * for short and long frames. Otherwise everything on the screen would jump whenever the frames are uneven.
 */
function chase(at: number, was: number, now: number, rate: number, dt: number): number {
  if (dt <= 0) return at;
  const lag = (now - was) / dt / rate;
  return now - lag - (was - at - lag) * Math.exp(-rate * dt);
}

/** Where the camera can be, in the order in which one button goes through them. */
export const VIEWS = ['usual', 'far', 'bonnet', 'driver', 'close'] as const;
export type View = (typeof VIEWS)[number];
/** How far away the ones behind the vehicle are, compared with the usual one. */
const FAR: Partial<Record<View, number>> = { far: 1.5, close: 0.72 };
type Spot = [x: number, y: number, z: number];
/** The places on a vehicle, in metres from its middle: the end of the bonnet or the handlebars, and the eyes of the driver. */
const ON: Record<VehicleKind | 'chopper' | 'low' | RallyCar, { bonnet: Spot; driver: Spot }> = {
  jeep: { bonnet: [0, 1.15, 0.75], driver: [0.36, 1.14, 0.33] },
  buggy: { bonnet: [0, 0.95, 0.7], driver: [0.34, 0.96, -0.2] },
  truck: { bonnet: [0, 1.75, 1.2], driver: [0.4, 1.8, 0.3] },
  tanker: { bonnet: [0, 1.9, 2.1], driver: [0.4, 2.1, 1.2] },
  bike: { bonnet: [0, 1.05, 0.55], driver: [0, 1.4, -0.5] },
  chopper: { bonnet: [0, 1.05, 0.7], driver: [0, 1.25, -0.8] },
  // The other bikes, whose driver sits lower.
  low: { bonnet: [0, 1.05, 0.55], driver: [0, 1.25, -0.5] },
  // The cars of a rally, which are lower than all the others.
  tempest: { bonnet: [0, 0.62, 0.75], driver: [0.3, 0.52, 0] },
  valkyrie: { bonnet: [0, 0.62, 0.75], driver: [0.3, 0.57, 0] },
  stiletto: { bonnet: [0, 0.55, 0.6], driver: [0.3, 0.48, -0.32] },
  basilisk: { bonnet: [0, 0.65, 0.8], driver: [0.3, 0.58, 0.1] },
};
/** How much of the roll of the vehicle the camera on it takes over, and how upright the vehicle has to be to stay on it, and to come back. */
const RIDES = { roll: 0.4, off: 0.25, back: 0.6 };
const UP = new THREE.Vector3(0, 1, 0);

/** The camera of this player, behind the vehicle or on it. */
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
  private at: View = (VIEWS as readonly (string | null)[]).includes(localStorage.getItem('camera')) ? (localStorage.getItem('camera') as View) : 'usual';
  /** How far the player looks to the right of straight ahead now, in radians. */
  private side = 0;
  /** The vehicle has rolled over, so the camera is behind it for a while. */
  private upset = false;
  private readonly turned = new THREE.Quaternion();
  /** The next picture is of somebody else. */
  private cuts = false;

  /** `focus` is what the camera looks at, and the light and the shadows need it too. */
  constructor(private readonly camera: THREE.PerspectiveCamera, private readonly focus: THREE.Vector3) {}

  /** Goes on to the next view, and says which one that is. */
  next(): View {
    this.at = VIEWS[(VIEWS.indexOf(this.at) + 1) % VIEWS.length];
    localStorage.setItem('camera', this.at);
    return this.at;
  }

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

  /** Moves the camera. Call it once per frame. `look` is how far to the right the player wants to look, in radians. */
  follow(dt: number, on: Playing, behind: boolean, look = 0): void {
    // It has to keep up with the race.
    dt *= PACE;
    const { camera, focus } = this;
    const { race, actors, eye } = on;
    const { track } = on.stage;
    const portrait = screenNow.wide < screenNow.high;
    const me = race.racers[eye];
    const v = me.vehicle;
    actors.focus(eye, focus);
    // Down the cliff it stays with the vehicle, wherever the driver flies.
    const falls = me.plunge;
    if (falls && actors.list[eye]) focus.copy(actors.list[eye].model.root.position);
    const flying = !!me.ragdoll && !falls;
    const lv = v.body.linvel();
    const fast = Math.hypot(lv.x, lv.z);
    if (this.aim !== null) this.yaw = this.aim;
    else if (falls?.blows) {
      // It turns over all the time, so only the way that it goes counts.
      if (fast > 4) this.yaw += Math.atan2(Math.sin(Math.atan2(lv.x, lv.z) - this.yaw), Math.cos(Math.atan2(lv.x, lv.z) - this.yaw)) * (1 - Math.exp(-1.5 * dt));
    } else if (!flying) {
      // Follow where the vehicle is going, mixed with where it points, so that slides look good.
      const nose = Math.atan2(v.fwd.x, v.fwd.z);
      let want = nose;
      if (fast > 6 && v.speed > 0) {
        const go = Math.atan2(lv.x, lv.z);
        want = nose + Math.atan2(Math.sin(go - nose), Math.cos(go - nose)) * 0.45;
      }
      this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * (1 - Math.exp(-5.5 * dt));
    }
    if (me.finishedAt !== null && !race.cliff) this.yaw += dt * 0.7;
    const size = ((v.car ? 5.4 : { jeep: 6.9, buggy: 6.7, truck: 9, tanker: 11, bike: v.chopper ? 6.2 : 5.4 }[v.kind]) + (portrait ? 3 : 0)) * (FAR[this.at] ?? 1);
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
    this.pos.y = Math.max(this.pos.y, track.heightAt(this.pos.x, this.pos.z) + 1.1, track.drops(this.pos.x, this.pos.z) ? -Infinity : WATER_Y + 0.8);
    this.look.set(chase(this.look.x, this.lookWas.x, ahead.x, 18, dt), chase(this.look.y, this.lookWas.y, ahead.y, 18, dt), chase(this.look.z, this.lookWas.z, ahead.z, 18, dt));
    this.lookWas.copy(ahead);
    camera.position.copy(this.pos);
    this.gaze.copy(this.look);
    // The short way round, so that the stick can go through straight behind.
    this.side += Math.atan2(Math.sin(look - this.side), Math.cos(look - this.side)) * (1 - Math.exp(-12 * dt));
    this.side = Math.atan2(Math.sin(this.side), Math.cos(this.side));
    if (Math.abs(this.side) > 0.002) {
      this.turned.setFromAxisAngle(UP, -this.side);
      for (const p of [camera.position, this.gaze]) p.sub(focus).applyQuaternion(this.turned).add(focus);
      camera.position.y = Math.max(camera.position.y, track.heightAt(camera.position.x, camera.position.z) + 1.1);
    }
    // Where a map has roofs and roots, the camera comes nearer rather than going into them.
    if (track.map.solids) {
      this.arm.copy(camera.position).sub(focus);
      const far = this.arm.length();
      const hit = race.world.castRay(new RAPIER.Ray(focus, this.arm.divideScalar(far)), far + 0.7, true, undefined, SOLID);
      const want = hit ? Math.max(0.25, (hit.timeOfImpact - 0.7) / far) : 1;
      this.near += (want - this.near) * (1 - Math.exp((want < this.near ? -24 : -4) * dt));
      camera.position.lerpVectors(focus, this.arm.multiplyScalar(far).add(focus), this.near);
    }
    if (behind && (me.finishedAt === null || (race.cliff && !falls))) {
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
    // The view from behind goes on underneath, for whenever nobody can see anything from the vehicle.
    const rides = !behind && !flying && v.crewed && !me.gone && (me.finishedAt === null || !!race.cliff) && eye === on.mine && this.ride(on);
    actors.hide(rides && this.at === 'driver' ? eye : null);
    const fov = (portrait ? 74 : 60) + this.wide + Math.min(16, fast * 0.42) + (v.boosting ? 13 : 0);
    camera.fov += (fov - camera.fov) * Math.min(1, dt * 4);
    camera.updateProjectionMatrix();
  }

  /** Puts the camera on the vehicle, if this view is there and the vehicle stands on its wheels. */
  private ride({ actors, race, eye }: Playing): boolean {
    if (this.at !== 'bonnet' && this.at !== 'driver') return false;
    const { camera } = this;
    const { kind, chopper, frame, car } = race.racers[eye].vehicle;
    const body = actors.body(eye);
    body.updateWorldMatrix(true, false);
    const [right, up, ahead] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    body.matrixWorld.extractBasis(right, up, ahead);
    this.upset = up.y < (this.upset ? RIDES.back : RIDES.off);
    if (this.upset) return false;
    camera.position.set(...ON[car ? car : kind === 'bike' && frame ? (chopper ? 'chopper' : 'low') : kind][this.at]).applyMatrix4(body.matrixWorld);
    up.multiplyScalar(RIDES.roll).addScaledVector(UP, 1 - RIDES.roll);
    // A camera looks along its own z backwards.
    right.crossVectors(ahead, up).normalize();
    camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up.crossVectors(right, ahead), ahead.negate()));
    camera.quaternion.multiply(this.turned.setFromAxisAngle(UP, -this.side));
    camera.position.y += (Math.random() - 0.5) * this.shake * 0.25;
    return true;
  }
}
