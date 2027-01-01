import * as THREE from 'three';
import { cake, stickyUnder } from './caked';
import { seen } from '../sim/glide';
import type { Outfit } from '../sim/gear';
import { heistOf, type Heist } from '../sim/heist';
import { SICK } from '../sim/infected';
import { MAPS, type MapId } from '../sim/maps';
import { clamp } from '../sim/noise';
import { PARTS, type Part } from '../sim/ragdoll';
import type { Race, Racer } from '../sim/race';
import type { V3 } from '../sim/vec';
import { PACE, specOf, type Spec, type VehicleKind } from '../sim/vehicle';
import { DT } from '../sim/race';
import { free } from './kit';
import { buildLimbs, buildRider, buildSeatedRider, buildVehicle, type VehicleModel } from './models';
import { haunted } from './phantom';
import { Gore } from './real/gore';
import { hasVehicle } from './real/load';
import type { Limbs } from './real/people';
import { wheelOf } from './vehicles/parts';
import { spareRadius } from './vehicles/spare';
import { flat, underneath } from './under';
import { BombModels } from './bombs';
import { FuseModel } from './fuse';
import { hardcoreOf, type Hardcore } from '../sim/hardcore';
import type { Alarm } from '../alarm';
import { FUSE, lastOf } from '../sim/last';
import { Bubbles } from './bubbles';
import { MoveModels, stomp, swing, type Torch } from './moves';
import { Crashes } from './real/crashes';
import { Shreds } from './shreds';
import { Tracks } from './tracks';
import { LooseWheels } from './wheels';

/** Where somebody was after one step of the race. */
interface Pose { p: THREE.Vector3; q: THREE.Quaternion; limbs: { p: THREE.Vector3; q: THREE.Quaternion }[] | null }

interface Actor {
  /** What it was built for. Somebody may get another vehicle on the way. */
  kind: VehicleKind;
  /** The add-ons that it was built with. */
  fitted: string;
  model: VehicleModel;
  /** The shade on the ground below. */
  under: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  seated: THREE.Group | null;
  parts: Record<Part, THREE.Group> | null;
  /** The same parts with the realistic look, which can come off. */
  torn: Limbs | null;
  /** The last two poses from the physics. Drawing between them keeps things smooth on any screen. */
  p0: THREE.Vector3;
  p1: THREE.Vector3;
  q0: THREE.Quaternion;
  q1: THREE.Quaternion;
  limbs: Record<Part, { p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Quaternion; q1: THREE.Quaternion }> | null;
  /** Something else moves it now. */
  lent: boolean;
  lean: number;
  /** What casts a shadow: the body first, then the wheels. */
  casters: { body: THREE.Object3D[]; wheels: THREE.Object3D[] };
  thrown: boolean;
  /** The camera is where their head is, so nobody sees them. */
  hidden: boolean;
  blinks: boolean;
  /** They have caught it, and the flash has not been at its brightest yet. */
  flash: boolean;
  /** The wheels that were off in the last picture, with one bit for each. */
  lost: number;
  /** The tyres that have popped, in the same way, and how long ago the first one did, in seconds. */
  bare: number;
  popped: number;
}

/** The tyres of a vehicle pop one after the other, so many seconds after the first one, and a rim shakes the vehicle by up to `shakes` metres. */
const [LAG, SHAKES] = [[0, 0.17, 0.3, 0.38], 0.035];

/** On phones only what is near casts a real shadow, in metres from the camera. The shade on the ground below is always there. */
const NEAR = { body: 30, wheels: 14 };

/**
 * How a bike leans: at most `most` radians in a bend, and half of what it can at a sideways pull of about half of `force`, in m/s². People have their own number for `most`. The others have two. The first
 * is for the bots, who slide round every bend and would slip if they leaned further, and the second for people. In a slide of `deep` radians people lean `less`. They keep their lean over a hop of up to `hop` seconds.
 * `level` is how much of a side slope it evens out, `quick` how fast it gets there, and `rider` how much of the lean the
 * rider takes back.
 */
