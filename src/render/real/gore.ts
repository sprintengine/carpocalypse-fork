import * as THREE from 'three';
import type { Race, Racer } from '../../sim/race';
import { JOINTS, PARTS, PART_SIZE, type Part } from '../../sim/ragdoll';
import { DT } from '../../sim/race';
import { isBig } from '../../sim/vehicle';
import { len, sub, v3, type V3 } from '../../sim/vec';
import type { Limbs } from './people';
import type { RealBody } from './vehicle';

/** Blood that sprays from somewhere, for whoever makes the drops. */
export interface Spray { at: V3; vel: V3; much: number }

const PARENT = Object.fromEntries(JOINTS.map((j) => [j.part, j.parent])) as Partial<Record<Part, Part>>;
const ENDS = PARTS.filter((p) => p !== 'torso');
/** How hard a part has to hit something to bleed, and to come off, in m/s. */
const KNOCK = { bleeds: 5, off: 15 };
const [SEEN, GRAVITY] = [80, 14];
const some = (n = 1): number => (Math.random() - 0.5) * 2 * n;

/** A part that flies by itself, with all that hangs on it. */
interface Flying { part: Part; with: { part: Part; m: THREE.Matrix4 }[]; p: THREE.Vector3; q: THREE.Quaternion; v: THREE.Vector3; w: THREE.Vector3; r: number }
interface Body {
  limbs: Limbs;
  age: number;
  was: Partial<Record<Part, V3>>;
  again: Partial<Record<Part, number>>;
  gone: Map<Part, Flying>;
  /** What still bleeds, and for how long. */
  open: { part: Part; at: THREE.Vector3; left: number; due: number }[];
}

