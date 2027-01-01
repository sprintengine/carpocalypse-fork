import * as THREE from 'three';
import { $, set } from './arenahud';
import type { Sound } from './audio';
import type { Playing } from './playing';
import { free } from './render/kit';
import { buildLimbs, buildRider, buildSeatedRider, buildVehicle, type VehicleModel } from './render/models';
import { buildGorge, dustOf, UP, VALLEY } from './render/plunge';
import { Crashes } from './render/real/crashes';
import { hasVehicle } from './render/real/load';
import type { Stage } from './render/stage';
import { wheelOf } from './render/vehicles/parts';
import { LooseWheels } from './render/wheels';
import { screenNow } from './screen';
import type { Outfit } from './sim/gear';
import type { MapId } from './sim/maps';
import { clamp } from './sim/noise';
import { cliffAt, Fall, furthest, gorge, type Smash } from './sim/plunge';
import { PARTS, Ragdoll, type Part } from './sim/ragdoll';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Race, Racer } from './sim/race';
import { v3, type Q4, type V3 } from './sim/vec';
import { isChopper } from './sim/vehicle';
import { TEXT } from './text';

const { plunge: WORDS, race: { metres } } = TEXT;
/** How long working out the falls may take in each frame, in milliseconds: while people still drive, and while they look at the cliff. */
const WORK = { driving: 2, looking: 6 };
/** Whoever flies over the line still presses all kinds of keys, so nothing skips the fall in the first seconds. It stays on the screen for a moment once the car lies still. */
const OWN = { deaf: 1.2, stays: 1.8 };
/** Around the first blow the picture is slow: from when to when, in seconds from it, and how slow. */
const SLOW = { from: -0.12, to: 0.5, rate: 0.3 };
/** A blow of this many m/s takes a wheel off, and one of the next number bends metal. */
const BREAKS = { wheel: 8, metal: 6 };
/** Blows from longer ago than this many seconds make no noise and no dust any more. */
const MISSED = 1;
/** Whoever watches the cliff looks from here, and sees everybody for at least so many seconds before the next one gets the picture. */
const PERCH = { at: new THREE.Vector3(-58, UP + 10, 92), holds: 4.5 };
const EDGE = new THREE.Vector3(0, UP - 4, -6);
const STEP = 1 / 60;
/** So many of the list stand on the screen. */
const LISTED = 5;

/** Somebody who has flown out of their seat. They tumble in a world of their own, because this is only for the eye. */
class Thrown {
  private readonly world = gorge();
  private readonly doll: Ragdoll;
  readonly parts: Record<Part, THREE.Group>;
  private acc = 0;
  private live = true;