const LEAN = { most: [0.1], force: [26, 16], level: 0.7, quick: [8, 12], rider: [0.35, 0.35], deep: 0.5, less: 0.15, hop: 0.2 };
/** How high the seat of the bike is, in metres above its middle, and that of the others. */
const HIPS = { bike: 0.72, chopper: 0.42, black: 0.42, superbike: 0.52, warhog: 0.5, hellhound: 0.52 };
/** What lies on the road and ends up on the vehicles, where that is not brown dust. */
const LIES: Partial<Record<MapId, string>> = { frost: '#dfe7ee', snowpark: '#dfe7ee', cauldron: '#4b4440', ember: '#4b4440', dunes: '#cfa76c', dunesea: '#cfa76c', vargasen: '#dfe7ee', turini: '#8f8d8a', carnival: '#6a6470', stormcoast: '#7d7668' };
const GREEN = new THREE.Color(SICK);
const side = new THREE.Vector3();
/** Leans something to the side around a point that is `y` metres above its middle. */
const pivot = (o: THREE.Object3D, lean: number, y: number): void => {
  o.rotation.z = lean;
  o.position.set(y * Math.sin(lean), y * (1 - Math.cos(lean)), 0);
};

/** The add-ons that show on a vehicle. */
const fittedTo = ({ vehicle: { fit: { tyres, engine, body } } }: Racer): string => [tyres, engine, body].join();

export class Actors {
  readonly group = new THREE.Group();
  readonly list: Actor[];
  private readonly loose: LooseWheels;
  private readonly shreds: Shreds;
  /** The tyres that have popped since somebody last looked, and where. `first` is the first one of its vehicle. */
  pops: { id: number; at: V3; first: boolean }[] = [];
  private readonly bombs: BombModels;
  readonly bubbles = new Bubbles();
  private readonly moves: MoveModels;
  private readonly tracks: Tracks | null;
  /** Only in Last One Rolling. */
  readonly fuse: FuseModel | null;
  /** Only in hardcore. */
  private readonly lives: Hardcore | null;
  private readonly heist: Heist | null;
  private frames = 0;
  /** Bends the vehicles of the realistic look, unless somebody has switched that off. */
  crashes: Crashes | null = null;
  /** Lets riders bleed, unless somebody does not want to see that. */
  gore: Gore | null = null;
  private readonly eye = new THREE.Vector3();

  constructor(private readonly race: Race, private readonly few = false, private readonly wears: (id: number) => Outfit = (id) => race.outfitOf(id), tracks = 0) {
    this.tracks = tracks ? new Tracks(race, tracks) : null;
    if (this.tracks) this.group.add(this.tracks.mesh);
    this.loose = new LooseWheels(few ? 14 : 50, !few, (x, y, z) => race.track.floorAt(x, y, z));
    this.shreds = new Shreds(few, (x, y, z) => race.track.floorAt(x, y, z));
    this.bombs = new BombModels(race.bombs.list, !few);
    this.moves = new MoveModels(race, few);
    this.group.add(this.loose.group, this.shreds.mesh, this.bombs.group, this.moves.group, this.bubbles.group);
    this.lives = hardcoreOf(race);
    this.heist = heistOf(race);
    this.fuse = lastOf(race) && new FuseModel(!few);
    if (this.fuse) this.group.add(this.fuse.group);
    this.list = race.racers.map((r) => this.make(r));
  }

  private make(r: Racer): Actor {
    const { kind } = r.vehicle;
    const model = buildVehicle(kind, r.colour, { ...this.wears(r.id), car: r.vehicle.car }, !!this.lives);
    const under = new THREE.Mesh(flat, underneath.clone());
    this.group.add(model.root, under);
    const lies = LIES[(Object.keys(MAPS) as MapId[]).find((id) => MAPS[id] === this.race.track.map)!];
    if (lies && model.real) model.real.bend.uDust.value = new THREE.Color(lies);
    const seated = kind === 'bike' ? buildSeatedRider(r.colour, r.vehicle.frame, model.ill) : null;
    if (seated) model.tilt.add(seated);
    if (this.isGhost(r)) haunted(model);
    const casters: Actor['casters'] = { body: [], wheels: [] };
    const find = (o: THREE.Object3D, wheel: boolean): void => {
      const part = wheel || model.wheels.some((w) => w.mount === o);
      if (o.castShadow) casters[part ? 'wheels' : 'body'].push(o);
      for (const c of o.children) find(c, part);
    };
    if (this.few) find(model.root, false);
    const a: Actor = {
      kind, fitted: fittedTo(r), casters, model, under, seated, parts: null, torn: null, limbs: null, lent: false, lean: 0, thrown: false, hidden: false, blinks: false, flash: true, lost: 0, bare: 0, popped: 0,
      p0: new THREE.Vector3(), p1: new THREE.Vector3(), q0: new THREE.Quaternion(), q1: new THREE.Quaternion(),
    };
    this.read(r, a);
    a.p0.copy(a.p1);
    a.q0.copy(a.q1);
    return a;
  }