/** Splashes of blood on the ground. When there are too many, the oldest go first. */
class Splats {
  readonly mesh: THREE.InstancedMesh;
  private next = 0;
  private growing: { i: number; at: THREE.Matrix4; t: number }[] = [];
  constructor(private readonly most: number) {
    const m = new THREE.MeshStandardMaterial({ color: '#6b0505', transparent: true, depthWrite: false, roughness: 0.42, envMapIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -14 });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt; varying float vSeed;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position.xz * 2.0; vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vAt; varying float vSeed;
        float hs(float n) { return fract(sin(n * 127.1 + vSeed * 311.7) * 43758.5); }`).replace('#include <color_fragment>', /* glsl */ `
        // A pool with arms that end in drops, and a few drops of their own round it.
        float d = length(vAt), a = atan(vAt.y, vAt.x) / 6.2832 + 0.5, k = a * 11.0, i = floor(k), f = fract(k) - 0.5;
        float reach = 0.45 + 0.5 * hs(i), arm = smoothstep(0.55, 0.25, abs(f) * (0.5 + d * 0.9)) * step(d, reach);
        float pool = 0.46 + 0.09 * sin(a * 25.13 + vSeed * 9.0) + 0.05 * sin(a * 56.5 + vSeed * 20.0);
        vec2 cell = floor(vAt * 7.0), off = fract(vAt * 7.0) - 0.5; float n = hs(cell.x * 7.0 + cell.y * 31.0);
        float drop = step(0.72, n) * step(length(off), 0.1 + 0.25 * fract(n * 57.0)) * step(d, 0.95);
        float all = max(max(smoothstep(pool + 0.02, pool - 0.02, d), arm * step(0.35, hs(i + 40.0))), drop);
        if (all < 0.02) discard;
        diffuseColor.a = all * 0.92;`);
    };
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m, most);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 2;
  }
  add(at: THREE.Vector3, up: THREE.Vector3, size: number): void {
    const i = this.next;
    this.next = (i + 1) % this.most;
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28));
    this.growing = this.growing.filter((g) => g.i !== i);
    this.growing.push({ i, t: 0.2, at: new THREE.Matrix4().compose(at.clone().addScaledVector(up, 0.035), q, new THREE.Vector3(size, 1, size * (0.8 + Math.random() * 0.5))) });
  }
  tick(dt: number): void {
    if (!this.growing.length) return;
    const m = new THREE.Matrix4();
    for (const g of this.growing) {
      g.t = Math.min(1, g.t + dt * 4);
      const s = Math.sqrt(g.t);
      this.mesh.setMatrixAt(g.i, m.copy(g.at).scale(new THREE.Vector3(s, 1, s)));
    }
    this.growing = this.growing.filter((g) => g.t < 1);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Riders who bleed and come apart. The race knows nothing of it: for the rules, a rider stays in one piece. */
export class Gore {
  readonly group = new THREE.Group();
  sprays: Spray[] = [];
  private readonly bodies = new Map<number, Body>();
  private readonly splats: Splats;
  /** Drops on their way to the ground. */
  private readonly falling: { at: THREE.Vector3; t: number; size: number }[] = [];
  private blasts: { at: V3; time: number }[] = [];
  private told = 0;
  private events: unknown = null;

  constructor(private readonly race: Race, few: boolean) {
    this.splats = new Splats(few ? 40 : 140);
    this.group.add(this.splats.mesh);
  }

  /** After every step of the race. `limbsOf` is who is drawn in ten parts right now. */
  step(limbsOf: (id: number) => Limbs | null, bodyOf: (id: number) => RealBody | null, eye: THREE.Vector3): void {
    const { race } = this;
    if (race.events !== this.events) [this.events, this.told] = [race.events, 0];
    for (; this.told < race.events.length; this.told++) {
      const e = race.events[this.told];
      if (e.type === 'blast') {
        this.blasts.push({ at: { ...e.at }, time: race.time });
        for (const [id, b] of this.bodies) this.blast(race.racers[id], b, e.at);
      } else if (e.type === 'crushed' && this.bodies.has(e.id)) this.rip(race.racers[e.id], this.bodies.get(e.id)!, 3, v3(0, 2, 0));
    }
    this.blasts = this.blasts.filter((b) => race.time - b.time < 0.3);
    for (const r of race.racers) {
      const doll = r.ragdoll;
      const limbs = doll && limbsOf(r.id);
      let b = this.bodies.get(r.id);
      if (!doll || !limbs || r.gone) {
        if (b) this.sew(r.id, b);
        continue;
      }
      if ((doll.pos.x - eye.x) ** 2 + (doll.pos.z - eye.z) ** 2 > SEEN ** 2) continue;
      if (!b) {
        this.bodies.set(r.id, (b = { limbs, age: 0, was: {}, again: {}, gone: new Map(), open: [] }));
        // Whoever is thrown out by a bomb comes apart right away.
        const near = this.blasts.find((q) => len(sub(q.at, doll.pos)) < 6);
        if (near) this.blast(r, b, near.at);
        const pace = len(doll.bodies.torso.linvel());
        if (pace > 9) this.bleed(doll.pos, doll.bodies.torso.linvel(), 2 + pace * 0.2);
      }
      this.knocks(r, b);
      this.drip(r, b);
      for (const o of race.racers) if (!o.gone && o !== race.phantom?.racer && Math.abs(o.vehicle.speed) > 4) this.meet(r, b, o, bodyOf(o.id));
    }
  }

  /** The road, a wall or a rock hits back. */
  private knocks(r: Racer, b: Body): void {
    b.age += DT;
    for (const part of PARTS) {
      const v = { ...r.ragdoll!.bodies[part].linvel() };
      const was = b.was[part];
      b.was[part] = v;
      if (!was || b.age < 0.06 || b.gone.has(part)) continue;
      const hit = len(sub(v, was));
      if (hit < KNOCK.bleeds || (b.again[part] ?? 0) > b.age) continue;
      b.again[part] = b.age + 0.25;
      this.bleed(r.ragdoll!.bodies[part].translation(), v, Math.min(16, hit * 0.8));
      b.limbs.blood[part].value = Math.min(0.75, b.limbs.blood[part].value + 0.35);
      if (hit > KNOCK.off && b.gone.size < 4 && Math.random() < 0.5) this.cut(r, b, part === 'torso' ? ENDS[1 + Math.floor(Math.random() * 6)] : part, v3(some(3), 2, some(3)));
    }
  }

  /** Somebody drives over them. */
  private meet(r: Racer, b: Body, by: Racer, body: RealBody | null): void {
    const { vehicle: v } = by;
    const doll = r.ragdoll!;
    if (len(sub(v.pos, doll.pos)) > v.spec.half.z + 2.5 || (by === r && b.age < 1)) return;
    const inside = new THREE.Quaternion(v.rot.x, v.rot.y, v.rot.z, v.rot.w).invert();
    const at = new THREE.Vector3();
    const vel = v.body.linvel();
    for (const part of PARTS) {
      if (b.gone.has(part) || (b.again[part] ?? 0) > b.age) continue;
      const p = doll.bodies[part].translation();
      at.set(p.x - v.pos.x, p.y - v.pos.y, p.z - v.pos.z).applyQuaternion(inside);
      if (Math.abs(at.x) > v.spec.wheelX + 0.35 || Math.abs(at.z) > v.spec.half.z + 0.45 || at.y > v.spec.half.y * 2 + 0.3 || at.y < -1.4) continue;
      b.again[part] = b.age + 0.3;
      const pace = Math.abs(v.speed);
      this.bleed(p, v3(vel.x * 0.7, 2.5, vel.z * 0.7), 5 + pace * 0.4);
      body?.smear(at.x, at.y + body.high, at.z, 0.95, 0.9);
      b.limbs.blood[part].value = 0.8;
      if (b.gone.size < 6 && Math.random() < (isBig(v.kind) ? 0.6 : 0.3)) this.cut(r, b, part === 'torso' ? 'armL' : part, v3(vel.x * 0.6 + some(4), 4 + Math.random() * 3, vel.z * 0.6 + some(4)));
    }
  }

  private blast(r: Racer, b: Body, at: V3): void {
    const doll = r.ragdoll;
    if (!doll || len(sub(at, doll.pos)) > 6) return;
    this.bleed(doll.pos, v3(0, 4, 0), 26);
    const near = (p: Part): number => len(sub(doll.bodies[p].translation(), at)) + Math.random() * 1.2;
    for (const part of [...ENDS].sort((x, y) => near(x) - near(y)).slice(0, 5)) {
      const way = sub(doll.bodies[part].translation(), at);
      const l = Math.max(0.6, len(way));
      this.cut(r, b, part, v3((way.x / l) * 7 + some(3), 5 + Math.random() * 4, (way.z / l) * 7 + some(3)));
    }
  }
  private rip(r: Racer, b: Body, n: number, push: V3): void {
    for (let i = 0; i < n; i++) this.cut(r, b, ENDS[Math.floor(Math.random() * ENDS.length)], push);
  }

  /** Takes a part off, with all that hangs on it. */
  private cut(r: Racer, b: Body, part: Part, push: V3): void {
    const doll = r.ragdoll;
    if (!doll || part === 'torso' || b.gone.has(part)) return;
    // What hangs on something that is off already has gone with it.
    if (b.gone.has(PARENT[part]!)) return;
    const place = (p: Part): THREE.Matrix4 => new THREE.Matrix4().compose(new THREE.Vector3().copy(doll.bodies[p].translation() as THREE.Vector3), new THREE.Quaternion().copy(doll.bodies[p].rotation() as THREE.Quaternion), new THREE.Vector3(1, 1, 1));
    const own = place(part);
    const inside = own.clone().invert();
    const v = doll.bodies[part].linvel();
    b.gone.set(part, {
      part, with: ENDS.filter((p) => PARENT[p] === part && !b.gone.has(p)).map((p) => ({ part: p, m: inside.clone().multiply(place(p)) })),
      p: new THREE.Vector3().setFromMatrixPosition(own), q: new THREE.Quaternion().setFromRotationMatrix(own), v: new THREE.Vector3(v.x + push.x, Math.max(v.y, 0) + push.y, v.z + push.z).clampLength(0, 26), w: new THREE.Vector3(some(14), some(14), some(14)), r: PART_SIZE[part].r,
    });
    for (const s of b.limbs.stumps[part]!) s.visible = true;
    b.limbs.blood[part].value = 0.85;
    b.limbs.blood[PARENT[part]!].value = 0.8;
    const joint = JOINTS.find((j) => j.part === part)!;
    b.open.push({ part: joint.parent, at: new THREE.Vector3(joint.from.x, joint.from.y, joint.from.z), left: 3.5, due: 0 }, { part, at: new THREE.Vector3(0, -PART_SIZE[part].l / 2, 0), left: 2, due: 0 });
    this.bleed(doll.bodies[part].translation(), v, 14);
  }

  private bleed(p: V3, v: V3, much: number): void {
    if (this.sprays.length < 40) this.sprays.push({ at: { ...p }, vel: { ...v }, much });
    // Some of it ends up on the ground.
    for (let i = 0; i < Math.min(7, 1 + much * 0.4); i++) this.stain(new THREE.Vector3(p.x, p.y, p.z), new THREE.Vector3(v.x * 0.5 + some(2.5), 1 + Math.random() * 2, v.z * 0.5 + some(2.5)), 0.4 + Math.random() * 0.13 * Math.min(12, much));
  }
  private stain(p: THREE.Vector3, v: THREE.Vector3, size: number): void {
    if (this.falling.length > 80) return;
    const floor = this.race.track.floorAt(p.x, p.y + 0.5, p.z);
    const t = (v.y + Math.sqrt(Math.max(0, v.y ** 2 + 2 * GRAVITY * Math.max(0.02, p.y - floor)))) / GRAVITY;
    if (t > 2.5) return;
    this.falling.push({ at: p.clone().addScaledVector(v, t), t, size: Math.min(1.7, size) });
  }
  private drip(r: Racer, b: Body): void {
    const at = new THREE.Vector3();
    b.open = b.open.filter((o) => {
      o.left -= DT;
      o.due += DT * Math.min(1, o.left) * 14;
      if (o.due < 1) return o.left > 0;
      o.due--;
      const own = b.limbs.parts[o.part];
      own.localToWorld(at.copy(o.at));
      const v = b.gone.get(o.part)?.v ?? r.ragdoll!.bodies[o.part].linvel();
      if (this.sprays.length < 40) this.sprays.push({ at: { x: at.x, y: at.y, z: at.z }, vel: v3(v.x + some(1.2), v.y + 0.6 + Math.random() * 1.8, v.z + some(1.2)), much: 0.4 });
      if (Math.random() < 0.3) this.stain(at, new THREE.Vector3(v.x, v.y + 1, v.z), 0.12 + Math.random() * 0.25);
      return o.left > 0;
    });
  }

  /** Everybody is whole again when they get back in. */
  private sew(id: number, b: Body): void {
    for (const part of PARTS) b.limbs.blood[part].value = 0;
    for (const s of Object.values(b.limbs.stumps).flat()) s.visible = false;
    this.bodies.delete(id);
  }

  /** Call this once per frame, after the parts have been laid where the ragdoll has them. */
  draw(dt: number): void {
    const { track } = this.race;
    this.splats.tick(dt);
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      if ((f.t -= dt) > 0) continue;
      this.falling.splice(i, 1);
      const { x, y, z } = f.at;
      const at = (a: number, b: number): number => track.floorAt(a, y + 0.6, b);
      const h = at(x, z);
      const up = new THREE.Vector3(at(x - 0.4, z) - at(x + 0.4, z), 0.8, at(x, z - 0.4) - at(x, z + 0.4)).normalize();
      // Not over the edge of a bridge or on a cliff.
      if (up.y > 0.7 && Math.abs(h - y) < 1.2) this.splats.add(new THREE.Vector3(x, h, z), up, f.size);
    }
    const m = new THREE.Matrix4();
    for (const { limbs, gone } of this.bodies.values()) for (const g of gone.values()) {
      const h = Math.min(dt, 0.05);
      g.v.y -= GRAVITY * h;
      g.p.addScaledVector(g.v, h);
      const turn = g.w.length();
      if (turn > 0.01) g.q.premultiply(new THREE.Quaternion().setFromAxisAngle(g.w.clone().divideScalar(turn), turn * h));
      const floor = track.floorAt(g.p.x, g.p.y + 0.5, g.p.z) + g.r;
      if (g.p.y < floor) {
        if (g.v.y < -2.5) this.stain(g.p, new THREE.Vector3(some(), 1, some()), 0.3 + Math.random() * 0.4);
        g.p.y = floor;
        g.v.y = g.v.y < -1.5 ? g.v.y * -0.3 : 0;
        const slow = 1 - Math.min(1, h * 2.6);
        g.v.x *= slow;
        g.v.z *= slow;
        g.w.multiplyScalar(1 - Math.min(1, h * 4));
      }
      const own = m.compose(g.p, g.q, new THREE.Vector3(1, 1, 1));
      limbs.parts[g.part].position.copy(g.p);
      limbs.parts[g.part].quaternion.copy(g.q);
      for (const w of g.with) own.clone().multiply(w.m).decompose(limbs.parts[w.part].position, limbs.parts[w.part].quaternion, new THREE.Vector3());
    }
  }
}