  constructor(r: Racer, at: V3, rot: Q4, speed: V3) {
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
    for (const part of PARTS) {
      const b = this.doll.bodies[part];
      const { x, y, z } = b.translation();
      this.parts[part].position.set(x, y + UP, z);
      this.parts[part].quaternion.copy(b.rotation() as THREE.Quaternion);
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
  at: number;
  model: VehicleModel | null;
  seated: THREE.Group | null;
  thrown: Thrown | null;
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
 * What comes after the finish line of a race: a cliff. Everybody drives off it at the speed that they had over the line, and smashes down the
 * rocks. First people see their own fall, and then those of all the others. None of it changes anything about the race, which goes on meanwhile.
 */
export class Plunge {
  readonly group = new THREE.Group();
  /** It has the picture. */
  on = false;
  /** The own fall is still on the screen. */
  own = false;
  private begun = false;
  private clock = 0;
  private since = 0;
  private readonly gorge: THREE.Group;
  private readonly things = new THREE.Group();
  private readonly all = new Map<number, Jumper>();
  private readonly loose: LooseWheels;
  private readonly metal: Crashes | null;
  /** Everybody as the metal wants to know them: only how fast they are. */
  private readonly speeds: V3[];
  private star: Jumper | null = null;
  private readonly eye = new THREE.Vector3();
  private fov = 58;
  private readonly look = new THREE.Vector3();
  private shake = 0;
  private placed = false;
  /** What of the map is out of sight meanwhile. */
  private away: THREE.Object3D[] = [];
  private readonly names = new Map<number, HTMLElement>();
  private listed = '';
  onBoom: (at: V3, own: boolean, near: number) => void = () => {};

  constructor(private readonly race: Race, private readonly mine: number, private readonly seed: number, private readonly id: MapId, private readonly wears: (id: number) => Outfit, private readonly nameOf: (id: number) => string, private readonly sound: Sound, private readonly few: boolean, bends: boolean, private readonly calm: () => boolean) {
    this.gorge = buildGorge(id, few);
    const floorAt = (x: number, _: number, z: number): number => cliffAt(x, z) + UP;
    this.loose = new LooseWheels(few ? 16 : 60, !few, floorAt);
    this.speeds = race.racers.map(() => v3());
    // It thinks that they are all out of their seats, so that nothing ever mends.
    const racers = this.speeds.map((_, i) => ({ ragdoll: true, vehicle: { body: { linvel: () => this.speeds[i] } } }));
    this.metal = bends && hasVehicle() ? new Crashes({ racers, track: { floorAt }, events: [] } as unknown as Race) : null;
    this.things.add(this.loose.group);
    this.group.add(this.gorge, this.things);
    this.group.visible = false;
  }

  /** Whether their own fall can begin. */
  get ready(): boolean {
    return !this.begun && this.all.has(this.mine);
  }

  /** They have seen their own fall, or skipped it. */
  get over(): boolean {
    return this.begun && !this.own;
  }

  /** Somebody is still falling in the picture. */
  get busy(): boolean {
    return this.own || (this.on && [...this.all.values()].some((j) => this.clock - j.at < j.fall.ends + 1.5));
  }

  /** A press can skip what they see. */
  get hears(): boolean {
    return !this.own || this.since > OWN.deaf;
  }

  /** The engine of their own car can still be heard. */
  get rolls(): boolean {
    const me = this.all.get(this.mine);
    return this.own && !!me && this.clock - me.at < me.fall.edge;
  }

  /** Whoever has got furthest by now. */
  get best(): { id: number; metres: number } | null {
    const [first] = furthest([...this.all.values()].filter((j) => this.counts(j.r.id)).map(({ r, fall }) => ({ id: r.id, metres: fall.metres })));
    return first ? { id: first.id, metres: first.metres! } : null;
  }

  private counts(id: number): boolean {
    return this.race.sealed?.has(id) ?? true;
  }

  /** Nobody else can come, and everybody who counts has come to lie still. */
  get known(): boolean {
    const { going, closed, sealed, racers } = this.race;
    return (!going || closed || !!sealed) && racers.every((r) => r.finishedAt === null || !this.counts(r.id) || !!this.all.get(r.id)?.fall.done);
  }

  /** Works out the falls, a little in every frame, also while nobody sees them. */
  work(): void {
    for (const [id, leap] of this.race.leaps) {
      const r = this.race.racers[id];
      if (this.all.has(id) || !r || r.finishedAt === null) continue;
      this.all.set(id, { r, fall: new Fall(leap, r.vehicle.spec, this.seed, id), at: r.finishedAt, model: null, seated: null, thrown: null, seen: -1, struck: 0, wheels: 0, fire: undefined, burns: false, speed: v3() });
      // One in each frame is enough.
      break;
    }
    const until = performance.now() + (this.on ? WORK.looking : WORK.driving);
    const open = [...this.all.values()].filter((j) => !j.fall.done).sort((a, b) => Number(b.r.id === this.mine) - Number(a.r.id === this.mine));
    for (const { fall } of open) while (!fall.done && performance.now() < until) fall.step();
  }

  /** Shows their own fall from now on. Whoever comes back to the page much later only sees the others. */
  begin(stage: Stage): void {
    this.begun = true;
    const { at } = this.all.get(this.mine)!;
    this.own = this.race.time - at < 3;
    this.clock = this.race.time;
    this.since = 0;
    this.show(stage);
  }

  /** From their own fall on to those of the others. */
  next(): void {
    this.own = false;
    this.clock = Math.max(this.clock, this.race.time);
    this.star = null;
  }

  /** Puts the cliff in the place of the map. */
  show(stage: Stage): void {
    this.on = true;
    if (!this.own) this.clock = Math.max(this.clock, this.race.time);
    this.placed = false;
    this.group.visible = true;
    this.star = null;
    this.shake = 0;
    this.away = stage.group.children.filter((o) => o.visible && o !== stage.sky && o !== stage.fx.mesh);
    for (const o of this.away) o.visible = false;
    document.body.classList.add('plunging');
    for (const q of ['#fallen', '#furthest']) $(q).hidden = false;
  }

  /** Puts the map back. */
  hide(): void {
    if (!this.on) return;
    this.on = false;
    this.group.visible = false;
    for (const o of this.away.splice(0)) o.visible = true;
    document.body.classList.remove('plunging');
    for (const q of ['#fallen', '#furthest']) $(q).hidden = true;
    for (const e of this.names.values()) e.hidden = true;
  }

  dispose(): void {
    this.hide();
    this.metal?.dispose();
    this.loose.clear();
    for (const j of this.all.values()) {
      j.fall.stop();
      j.thrown?.stop();
      // The whole shape has to go as well.
      for (const c of j.model?.crew ?? []) c.mesh.geometry = c.whole;
    }
    free(this.group);
    for (const e of this.names.values()) e.remove();
  }

  private build(j: Jumper): VehicleModel {
    const { r } = j;
    const { kind, car, frame } = r.vehicle;
    const model = buildVehicle(kind, r.colour, { ...this.wears(r.id), car });
    if (kind === 'bike') model.tilt.add((j.seated = buildSeatedRider(r.colour, frame, model.ill)));
    model.dirt.value = 0.5;
    this.things.add(model.root);
    return model;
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
    const at = v3(s.at.x, s.at.y + UP, s.at.z);
    const near = this.near(at);
    const own = this.own && j.r.id === this.mine;
    const much = Math.min(1, s.force / 22);
    if (!j.thrown && j.struck === 1) {
      const p = v3();
      const q = { x: 0, y: 0, z: 0, w: 1 };
      j.fall.at(s.t, p, q);
      // A few at once are enough. The others are simply gone.
      if (own || [...this.all.values()].filter((o) => o.thrown).length < (this.few ? 2 : 5)) {
        j.thrown = new Thrown(j.r, v3(p.x, p.y + 1, p.z), q, j.speed);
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
    if (!this.calm()) this.shake = Math.max(this.shake, much * 1.3 * (own ? 1 : near * 0.5));
    if (j.fire === s) {
      j.burns = true;
      this.onBoom(at, own, near);
    }
  }

  /** How near something is, for the ears. */
  private near(at: V3): number {
    return clamp(1.1 - this.eye.distanceTo(at as THREE.Vector3) / 190, 0, 1);
  }

  /** The last of the hard blows sets the vehicle on fire. */
  private fireOf({ fall }: Jumper): Smash | null | undefined {
    if (!fall.done) return undefined;
    const most = Math.max(0, ...fall.smashes.map((s) => s.force));
    return fall.smashes.filter((s) => s.force > most * 0.6).at(-1) ?? null;
  }

  /** Call this once per frame while it has the picture. */
  tick(dt: number, on: Playing): void {
    const me = this.all.get(this.mine);
    const first = me?.fall.smashes[0]?.t ?? Infinity;
    const t = me ? this.clock - me.at - first : 0;
    const slow = this.own && !this.calm() && t > SLOW.from && t < SLOW.to ? SLOW.rate : 1;
    dt *= slow;
    this.since += dt;
    // The own fall has a clock of its own, because of the slow part.
    this.clock = this.own || this.race.time <= this.clock ? this.clock + dt : this.race.time - this.clock > 0.3 ? this.race.time : this.clock + dt + (this.race.time - this.clock - dt) * 0.1;
    let built = false;
    for (const j of this.all.values()) {
      const now = this.clock - j.at;
      if (now < 0) continue;
      const { fall } = j;
      fall.until(now);
      if (!j.model) {
        // Each takes a moment to build, and only the one that everybody looks at cannot wait.
        if (built && j.r.id !== this.mine) continue;
        built = true;
        j.model = this.build(j);
        j.seen = 0;
      }
      if (now - j.seen > MISSED) this.skip(j, now);
      j.fire ??= this.fireOf(j);
      const { root } = j.model;
      fall.at(now, root.position, root.quaternion);
      root.position.y += UP;
      root.updateMatrixWorld(true);
      j.speed = now < fall.ends ? fall.speedAt(now) : v3();
      Object.assign(this.speeds[j.r.id], j.speed);
      if (now < fall.ends) for (const w of j.model.wheels) w.spin.rotation.x += (fall.over / wheelOf(j.r.vehicle.kind)) * dt;
      while (j.struck < fall.smashes.length && fall.smashes[j.struck].t <= now) this.strike(j, fall.smashes[j.struck++], on);
      j.seen = now;
      if (j.burns) this.burn(j, dt, on);
      j.thrown?.tick(dt);
    }
    this.metal?.draw(dt, this.eye);
    for (const { model, r } of this.all.values()) model?.real?.pose(model.wheels.map((w) => w.mount), r.vehicle.spec.wheelY);
    for (const n of this.metal?.news.splice(0) ?? []) {
      const near = this.near(n.at);
      if (n.type === 'tear') this.sound.tear(near);
      else if (n.type === 'shatter') this.sound.shatter(near);
      else if (n.type === 'clang') this.sound.clang(near * Math.min(1, n.much / 7));
    }
    this.loose.tick(dt);
    if (this.own && me && this.clock - me.at > me.fall.ends + OWN.stays) this.next();
  }

  private burn(j: Jumper, dt: number, { stage: { fx } }: Playing): void {
    const { position } = j.model!.root;
    const far = position.distanceTo(this.eye);
    const often = dt * (far < 60 ? 20 : 5) * (this.few ? 0.5 : 1);
    const at = (): V3 => v3(position.x + (Math.random() - 0.5) * 1.6, position.y + 0.5, position.z + (Math.random() - 0.5) * 1.6);
    if (Math.random() < often) fx.emit(at(), v3(0, 3, 0), { kind: 'glow', colour: Math.random() < 0.5 ? '#ff6a10' : '#ffb52e', size: 1.3, life: 0.6, alpha: 0.9, grow: -0.3 });
    if (Math.random() < often * 0.5) fx.emit(at(), v3(1, 5, 0), { colour: '#2b2624', size: 1.6, life: 2.6, alpha: 0.5, grow: 2.4 });
  }

  /** Moves the camera. Call it once per frame, after `tick`. `focus` is what the light and the shadows need. */
  frame(dt: number, camera: THREE.PerspectiveCamera, focus: THREE.Vector3): void {
    const portrait = screenNow.wide < screenNow.high;
    const cut = !this.placed;
    this.placed = true;
    const want = new THREE.Vector3();
    const aim = new THREE.Vector3();
    const me = this.all.get(this.mine);
    let fov = portrait ? 74 : 58;
    let quick = 4;
    const root = this.own ? me?.model?.root : null;
    if (root && me) {
      const now = this.clock - me.at - me.fall.edge;
      aim.copy(root.position);
      focus.copy(aim);
      const wide = portrait ? 1.5 : 1;
      if (now < 0.55) {
        // Right behind the car, and it stays at the edge when the car flies off.
        want.set(root.position.x * 0.9, UP + 3.4, Math.min(root.position.z - 9 * wide, -4));
        aim.y += 1;
        quick = 14;
      } else {
        // From below and beside it, so that the cliff stands behind the car.
        const turn = 0.5 + now * 0.05;
        want.set(root.position.x - Math.sin(turn) * 21 * wide, root.position.y + 0.5, root.position.z + Math.cos(turn) * 21 * wide);
      }
    } else {
      const falls = [...this.all.values()].filter((j) => j.model && j.r.id !== this.mine && this.clock - j.at < j.fall.ends + 1);
      const newest = falls.sort((a, b) => b.at - a.at)[0] ?? null;
      if (!this.star || this.clock - this.star.at > this.star.fall.edge + PERCH.holds) this.star = newest ?? this.star;
      const at = this.star?.model && this.clock - this.star.at < this.star.fall.ends + 3 ? this.star.model.root.position : null;
      // It looks at the edge, and as far down as whoever falls.
      aim.copy(at ?? EDGE).lerp(EDGE, at ? 0.12 : 0);
      if (!at) aim.y -= 22;
      want.copy(PERCH.at);
      if (!this.calm()) want.x += Math.sin(this.clock * 0.12) * 5;
      focus.copy(at ?? EDGE);
      quick = 2;
      // It looks closer at a car far down, so that nobody is a dot.
      if (at) fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan((portrait ? 28 : 19) / PERCH.at.distanceTo(at))), 14, fov);
    }
    want.y = Math.max(want.y, cliffAt(want.x, want.z) + UP + 3.5);
    // Rock between the camera and the car lifts the camera over it.
    if (root) for (const k of [0.25, 0.5, 0.75]) {
      const [x, z] = [want.x + (aim.x - want.x) * k, want.z + (aim.z - want.z) * k];
      const over = cliffAt(x, z) + UP + 1.5 - (want.y + (aim.y - want.y) * k);
      if (over > 0) want.y += over / (1 - k);
    }
    // From the edge to the side of the car is a cut, and so is the way back from the own fall.
    const jump = cut || this.eye.distanceTo(want) > 45;
    const k = jump ? 1 : 1 - Math.exp(-quick * dt);
    this.eye.lerp(want, k);
    this.look.lerp(aim, jump ? 1 : 1 - Math.exp(-(root ? 12 : 6) * dt));
    this.eye.y = Math.max(this.eye.y, cliffAt(this.eye.x, this.eye.z) + UP + 1.5);
    this.shake *= Math.exp(-5 * dt);
    const j = (): number => (Math.random() - 0.5) * this.shake;
    camera.position.set(this.eye.x + j(), this.eye.y + j(), this.eye.z + j());
    camera.lookAt(this.look);
    camera.fov = this.fov = jump ? fov : this.fov + (fov - this.fov) * (1 - Math.exp(-3 * dt));
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  /** The haze of some maps is so close that nobody would see the cliff in it, and some skies stand on the ground of their map. Call it once the stage has had its frame. */
  clear(stage: Stage, fog: THREE.Fog): void {
    fog.near = Math.max(stage.air.fog[0], 160);
    fog.far = Math.max(stage.air.fog[1], 1000);
    const { sky } = stage;
    if (sky.position.y === 0) sky.position.y = VALLEY;
  }

  /** How many metres somebody has come by now. */
  private metresOf({ fall, model, at }: Jumper): number {
    return this.clock - at >= fall.ends ? fall.metres! : Math.max(0, model?.root.position.z ?? 0);
  }

  /** Writes everything that stands over the picture. `goes` says whether anybody is still on the road. */
  write(camera: THREE.PerspectiveCamera, goes: boolean): void {
    const touch = document.body.classList.contains('touch');
    const me = this.all.get(this.mine);
    const shown = this.own ? me : this.star;
    const long = (m: number): string => metres(Math.round(m));
    set($('#fallen b'), !shown ? '' : this.own ? long(this.metresOf(shown)) : `${this.nameOf(shown.r.id)} ${long(this.metresOf(shown))}`);
    set($('#fallen small'), this.own ? (this.hears ? (touch ? WORDS.skipTouch : WORDS.skip) : '') : goes ? (touch ? WORDS.roadTouch : WORDS.road) : '');
    // Only whoever lies still has a place on the list.
    const down = [...this.all.values()].filter((j) => this.clock - j.at >= j.fall.ends).sort((a, b) => b.fall.metres! - a.fall.metres!);
    const rows = down.map((j, i) => ({ id: j.r.id, n: i + 1, m: j.fall.metres! })).filter((q) => q.n <= LISTED || q.id === this.mine);
    const says = JSON.stringify(rows.map((q) => [q.id, q.n, this.nameOf(q.id)]));
    if (says !== this.listed) {
      this.listed = says;
      $('#furthest').replaceChildren(...rows.map(({ id, n, m }) => {
        const li = document.createElement('li');
        li.className = id === this.mine ? 'me' : '';
        li.append(...[String(n), this.nameOf(id), long(m)].map((text) => {
          const s = document.createElement('span');
          s.textContent = text;
          return s;
        }));
        return li;
      }));
    }
    const named = new Set(rows.map((q) => q.id));
    if (shown && !this.own) named.add(shown.r.id);
    for (const [id, e] of this.names) if (!named.has(id)) e.hidden = true;
    for (const id of named) {
      const j = this.all.get(id)!;
      let e = this.names.get(id);
      if (!e) {
        this.names.set(id, (e = document.createElement('span')));
        $('#falls').append(e);
      }
      set(e, this.nameOf(id));
      e.className = id === this.mine ? 'me' : '';
      const at = j.model?.root.position.clone();
      if (at) at.y += 3.2;
      // From the edge, the rock hides whoever lies far below.
      const hidden = this.own && !!at && at.distanceTo(camera.position) > 70;
      at?.project(camera);
      e.hidden = !at || hidden || at.z > 1 || Math.abs(at.x) > 1.1 || Math.abs(at.y) > 1.1 || (this.own && id === this.mine);
      if (!e.hidden) e.style.translate = `calc(${((at!.x * 0.5 + 0.5) * screenNow.wide).toFixed(1)}px - 50%) calc(${((0.5 - at!.y * 0.5) * screenNow.high).toFixed(1)}px - 100%)`;
    }
  }

  /** What the results say about it. Before everybody is down, somebody may still get further. */
  says(decided: boolean, dollars: string): string | null {
    const { best } = this;
    if (!best) return null;
    const long = metres(Math.round(best.metres));
    return !decided ? WORDS.soFar(this.nameOf(best.id), long) : best.id === this.mine ? WORDS.won(dollars, long) : WORDS.furthest(this.nameOf(best.id), long);
  }
}
