import * as THREE from 'three';
import type { Sound } from './audio';
import type { Playing } from './playing';
import type { Actors } from './render/actors';
import { free } from './render/kit';
import { buildLimbs, buildRider, type VehicleModel } from './render/models';
import { dustOf, posed } from './render/plunge';
import { Crashes } from './render/real/crashes';
import { hasVehicle } from './render/real/load';
import type { Stage } from './render/stage';
import { wheelOf } from './render/vehicles/parts';
import { LooseWheels } from './render/wheels';
import { screenNow } from './screen';
import { cliffAt, toLocal, type Chasm } from './sim/chasm';
import type { MapId } from './sim/maps';
import { clamp } from './sim/noise';
import { Fall, gorge, type Smash } from './sim/plunge';
import { PARTS, Ragdoll, type Part } from './sim/ragdoll';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Race, Racer } from './sim/race';
import { v3, type Q4, type V3 } from './sim/vec';
import { isChopper } from './sim/vehicle';

/** How long working out the falls may take in each frame, in milliseconds: while people still drive, and while they look at the cliff. */
const WORK = { driving: 2, looking: 6 };
/** Whoever flies over the line still presses all kinds of keys, so nothing skips the fall in the first seconds. It stays on the screen for a moment once the car lies still. */
const OWN = { deaf: 1.2, stays: 1.5 };
/** A blow of this many m/s takes a wheel off, and one of the next number bends metal. */
const BREAKS = { wheel: 8, metal: 6 };
/** Blows from longer ago than this many seconds make no noise and no dust any more. */
const MISSED = 1;
/** The camera stands here, on the far side of the cliff, and never moves: its place and what it looks at, as the cliff sees them, and how wide it sees. */
const VIEW = { from: [-20, -76, 262], at: [0, -66, 40], fov: 37, upright: 60 } as const;
/** On the way to the edge the camera stays behind them as it was in the race. Where that was inside of the car, it is here instead. Soon after the edge it is at the cliff. */
const BEHIND = { at: [0, 3.2, -8.5], after: 0.25, close: 4, far: 30 } as const;
/** Whoever comes over the line goes over from where the race had them to the way to the cliff, and it takes about so many seconds. */
const EASE = 0.3;
const STEP = 1 / 60;

/** Somebody who has flown out of their seat. They tumble in a world of their own, because this is only for the eye. */
class Thrown {
  private readonly world = gorge();
  private readonly doll: Ragdoll;
  readonly parts: Record<Part, THREE.Group>;
  private acc = 0;
  private live = true;

  constructor(r: Racer, private readonly chasm: Chasm, at: V3, rot: Q4, speed: V3) {
    const { kind, frame } = r.vehicle;
    this.doll = new Ragdoll(RAPIER, this.world, at, rot, v3(speed.x, speed.y + 6, speed.z), r.id, kind, isChopper(frame));
    this.parts = hasVehicle() ? buildLimbs(r.colour).parts : buildRider(r.colour);
  }

  tick(dt: number): void {
    if (!this.live) return;
    for (this.acc = Math.min(0.1, this.acc + dt); this.acc >= STEP; this.acc -= STEP) {
      this.doll.step(STEP);
      this.world.step();
    }
    const { place, turn } = posed(this.chasm);
    for (const part of PARTS) {
      const b = this.doll.bodies[part];
      const { x, y, z } = b.translation();
      this.parts[part].position.copy(place(this.parts[part].position.set(x, y, z)));
      this.parts[part].quaternion.copy(b.rotation() as THREE.Quaternion).premultiply(turn);
    }
    if (this.doll.age > 14) this.stop();
  }

  /** They stay where they lie, and the physics goes. */
  stop(): void {
    if (this.live) this.world.free();
    this.live = false;
  }
}

/** Somebody who has come over the line. */
interface Jumper {
  r: Racer;
  fall: Fall;
  /** How many seconds ago they came over the line, on the clock of this screen. */
  now: number;
  /** Their own vehicle out of the race, once it is on its way to the cliff. */
  model: VehicleModel | null;
  seated: THREE.Group | null;
  thrown: Thrown | null;
  /** How far from that way the vehicle was when they came over the line. */
  off: THREE.Vector3;
  turned: THREE.Quaternion;
  /** How much of the fall people have seen, in seconds since the line, and how many of its blows. */
  seen: number;
  struck: number;
  wheels: number;
  /** The blow that sets it on fire, once it is known. */
  fire: Smash | null | undefined;
  burns: boolean;
  speed: V3;
}

