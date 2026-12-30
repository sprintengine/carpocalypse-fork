import type RAPIER from '@dimforge/rapier3d-compat';
import { add, fromUp, len, mul, norm, qmul, rotate, sub, v3, type Q4, type V3 } from './vec';
import { G_RAGDOLL, type VehicleKind } from './vehicle';

/** Ten body parts. Each one is a capsule that runs between two joints. */
export const PARTS = ['torso', 'head', 'armL', 'armR', 'handL', 'handR', 'thighL', 'thighR', 'shinL', 'shinR'] as const;
export type Part = (typeof PARTS)[number];
export const PART_SIZE: Record<Part, { r: number; l: number }> = {
  torso: { r: 0.19, l: 0.56 }, head: { r: 0.19, l: 0.24 },
  armL: { r: 0.075, l: 0.3 }, armR: { r: 0.075, l: 0.3 }, handL: { r: 0.07, l: 0.3 }, handR: { r: 0.07, l: 0.3 },
  thighL: { r: 0.1, l: 0.4 }, thighR: { r: 0.1, l: 0.4 }, shinL: { r: 0.085, l: 0.42 }, shinR: { r: 0.085, l: 0.42 },
};
/** Which part each one hangs from. `from` is the point on the parent, in the parent's own frame. */
export const JOINTS: { part: Part; parent: Part; from: V3 }[] = [
  { part: 'head', parent: 'torso', from: v3(0, 0.3, 0) },
  { part: 'armL', parent: 'torso', from: v3(0.24, 0.2, 0) },
  { part: 'armR', parent: 'torso', from: v3(-0.24, 0.2, 0) },
  { part: 'handL', parent: 'armL', from: v3(0, 0.15, 0) },
  { part: 'handR', parent: 'armR', from: v3(0, 0.15, 0) },
  { part: 'thighL', parent: 'torso', from: v3(0.12, -0.27, 0) },
  { part: 'thighR', parent: 'torso', from: v3(-0.12, -0.27, 0) },
  { part: 'shinL', parent: 'thighL', from: v3(0, 0.2, 0) },
  { part: 'shinR', parent: 'thighR', from: v3(0, 0.2, 0) },
];

export interface PartPose { p: V3; q: Q4 }
export type Pose = Record<Part, PartPose>;

/** Builds a pose from the hip position and the direction that each part points in. */
export function pose(hip: V3, dirs: Record<Part, V3>): Pose {
  const out = {} as Pose;
  const tq = fromUp(norm(dirs.torso));
  out.torso = { p: add(hip, rotate(tq, v3(0, 0.27, 0))), q: tq };
  for (const j of JOINTS) {
    const parent = out[j.parent];
    const q = fromUp(norm(dirs[j.part]));
    const anchor = add(parent.p, rotate(parent.q, j.from));
    out[j.part] = { p: add(anchor, rotate(q, v3(0, PART_SIZE[j.part].l / 2, 0))), q };
  }
  return out;
}

export const BIKE_POSE = pose(v3(0, 0.72, -0.3), {
  torso: v3(0, 1, 0.55), head: v3(0, 1, 0.25),
  armL: v3(0.55, -0.55, 0.75), armR: v3(-0.55, -0.55, 0.75), handL: v3(-0.1, -0.35, 1), handR: v3(0.1, -0.35, 1),
  thighL: v3(0.35, -0.5, 1), thighR: v3(-0.35, -0.5, 1), shinL: v3(0, -1, -0.45), shinR: v3(0, -1, -0.45),
});
/** On the chopper they sit low and far back, with their arms up and their feet out in front. */
export const CHOPPER_POSE = pose(v3(0, 0.42, -0.71), {
  torso: v3(0, 1, 0.02), head: v3(0, 1, 0.14),
  armL: v3(0.46, 0.13, 0.87), armR: v3(-0.46, 0.13, 0.87), handL: v3(0.1, 0.7, 0.69), handR: v3(-0.1, 0.7, 0.69),
  thighL: v3(0.34, 0.08, 1), thighR: v3(-0.34, 0.08, 1), shinL: v3(0.05, -0.75, 0.75), shinR: v3(-0.05, -0.75, 0.75),
});
export const SEAT_POSE = pose(v3(0, 0, 0), {
  torso: v3(0, 1, -0.12), head: v3(0, 1, 0.05),
  armL: v3(0.25, -0.7, 0.6), armR: v3(-0.25, -0.7, 0.6), handL: v3(-0.3, 0.25, 1), handR: v3(0.3, 0.25, 1),
  thighL: v3(0.12, 0.12, 1), thighR: v3(-0.12, 0.12, 1), shinL: v3(0, -0.8, 0.7), shinR: v3(0, -0.8, 0.7),
});