  /** The ghost of a rally, which is made of light. */
  private isGhost(r: Racer): boolean {
    return r === this.race.phantom?.racer;
  }

  /** Gives the vehicle of somebody to whoever moves it from now on, as it looks at this moment. */
  lend(id: number): { model: VehicleModel; seated: THREE.Group | null } {
    const a = this.list[id];
    if (a.hidden) this.hide(null);
    a.lent = true;
    // What the race has bent stays like that. Nothing mends it any more.
    this.crashes?.forget(id);
    a.model.root.visible = true;
    return a;
  }

  /** Takes the vehicle of somebody away, because they drive another one now. */
  private drop(a: Actor): void {
    for (const c of a.model.crew) c.mesh.geometry = c.whole;
    const gone = [a.model.root, a.under, ...(a.parts ? PARTS.map((part) => a.parts![part]) : [])];
    this.group.remove(...gone);
    for (const o of gone) if (o !== a.under) free(o);
    a.under.material.dispose();
  }

  /** Whether riders bleed and come apart. */
  bleeds(on: boolean): void {
    if (on === !!this.gore) return;
    if (this.gore) this.group.remove(this.gore.group);
    this.gore = on && hasVehicle() ? new Gore(this.race, this.few) : null;
    if (this.gore) this.group.add(this.gore.group);
  }

  /** Whether crashes leave dents, and take parts off. */
  bends(on: boolean): void {
    if (on === !!this.crashes) return;
    this.crashes?.dispose();
    this.crashes = on && this.list.some((a) => a.model.real) ? new Crashes(this.race) : null;
    if (!on) for (const a of this.list) a.model.real?.whole();
  }

  dispose(): void {
    this.crashes?.dispose();
    // Everybody gets back in, so that the whole shapes leave the memory.
    for (const a of this.list) for (const c of a.model.crew) c.mesh.geometry = c.whole;
    this.loose.clear();
    this.bombs.dispose();
    this.bubbles.dispose();
    this.moves.dispose();
    this.fuse?.dispose();
    free(this.group);
    for (const a of this.list) a.under.material.dispose();
  }