/**
 * What comes after the finish line of a race: a road that leads straight off a cliff. Everybody drives off it at the speed that they had over the
 * line, and smashes down the rocks. It is a part of the map, so whoever still drives can see it as well. Nothing about the race depends on it.
 */
export class Plunge {
  readonly group = new THREE.Group();
  /** The camera is at the cliff. */
  on = false;
  /** They watch their own fall. */
  own = false;
  private skipped = false;
  private begun = false;
  private since = 0;
  /** The camera still goes along to the edge. */
  private riding = false;
  private readonly things = new THREE.Group();
  private readonly all = new Map<number, Jumper>();
  private readonly loose: LooseWheels;
  private readonly metal: Crashes | null;
  /** Everybody as the metal wants to know them: only how fast they are. */
  private readonly speeds: V3[];
  private readonly eye = new THREE.Vector3();
  private readonly from: THREE.Vector3;
  private readonly look: THREE.Vector3;
  private readonly turn: THREE.Quaternion;
  private readonly place: (p: THREE.Vector3) => THREE.Vector3;
  /** Where the camera is behind their car on the way to the edge, and how it is turned, as the car sees it. */
  private readonly behind = { at: new THREE.Vector3(), turn: new THREE.Quaternion() };
  /** The camera goes from the road to where it stands at the cliff. */
  onCut: (to: THREE.Vector3) => void = () => {};
  onBoom: (at: V3, own: boolean, near: number) => void = () => {};

  constructor(private readonly race: Race, private readonly chasm: Chasm, private readonly actors: Actors, private readonly mine: number, private readonly seed: number, private readonly id: MapId, private readonly sound: Sound, private readonly few: boolean, bends: boolean) {
    ({ turn: this.turn, place: this.place } = posed(chasm));
    this.from = this.place(new THREE.Vector3(...VIEW.from));
    this.look = this.place(new THREE.Vector3(...VIEW.at));
    const floorAt = (x: number, y: number, z: number): number => {
      const [a, b] = toLocal(chasm, x, z);
      return b > 0 ? chasm.at.y + cliffAt(a, b) : race.track.floorAt(x, y, z);
    };
    this.loose = new LooseWheels(few ? 16 : 60, !few, floorAt);
    this.speeds = race.racers.map(() => v3());
    // It thinks that they are all out of their seats, so that nothing ever mends.
    const racers = this.speeds.map((_, i) => ({ ragdoll: true, vehicle: { body: { linvel: () => this.speeds[i] } } }));
    this.metal = bends && hasVehicle() ? new Crashes({ racers, track: { floorAt }, events: [] } as unknown as Race) : null;
    this.things.add(this.loose.group);
    this.group.add(this.things);
  }

  /** Whether their own fall can begin. */
  get ready(): boolean {
    return !this.begun && !!this.all.get(this.mine)?.model;
  }

  /** They have seen their own fall, or skipped it. */
  get over(): boolean {
    return this.begun && !this.own;
  }

  /** Somebody is still falling in the picture. Nobody waits for the end of a fall that they have skipped themselves. */
  get busy(): boolean {
    return this.own || (this.on && [...this.all.values()].some((j) => j.now < j.fall.ends + 1.5 && !(this.skipped && j.r.id === this.mine)));
  }

  /** A press can skip what they see. */
  get hears(): boolean {
    return !this.own || this.since > OWN.deaf;
  }

  /** Works out the falls, a little in every frame, also while nobody sees them. */
  work(): void {
    for (const [id, leap] of this.race.leaps) {
      const r = this.race.racers[id];
      if (this.all.has(id) || !r || r.finishedAt === null) continue;
      this.all.set(id, {
        r, fall: new Fall(leap, r.vehicle.spec, this.seed, id, this.chasm), now: Math.max(0, this.race.time - r.finishedAt), model: null, seated: null, thrown: null,
        off: new THREE.Vector3(), turned: new THREE.Quaternion(), seen: -1, struck: 0, wheels: 0, fire: undefined, burns: false, speed: v3(),
      });
      // One in each frame is enough.
      break;
    }
    const until = performance.now() + (this.on ? WORK.looking : WORK.driving);
    const open = [...this.all.values()].filter((j) => !j.fall.done).sort((a, b) => Number(b.r.id === this.mine) - Number(a.r.id === this.mine));
    for (const { fall } of open) while (!fall.done && performance.now() < until) fall.step();
  }

