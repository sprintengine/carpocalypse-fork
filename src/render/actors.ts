import * as THREE from 'three';
import { PARTS, type Part } from '../sim/ragdoll';
import type { Race, Racer } from '../sim/race';
import { SPECS } from '../sim/vehicle';
import { buildRider, buildSeatedRider, buildVehicle, type VehicleModel } from './models';

interface Actor {
  model: VehicleModel;
  seated: THREE.Group | null;
  parts: Record<Part, THREE.Group> | null;
  /** The last two poses from the physics. Drawing between them keeps things smooth on any screen. */
  p0: THREE.Vector3;
  p1: THREE.Vector3;
  q0: THREE.Quaternion;
  q1: THREE.Quaternion;
  limbs: Record<Part, { p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Quaternion; q1: THREE.Quaternion }> | null;
  lean: number;
  thrown: boolean;
}

export class Actors {
  readonly group = new THREE.Group();
  readonly list: Actor[];

  constructor(private readonly race: Race) {
    this.list = race.racers.map((r) => {
      const model = buildVehicle(r.vehicle.kind, r.colour);
      this.group.add(model.root);
      const bike = r.vehicle.kind === 'bike';
      const seated = bike ? buildSeatedRider(r.colour) : null;
      if (seated) model.tilt.add(seated);
      const a: Actor = {
        model, seated, parts: null, limbs: null, lean: 0, thrown: false,
        p0: new THREE.Vector3(), p1: new THREE.Vector3(), q0: new THREE.Quaternion(), q1: new THREE.Quaternion(),
      };
      this.read(r, a);
      a.p0.copy(a.p1);
      a.q0.copy(a.q1);
      return a;
    });
  }

  private read(r: Racer, a: Actor): void {
    a.p0.copy(a.p1);
    a.q0.copy(a.q1);
    a.p1.copy(r.vehicle.pos as THREE.Vector3);
    a.q1.copy(r.vehicle.rot as THREE.Quaternion);
    // A respawn is a jump cut, so do not slide across the map.
    if (a.p0.distanceToSquared(a.p1) > 9) {
      a.p0.copy(a.p1);
      a.q0.copy(a.q1);
    }
    if (r.ragdoll) {
      if (!a.parts) {
        a.parts = buildRider(r.colour);
        for (const part of PARTS) this.group.add(a.parts[part]);
      }
      const fresh = !a.thrown;
      a.limbs ??= Object.fromEntries(PARTS.map((p) => [p, { p0: new THREE.Vector3(), p1: new THREE.Vector3(), q0: new THREE.Quaternion(), q1: new THREE.Quaternion() }])) as Actor['limbs'];
      for (const part of PARTS) {
        const l = a.limbs![part];
        l.p0.copy(l.p1);
        l.q0.copy(l.q1);
        l.p1.copy(r.ragdoll.bodies[part].translation() as THREE.Vector3);
        l.q1.copy(r.ragdoll.bodies[part].rotation() as THREE.Quaternion);
        if (fresh) {
          l.p0.copy(l.p1);
          l.q0.copy(l.q1);
        }
      }
    }
    a.thrown = !!r.ragdoll;
  }

  /** Call this after every physics step. */
  capture(): void {
    this.race.racers.forEach((r, i) => this.read(r, this.list[i]));
  }

  /** Call this once per frame. `t` says how far the frame is between the last two steps. */
  draw(t: number, dt: number): void {
    this.race.racers.forEach((r, i) => {
      const a = this.list[i];
      const v = r.vehicle;
      const s = SPECS[v.kind];
      a.model.root.position.lerpVectors(a.p0, a.p1, t);
      a.model.root.quaternion.slerpQuaternions(a.q0, a.q1, t);
      const bike = v.kind === 'bike';
      // Mud sticks quickly and dust slowly, and the river washes it all off.
      const dirt = a.model.dirt;
      const pace = v.grounded ? Math.min(1, Math.abs(v.speed) / 20) : 0;
      dirt.value = THREE.MathUtils.clamp(dirt.value + dt * (v.inWater ? -0.55 : pace * (0.008 + v.mud * 0.2)), 0.04, 1);
      if (bike) {
        const want = v.crewed ? THREE.MathUtils.clamp(-v.steerAngle * v.speed * 0.16, -0.72, 0.72) : 0;
        a.lean += (want - a.lean) * Math.min(1, dt * 7);
        a.model.tilt.rotation.z = a.lean;
        a.model.tilt.position.y = -Math.abs(a.lean) * 0.1;
      }
      a.model.wheels.forEach((w, k) => {
        const sim = bike ? [v.wheels[k * 2], v.wheels[k * 2 + 1]] : [v.wheels[k]];
        const drop = sim.reduce((n, x) => n + x.drop, 0) / sim.length;
        const y = s.wheelY + s.travel - 12 / 105 - drop;
        w.mount.position.y += (y - w.mount.position.y) * Math.min(1, dt * 25);
        w.spin.rotation.x = sim[0].spin;
        if (sim[0].front) w.mount.rotation.y = v.steerAngle * (bike ? 0.8 : 1);
      });
      if (a.seated) a.seated.visible = !r.ragdoll;
      if (a.parts) {
        for (const part of PARTS) {
          a.parts[part].visible = !!r.ragdoll;
          if (!r.ragdoll) continue;
          const l = a.limbs![part];
          a.parts[part].position.lerpVectors(l.p0, l.p1, t);
          a.parts[part].quaternion.slerpQuaternions(l.q0, l.q1, t);
        }
      }
    });
  }

  /** Where the camera should look: the vehicle, or the rider who is flying through the air. */
  focus(i: number, out: THREE.Vector3): THREE.Vector3 {
    const a = this.list[i];
    return a.thrown && a.parts ? out.copy(a.parts.torso.position) : out.copy(a.model.root.position);
  }
}