  private read(r: Racer, a: Actor): void {
    a.p0.copy(a.p1);
    a.q0.copy(a.q1);
    const { pos, rot } = seen(r);
    a.p1.copy(pos as THREE.Vector3);
    a.q1.copy(rot as THREE.Quaternion);
    // A respawn is a jump cut, so do not slide across the map.
    if (a.p0.distanceToSquared(a.p1) > 9) {
      a.p0.copy(a.p1);
      a.q0.copy(a.q1);
    }
    if (r.ragdoll) {
      if (!a.parts) {
        a.torn = hasVehicle() ? buildLimbs(r.colour, a.model.ill) : null;
        a.parts = a.torn?.parts ?? buildRider(r.colour, a.model.ill);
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
    if (a.thrown !== !!r.ragdoll) for (const c of a.model.crew) c.mesh.geometry = r.ragdoll || a.hidden ? c.empty : c.whole;
    a.thrown = !!r.ragdoll;
  }

  /** Gives everybody a new model who drives something else than before. */
  private renew(): void {
    this.race.racers.forEach((r, i) => {
      const old = this.list[i];
      // Another tyre or a plate on the nose shows as well, but not while somebody is out of their seat.
      if (old.kind === r.vehicle.kind && (old.fitted === fittedTo(r) || r.ragdoll || old.thrown)) return;
      if (old.kind !== r.vehicle.kind) this.crashes?.forget(i);
      this.drop(old);
      const a = (this.list[i] = this.make(r));
      if (old.kind !== r.vehicle.kind) return;
      // It is still the same vehicle, so it stays dirty, and a wheel that is off does not come off again.
      a.model.dirt.value = old.model.dirt.value;
      a.model.cover.uCake.value.copy(old.model.cover.uCake.value);
      for (const k of ['uCaked', 'uSlimy', 'uFrost'] as const) a.model.cover[k].value = old.model.cover[k].value;
      if (old.model.real && a.model.real) {
        a.model.real.inherit(old.model.real);
        this.crashes?.swap(i, a.model.real);
      }
      [a.lost, a.bare, a.popped] = [old.lost, old.bare, old.popped];
      a.model.wheels.forEach((w, k) => {
        for (const wheel of w.twin ? [w.spin, w.twin] : [w.spin]) wheel.visible = !(a.lost & (1 << (a.kind === 'bike' ? k * 2 : k)));
      });
    });
  }

  /** Call this after every physics step. */
  capture(): void {
    this.renew();
    if (this.kept) this.kept.push(this.race.racers.map((r) => this.poseOf(r)));
    else this.race.racers.forEach((r, i) => this.read(r, this.list[i]));
    this.crashes?.step((id) => this.list[id].model.real, (id) => this.list[id].p1.distanceTo(this.eye));
    this.gore?.step((id) => this.list[id].torn, (id) => this.list[id].model.real, this.eye);
  }

  /** What has happened since the picture became slow, step by step, and how much of it people have seen, in seconds of the race. */
  private kept: Pose[][] | null = null;
  private seen = 0;

  private poseOf(r: Racer): Pose {
    const { pos, rot } = seen(r);
    const p = new THREE.Vector3().copy(pos as THREE.Vector3);
    const q = new THREE.Quaternion().copy(rot as THREE.Quaternion);
    const { ragdoll } = r;
    return { p, q, limbs: ragdoll && PARTS.map((part) => ({ p: new THREE.Vector3().copy(ragdoll.bodies[part].translation() as THREE.Vector3), q: new THREE.Quaternion().copy(ragdoll.bodies[part].rotation() as THREE.Quaternion) })) };
  }

  /** From now on the picture may go slower than the race, until it goes back to what is happening right then. */
  slow(on: boolean): void {
    if (on === !!this.kept) return;
    this.kept = on ? [this.race.racers.map((r) => this.poseOf(r))] : null;
    this.seen = 0;
    // It is a cut, so nobody slides from where they were on the picture.
    if (!on) for (let i = 0; i < 2; i++) this.capture();
  }

  /** Shows what happened a while ago. `dt` is how much of the race people see in this frame. It answers how far between two steps that is. */
  private late(dt: number, kept: Pose[][]): number {
    this.seen = Math.min(this.seen + dt, (kept.length - 1) * DT);
    const k = Math.min(kept.length - 1, Math.floor(this.seen / DT));
    const next = kept[Math.min(kept.length - 1, k + 1)];
    this.list.forEach((a, i) => {
      const [was, now] = [kept[k][i], next[i]];
      a.p0.copy(was.p);
      a.q0.copy(was.q);
      // Whoever came back somewhere else in between does not fly there.
      const jumps = was.p.distanceToSquared(now.p) > 9;
      a.p1.copy(jumps ? was.p : now.p);
      a.q1.copy(jumps ? was.q : now.q);
      if (a.limbs && was.limbs && now.limbs) PARTS.forEach((part, j) => {
        const l = a.limbs![part];
        l.p0.copy(was.limbs![j].p);
        l.q0.copy(was.limbs![j].q);
        l.p1.copy(now.limbs![j].p);
        l.q1.copy(now.limbs![j].q);
      });
    });
    return clamp(this.seen / DT - k, 0, 1);
  }

  /** Call this once per frame. `t` says how far the frame is between the last two steps, and `alarm` who has the bomb on their roof, where somebody plays with one. */
  draw(t: number, dt: number, eye: THREE.Vector3, alarm?: Alarm): void {
    // With friends, the news from the server can change a vehicle after the last step.
    this.renew();
    if (this.kept) t = this.late(dt * PACE, this.kept);
    this.tracks?.tick(dt * PACE);
    this.frames++;
    this.eye.copy(eye);
    const counts = !!this.heist && this.race.time < this.heist.from;
    this.race.racers.forEach((r, i) => {
      const a = this.list[i];
      const v = r.vehicle;
      if (r.gone) {
        a.under.visible = false;
        // Whoever has driven off the cliff behind the finish line is moved from there.
        if (!a.lent) a.model.root.visible = false;
        if (a.parts) for (const part of PARTS) a.parts[part].visible = false;
        return;
      }
      const s = v.spec;
      // Whoever others can go through blinks. While everybody waits for a round of a heist, that says nothing.
      const phantom = this.isGhost(r);
      if (!phantom && (v.ghost || a.blinks)) a.model.root.visible = !v.ghost || counts || (this.race.time * 2.5) % 1 < 0.7;
      a.blinks = v.ghost;
      a.model.root.position.lerpVectors(a.p0, a.p1, t);
      a.model.root.quaternion.slerpQuaternions(a.q0, a.q1, t);
      if (v.fit.engine === 'redline' && v.heat > 0.4 && !v.stalled) {
        // An engine that is about to blow shakes the whole vehicle.
        const much = (v.heat - 0.4) * 0.09;
        a.model.root.position.x += (Math.random() - 0.5) * much;
        a.model.root.position.y += Math.random() * much;
        a.model.root.position.z += (Math.random() - 0.5) * much;
      }
      const bike = v.kind === 'bike';
      this.turn(a, !!this.race.infected?.sick(r), dt);
      if (phantom) a.under.visible = false;
      else this.shade(a, s);
      // In slow motion the wheels are where they are now, and the picture is not.
      if (!this.kept && this.group.visible) this.tracks?.mark(i, a.model.root, eye);
      if (this.few) {
        const far = a.model.root.position.distanceTo(eye);
        for (const k of ['body', 'wheels'] as const) for (const o of a.casters[k]) o.castShadow = far < NEAR[k];
      }
      // Mud sticks quickly and dust slowly, and the river washes it all off.
      const dirt = a.model.dirt;
      const pace = v.grounded ? Math.min(1, Math.abs(v.speed) / 20) : 0;
      dirt.value = THREE.MathUtils.clamp(dirt.value + dt * (v.inWater ? -0.55 : pace * (0.008 + v.mud * 0.2)), 0.04, 1);
      const sticky = stickyUnder(this.race.track, v);
      cake(a.model.cover, v, sticky, dt);
      if (bike) {
        this.tip(a, r, dt);
      }
      if (a.model.bumper) (v.fit.move ? stomp : swing)(a.model, r.used);
      a.model.wheels.forEach((w, k) => {
        const sim = bike ? [v.wheels[k * 2], v.wheels[k * 2 + 1]] : [v.wheels[k]];
        const drop = sim.reduce((n, x) => n + x.drop, 0) / sim.length;
        const y = s.wheelY + s.travel - 12 / 105 - drop;
        w.mount.position.y += (y - w.mount.position.y) * Math.min(1, dt * 25);
        w.spin.rotation.x = sim[0].spin * (w.turns ?? 1);
        // The front wheel of a bot's bike, which always slides, points down the road, whichever way the rest of it points.
        const slide = v.speed > 3 ? v.askew : 0;
        if (sim[0].front) (w.steer ?? w.mount).rotation.y = bike && !v.ride ? THREE.MathUtils.clamp(v.steerAngle * (slide ? 0.3 : 0.8) - slide, -0.8, 0.8) : v.shown;
        // Here all four wheels seem to steer.
        else if (!bike) w.mount.rotation.y = v.feel?.name === 'look' ? -v.steerAngle * 0.7 : v.hindAngle;
      });
      if (a.lost !== v.lost) this.unscrew(a, v);
      this.shred(a, r, dt * PACE);
      const { real } = a.model;
      if (real) {
        a.model.root.updateMatrixWorld(true);
        const far = a.model.root.position.distanceTo(eye);
        // What is far away gets its dirt less often.
        const every = far < 12 ? 2 : far < 40 ? 6 : 20;
        if ((this.frames + i) % every === 0) real.soil(v, Math.min(0.5, dt * every), 1, sticky === 'mud');
        real.near = far < 26;
      }
      if (a.model.spare) a.model.spare.visible = !!this.lives!.spares(r);
      if (a.seated) a.seated.visible = !r.ragdoll && !a.hidden;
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
    this.crashes?.draw(dt * PACE, eye);
    this.gore?.draw(dt * PACE);
    for (const a of this.list) a.model.real?.pose(a.model.wheels.map((w) => w.mount), specOf(a.kind).wheelY, a.model.bumper?.rotation.x);
    this.loose.tick(dt * PACE);
    this.shreds.tick(dt * PACE);
    this.bombs.draw();
    this.bubbles.draw(dt, eye, (id) => this.list[id].model.root.position);
    this.moves.draw(t, this.torches());
    const game = lastOf(this.race);
    const last = alarm ? alarm.shown : game?.marked;
    if (game) this.fuse!.draw(last ? this.list[last.id].model : null, game.fuse / FUSE.each, alarm?.beat ?? 0, eye);
  }

  /** Shows how the tyres burn, tears them apart one after the other once they pop, and puts new ones on. */
  private shred(a: Actor, r: Racer, dt: number): void {
    const v = r.vehicle;
    const burnt = v.scorched ? this.race.moves.burnt(r) : 0;
    a.popped = v.flat ? a.popped + dt : 0;
    if (!v.flat) a.bare = 0;
    const sunk = (1 - v.round) * v.spec.wheelR;
    a.model.wheels.forEach((w, k) => {
      if (v.flat && !(a.bare & (1 << k)) && a.popped > LAG[k]) {
        a.bare |= 1 << k;
        if (w.spin.visible) {
          const at = w.spin.getWorldPosition(new THREE.Vector3());
          const out = new THREE.Vector3(Math.sign(w.mount.position.x), 0, 0).applyQuaternion(a.model.root.quaternion).setY(0);
          this.shreds.add(at, v.car ? v.spec.wheelR : wheelOf(v.kind), v.expected, out);
          this.pops.push({ id: r.id, at, first: k === 0 });
        }
      }
      for (const wear of w.wear) wear(!!(a.bare & (1 << k)), sunk, burnt);
    });
    if (a.bare && v.grounded) {
      // What is left of the tyres is not round, so it shakes the vehicle.
      const much = SHAKES * Math.min(1, Math.abs(v.speed) / 10);
      const turned = v.wheels[2].spin * 2;
      a.model.root.position.y += Math.abs(Math.sin(turned)) * much;
      a.model.root.rotateZ(Math.sin(turned * 1.3) * much * 0.5);
    }
  }

  /** Where the tyres burn, with a number that stays the same for each of them. */
  private torches(): Torch[] {
    return this.race.racers.flatMap((r) => {
      const { vehicle: v } = r;
      const { model } = this.list[r.id];
      if (!v.scorched || !v.crewed || r.gone) return [];
      model.root.updateMatrixWorld(true);
      // The flames grow until the tyres pop.
      const burnt = this.race.moves.burnt(r);
      return model.wheels.filter((w) => w.spin.visible).flatMap((w, k) => [0, 1].map((back) => {
        // One tongue stands on the outside of the wheel, and the other one trails behind it.
        const at = w.mount.localToWorld(new THREE.Vector3(Math.sign(w.mount.position.x) * 0.3, 0, back ? -v.spec.wheelR * 0.9 : 0.1));
        return { x: at.x, y: at.y - v.spec.wheelR * 0.7, z: at.z, seed: r.id * 5.3 + k * 1.7 + back * 0.6, left: Math.min(1, v.scorched * 2) * (0.75 + 0.6 * burnt) * (0.9 + v.spec.wheelR * 0.6) };
      }));
    });
  }

  /** Turns somebody green in 0.4 seconds, with a flash at the end of it, or makes them healthy again. */
  private turn(a: Actor, sick: boolean, dt: number): void {
    const { ill } = a.model;
    // The first frame of a page can lie a little in the past.
    dt = Math.max(0, dt);
    if (!sick) {
      ill.value = Math.max(0, Math.min(1, ill.value) - dt / 0.4);
      a.flash = true;
    } else if (a.flash) {
      ill.value = Math.min(2, ill.value + dt * 5);
      a.flash = ill.value < 2;
    } else ill.value = Math.max(1, ill.value - dt * 1.6);
  }

  /** Leans a bike into its bend. The physics keeps it square to the ground, so this is only for the eye. */
  private tip(a: Actor, r: Racer, dt: number): void {
    const v = r.vehicle;
    const own = v.ride ? 1 : 0;
    let want = 0;
    if (v.crewed) {
      // The lean comes from how hard it really turns, and not from the key that is down. For people that is the way that it goes, because the nose also swings when a slide begins or ends.
      const bend = v.grounded || (own && v.airTime < LEAN.hop) ? (v.ride?.tip ?? LEAN.most[0]) * (1 - own * LEAN.less * Math.min(1, Math.abs(v.askew) / LEAN.deep)) * Math.tanh(((own ? v.bending : v.body.angvel().y) * v.speed) / LEAN.force[own]) : 0;
      // On a slope that falls away to the side, the rider stays nearly upright.
      side.set(1, 0, 0).applyQuaternion(a.q1);
      want = -bend - THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(side.y, -1, 1)), -0.5, 0.5) * LEAN.level;
    }
    a.lean += (want - a.lean) * (1 - Math.exp(-LEAN.quick[own] * dt));
    // It turns where the tyres touch the ground, so that the wheels do not swing out to the side.
    const { tilt, wheels } = a.model;
    pivot(tilt, a.lean, (wheels[0].mount.position.y + wheels[1].mount.position.y) / 2 - v.spec.wheelR);
    // The rider leans less than the bike does.
    if (a.seated) pivot(a.seated, -a.lean * LEAN.rider[own], HIPS[v.frame ?? 'bike']);
  }

  /** Lets the wheels go that have just come off, and hides them on the vehicle. */
  private unscrew(a: Actor, v: Racer['vehicle']): void {
    const fresh = v.lost & ~a.lost;
    a.lost = v.lost;
    a.model.root.updateMatrixWorld(true);
    a.model.wheels.forEach((w, k) => {
      // The physics gives a bike two wheels side by side, where the picture has one.
      const bit = 1 << (v.kind === 'bike' ? k * 2 : k);
      const away = new THREE.Vector3(v.kind === 'bike' ? 0 : Math.sign(w.mount.position.x), 0, 0).applyQuaternion(a.model.root.quaternion).setY(0);
      for (const wheel of w.twin ? [w.spin, w.twin] : [w.spin]) {
        if (fresh & bit) this.loose.add(wheel, (v.car ? v.spec.wheelR : wheelOf(v.kind)) / (w.turns ?? 1), v.expected, away);
        wheel.visible = !(v.lost & bit);
      }
    });
  }

  /** Somebody has lost their spare wheel, which rolls away behind them. */
  shed(id: number): void {
    const { root, spare } = this.list[id].model;
    const v = this.race.racers[id].vehicle;
    if (!spare) return;
    root.updateMatrixWorld(true);
    this.loose.add(spare, spareRadius(v.kind), v.expected, new THREE.Vector3(0, 0, -1).applyQuaternion(root.quaternion).setY(0));
  }

  /** Lays the shade on the ground, or a green light under somebody infected. It fades as the vehicle leaves the ground or rolls over. */
  private shade(a: Actor, s: Spec): void {
    const { position: p, quaternion: q } = a.model.root;
    // It may be on a bridge.
    const heightAt = (x: number, z: number): number => this.race.track.floorAt(x, p.y, z);
    const y = heightAt(p.x, p.z);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const high = p.y + s.wheelY - s.wheelR - y;
    const dark = Math.max(0, 1 - Math.max(0, high) / 1.6) * Math.max(0, up.y);
    a.under.visible = dark > 0.02;
    if (!a.under.visible) return;
    const ill = Math.min(1, a.model.ill.value);
    a.under.material.opacity = dark * 0.85;
    a.under.material.color.lerpColors(underneath.color, GREEN, ill * 0.8);
    const slope = new THREE.Vector3(heightAt(p.x - 1, p.z) - heightAt(p.x + 1, p.z), 2, heightAt(p.x, p.z - 1) - heightAt(p.x, p.z + 1)).normalize();
    const nose = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const side = new THREE.Vector3().crossVectors(slope, nose).normalize();
    a.under.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, slope, nose.crossVectors(side, slope)));
    a.under.position.set(p.x, y, p.z).addScaledVector(slope, 0.05);
    a.under.scale.set((s.wheelX + s.wheelR) * (2.5 + ill * 1.3), 1, (s.front + s.wheelR) * (2.6 + ill * 0.9));
  }

  /** Takes the driver of this vehicle out of the picture, and puts everybody else back. */
  hide(id: number | null): void {
    this.list.forEach((a, i) => {
      if (a.hidden === (i === id)) return;
      a.hidden = i === id;
      for (const c of a.model.crew) c.mesh.geometry = a.thrown || a.hidden ? c.empty : c.whole;
      if (a.seated) a.seated.visible = !a.thrown && !a.hidden;
    });
  }

  /** The body of a vehicle, which leans with a bike. */
  body(i: number): THREE.Object3D {
    return this.list[i].model.tilt;
  }

  /** Where the camera should look: the vehicle, or the rider who is flying through the air. */
  focus(i: number, out: THREE.Vector3): THREE.Vector3 {
    const a = this.list[i];
    return a.thrown && a.parts ? out.copy(a.parts.torso.position) : out.copy(a.model.root.position);
  }
}