  /** They are through themselves. Whoever comes back to the page much later only sees the others. */
  begin(stage: Stage, camera: THREE.PerspectiveCamera): void {
    this.begun = true;
    this.own = this.all.get(this.mine)!.now < 3;
    this.since = 0;
    this.keep(camera);
    this.riding = this.rides;
    this.show(this.riding ? null : stage);
  }

  /** Remembers how the camera looks at their own car now. */
  private keep(camera: THREE.PerspectiveCamera): void {
    const at = this.all.get(this.mine)!.model?.root.position;
    const way = this.heading().invert();
    if (at) this.behind.at.copy(camera.position).sub(at).applyQuaternion(way);
    this.behind.turn.copy(way).multiply(camera.quaternion);
    const far = this.behind.at.length();
    // They may have looked back or to the side just then.
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(this.behind.turn).z;
    if (at && far > BEHIND.close && far < BEHIND.far && this.behind.at.z < -far / 2 && ahead > 0.7) return;
    this.behind.at.set(...BEHIND.at);
    this.behind.turn.setFromEuler(new THREE.Euler(-0.16, Math.PI, 0, 'YXZ'));
  }

  /** Which way their own car goes, on the level. */
  private heading(): THREE.Quaternion {
    const v = this.all.get(this.mine)!.fall.speedAt(this.all.get(this.mine)!.now);
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(v.x, v.z) + this.chasm.yaw);
  }

  /** How fast their own car rolls to the edge, in m/s, for the sound of its engine. Null at any other time. */
  get rolls(): number | null {
    const me = this.riding && this.all.get(this.mine);
    return me && me.now < me.fall.edge ? Math.hypot(me.speed.x, me.speed.z) : null;
  }

  /** They are still on the road to the edge. */
  private get rides(): boolean {
    const me = this.own && this.all.get(this.mine);
    return !!me && !!me.model && me.now < me.fall.edge + BEHIND.after;
  }

  /** From their own fall on to those of the others. */
  next(pressed = false): void {
    this.skipped = pressed;
    this.own = false;
  }

  /** Puts the camera at the cliff. Without the stage it stays on the road for now. */
  show(stage: Stage | null): void {
    this.on = true;
    stage?.arrive(this.from);
    document.body.classList.add('plunging');
  }

  hide(): void {
    if (!this.on) return;
    this.on = this.riding = false;
    document.body.classList.remove('plunging');
  }

  /** The vehicles go with the race that they came from. */
  dispose(): void {
    this.hide();
    this.metal?.dispose();
    this.loose.clear();
    for (const j of this.all.values()) {
      j.fall.stop();
      j.thrown?.stop();
    }
    free(this.group);
  }

  /** Where the vehicle is now, in the world. */
  private set(j: Jumper, root: THREE.Object3D): void {
    j.fall.at(j.now, root.position, root.quaternion);
    this.place(root.position);
    root.quaternion.premultiply(this.turn);
  }

  private take(j: Jumper): void {
    const { model, seated } = this.actors.lend(j.r.id);
    Object.assign(j, { model, seated, seen: 0 });
    const was = { p: model.root.position.clone(), q: model.root.quaternion.clone() };
    this.set(j, model.root);
    // Whoever has only now come into the race has not seen them drive.
    if (j.now < 1 && was.p.distanceTo(model.root.position) < 40) {
      j.off.copy(was.p).sub(model.root.position);
      j.turned.copy(model.root.quaternion).invert().premultiply(was.q);
    }
  }

  private unseat(j: Jumper): void {
    if (j.seated) j.seated.visible = false;
    for (const c of j.model!.crew) c.mesh.geometry = c.empty;
  }

  /** Takes the next wheel off. With `flies` it rolls away. */
  private unscrew(j: Jumper, flies: boolean): void {
    const w = j.model!.wheels[j.wheels];
    if (!w) return;
    j.wheels++;
    const { kind } = j.r.vehicle;
    const out = new THREE.Vector3(Math.sign(w.mount.position.x) || 1, 0.3, 0).applyQuaternion(j.model!.root.quaternion);
    for (const wheel of w.twin ? [w.spin, w.twin] : [w.spin]) {
      if (flies) this.loose.add(wheel, wheelOf(kind) / (w.turns ?? 1), j.speed, out);
      wheel.visible = false;
    }
  }

  /** What a blow does to the vehicle, whether anybody sees it or not. */
  private damage(j: Jumper, s: Smash, seen: boolean): void {
    const { model } = j;
    if (!model) return;
    if (s.force > BREAKS.metal) {
      if (model.real) this.metal?.smash(j.r.id, model.real, s.on, s.way, s.speed, s.force);
      else {
        // The plain look has no metal that bends, so the body only gets flatter and crooked.
        model.tilt.scale.y = Math.max(0.66, model.tilt.scale.y - s.force * 0.006);
        model.tilt.scale.z = Math.max(0.85, model.tilt.scale.z - s.force * 0.003);
        model.tilt.rotation.z = clamp(model.tilt.rotation.z + s.way.x * 0.05, -0.16, 0.16);
      }
    }
    if (s.force > BREAKS.wheel) this.unscrew(j, seen);
  }

  /** Brings a wreck that nobody has seen fall to where it lies. */
  private settle(j: Jumper): void {
    const hard = [...j.fall.smashes].sort((a, b) => b.force - a.force).slice(0, 2);
    for (const s of hard) this.damage(j, s, false);
    while (j.wheels < j.model!.wheels.length) this.unscrew(j, false);
    this.unseat(j);
    j.struck = j.fall.smashes.length;
    j.burns = true;
  }

  /** Nobody has seen what happened up to now, so the vehicle only looks like it. */
  private skip(j: Jumper, now: number): void {
    const { fall } = j;
    fall.until(Infinity);
    if (j.struck >= fall.smashes.length) return;
    if (now > fall.ends && !j.struck) return this.settle(j);
    for (; j.struck < fall.smashes.length && fall.smashes[j.struck].t <= now; j.struck++) {
      const s = fall.smashes[j.struck];
      this.damage(j, s, false);
      if (!j.thrown) this.unseat(j);
      if (s === this.fireOf(j)) j.burns = true;
    }
  }

  private strike(j: Jumper, s: Smash, on: Playing): void {
    const { fx } = on.stage;
    const few = this.few ? 0.5 : 1;
    const on3 = this.place(new THREE.Vector3(s.at.x, s.at.y, s.at.z));
    const at = v3(on3.x, on3.y, on3.z);
    const near = this.near(at);
    const own = this.own && j.r.id === this.mine;
    const much = Math.min(1, s.force / 22);
    if (!j.thrown && j.struck === 1) {
      const p = v3();
      const q = { x: 0, y: 0, z: 0, w: 1 };
      j.fall.at(s.t, p, q);
      // A few at once are enough. The others are simply gone.
      if (own || [...this.all.values()].filter((o) => o.thrown).length < (this.few ? 2 : 5)) {
        j.thrown = new Thrown(j.r, this.chasm, v3(p.x, p.y + 1, p.z), q, j.fall.speedAt(s.t));
        for (const part of PARTS) this.things.add(j.thrown.parts[part]);
        this.sound.yell(near);
      }
      this.unseat(j);
    }
    this.damage(j, s, true);
    this.sound.crash(s.force, near);
    if (s.force > 9) this.sound.land(s.force * 0.7, near);
    fx.burst(at, (6 + 20 * much) * few, 4 + 6 * much, 3 + 5 * much, { colour: dustOf(this.id), size: 1.6 + 2 * much, life: 1.5, alpha: 0.6, grow: 2 });
    fx.burst(at, (5 + 16 * much) * few, 5 + 6 * much, 6 + 5 * much, { kind: 'drop', colour: dustOf(this.id), size: 0.3, life: 1.6, alpha: 1, gravity: 16, grow: 0 });
    fx.burst(at, (4 + 22 * much) * few, 6 + 7 * much, 5 + 6 * much, { kind: 'glow', colour: '#ffc35a', size: 0.16, life: 0.7, alpha: 1, gravity: 14, grow: -0.4 });
    if (j.fire === s) {
      j.burns = true;
      this.onBoom(at, own, near);
    }
  }

  /** How near something is, for the ears. The camera at the cliff stands so far away that they would hear nothing otherwise. */
  private near(at: V3): number {
    return clamp(1.1 - this.eye.distanceTo(at as THREE.Vector3) / (this.on && !this.riding ? 420 : 190), 0, 1);
  }

  /** The last of the hard blows sets the vehicle on fire. */
  private fireOf({ fall }: Jumper): Smash | null | undefined {
    if (!fall.done) return undefined;
    const most = Math.max(0, ...fall.smashes.map((s) => s.force));
    return fall.smashes.filter((s) => s.force > most * 0.6).at(-1) ?? null;
  }

  /** Call this once per frame of a race, whoever has the camera, which is at `eye`. */
  tick(dt: number, on: Playing, eye: THREE.Vector3): void {
    this.eye.copy(eye);
    this.since += dt;
    const { track, racers } = this.race;
    if (on.stage.bar) on.stage.bar.visible = racers.every((r) => r.progress < this.race.goal - track.length);
    for (const j of this.all.values()) {
      // Until the edge it is a part of the race, and has the same clock.
      j.now += dt;
      // Nobody has looked for a while, and the race has gone on.
      const since = this.race.time - j.r.finishedAt!;
      if (since - j.now > MISSED) j.now = since;
      const { now, fall } = j;
      fall.until(now);
      if (!j.model) this.take(j);
      if (now - j.seen > MISSED) this.skip(j, now);
      j.fire ??= this.fireOf(j);
      const { root, wheels } = j.model!;
      this.set(j, root);
      const k = Math.exp(-now / EASE);
      if (k > 0.01) {
        root.position.addScaledVector(j.off, k);
        root.quaternion.premultiply(new THREE.Quaternion().slerp(j.turned, k));
      }
      root.updateMatrixWorld(true);
      const v = new THREE.Vector3().copy((now < fall.ends ? fall.speedAt(now) : v3()) as THREE.Vector3).applyQuaternion(this.turn);
      j.speed = v3(v.x, v.y, v.z);
      Object.assign(this.speeds[j.r.id], j.speed);
      if (now < fall.ends) for (const w of wheels) w.spin.rotation.x += (v.length() / wheelOf(j.r.vehicle.kind)) * dt;
      while (j.struck < fall.smashes.length && fall.smashes[j.struck].t <= now) this.strike(j, fall.smashes[j.struck++], on);
      j.seen = now;
      if (j.burns) this.burn(j, dt, on);
      j.thrown?.tick(dt);
    }
    this.metal?.draw(dt, this.eye);
    for (const n of this.metal?.news.splice(0) ?? []) {
      const near = this.near(n.at);
      if (n.type === 'tear') this.sound.tear(near);
      else if (n.type === 'shatter') this.sound.shatter(near);
      else if (n.type === 'clang') this.sound.clang(near * Math.min(1, n.much / 7));
    }
    this.loose.tick(dt);
    const me = this.all.get(this.mine);
    if (this.own && me && me.now > me.fall.ends + OWN.stays) this.next();
  }

  private burn(j: Jumper, dt: number, { stage: { fx } }: Playing): void {
    const { position } = j.model!.root;
    const far = position.distanceTo(this.eye);
    const often = dt * (far < 60 ? 20 : 5) * (this.few ? 0.5 : 1);
    const at = (): V3 => v3(position.x + (Math.random() - 0.5) * 1.6, position.y + 0.5, position.z + (Math.random() - 0.5) * 1.6);
    if (Math.random() < often) fx.emit(at(), v3(0, 3, 0), { kind: 'glow', colour: Math.random() < 0.5 ? '#ff6a10' : '#ffb52e', size: 1.3, life: 0.6, alpha: 0.9, grow: -0.3 });
    if (Math.random() < often * 0.5) fx.emit(at(), v3(1, 5, 0), { colour: '#2b2624', size: 1.6, life: 2.6, alpha: 0.5, grow: 2.4 });
  }

  /** Puts the camera where it stands. `focus` is what the light and the shadows need. */
  frame(camera: THREE.PerspectiveCamera, focus: THREE.Vector3): void {
    if (this.riding && !this.rides) {
      this.riding = false;
      this.onCut(this.from);
    }
    const upright = screenNow.wide < screenNow.high;
    if (this.riding) {
      const { position } = this.all.get(this.mine)!.model!.root;
      const way = this.heading();
      camera.position.copy(this.behind.at).applyQuaternion(way).add(position);
      camera.quaternion.copy(way).multiply(this.behind.turn);
      focus.copy(position);
    } else {
      camera.position.copy(this.from);
      camera.lookAt(this.look);
      camera.fov = upright ? VIEW.upright : VIEW.fov;
      focus.copy(this.look);
    }
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  /** The haze of some maps is so close that nobody would see the cliff in it. Call it once the stage has had its frame. */
  clear(stage: Stage, fog: THREE.Fog): void {
    if (this.riding) return;
    fog.near = Math.max(stage.air.fog[0], 190);
    fog.far = Math.max(stage.air.fog[1], 1000);
  }
}