/** Where the driver sits. Nobody can see the ones in the truck and the tanker until they fly out. */
export const SEATS: Record<Exclude<VehicleKind, 'bike'>, V3> = { jeep: v3(0.36, 0.32, -0.24), buggy: v3(0.34, 0.16, -0.26), truck: v3(0.4, 0.95, 0.1), tanker: v3(0.4, 0.95, 1.0) };

export class Ragdoll {
  readonly bodies = {} as Record<Part, RAPIER.RigidBody>;
  age = 0;

  constructor(R: typeof RAPIER, private readonly world: RAPIER.World, pos: V3, rot: Q4, vel: V3, seed: number, kind: VehicleKind = 'bike', chopper = false) {
    const seat = kind === 'bike' ? v3() : SEATS[kind];
    const sitting = kind !== 'bike' ? SEAT_POSE : chopper ? CHOPPER_POSE : BIKE_POSE;
    const wob = (n: number): number => Math.sin(seed * 12.9898 + n * 78.233) * 3.5;
    PARTS.forEach((part, i) => {
      const s = PART_SIZE[part];
      const local = sitting[part];
      const p = add(pos, rotate(rot, add(seat, local.p)));
      const body = world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(p.x, p.y, p.z)
          .setRotation(qmul(rot, local.q))
          .setLinvel(vel.x + wob(i) * 0.3, vel.y + wob(i + 9) * 0.3, vel.z + wob(i + 5) * 0.3)
          .setAngvel(v3(wob(i + 1), wob(i + 2), wob(i + 3)))
          .setLinearDamping(0.05)
          .setAngularDamping(0.7)
          .setCcdEnabled(part === 'torso' || part === 'head'),
      );
      world.createCollider(
        R.ColliderDesc.capsule(Math.max(0.02, s.l / 2 - s.r * 0.6), s.r)
          .setDensity(part === 'torso' ? 500 : 420)
          .setFriction(0.5)
          .setRestitution(0.32)
          .setCollisionGroups(G_RAGDOLL),
        body,
      );
      this.bodies[part] = body;
    });
    for (const j of JOINTS) {
      world.createImpulseJoint(
        R.JointData.spherical(j.from, v3(0, -PART_SIZE[j.part].l / 2, 0)),
        this.bodies[j.parent], this.bodies[j.part], true,
      );
    }
  }

  get pos(): V3 {
    return this.bodies.torso.translation();
  }

  step(dt: number): void {
    this.age += dt;
    for (const part of PARTS) {
      const b = this.bodies[part];
      const v = b.linvel();
      const l = len(v);
      if (l > 45) b.setLinvel(mul(v, 45 / l), true);
    }
  }

  /** How far apart the two ends of the worst joint are. The tests use it to check that riders stay in one piece. */
  stretch(): number {
    let worst = 0;
    for (const j of JOINTS) {
      const a = this.bodies[j.parent];
      const b = this.bodies[j.part];
      const pa = add(a.translation(), rotate(a.rotation(), j.from));
      const pb = add(b.translation(), rotate(b.rotation(), v3(0, -PART_SIZE[j.part].l / 2, 0)));
      worst = Math.max(worst, len(sub(pa, pb)));
    }
    return worst;
  }

  remove(): void {
    for (const part of PARTS) this.world.removeRigidBody(this.bodies[part]);
  }
}
