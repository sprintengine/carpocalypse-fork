import * as THREE from 'three';
import type { Avalanche, Boulder, Ember, Tree } from '../sim/calamity';
import { clamp, lerp, rng, smoothstep } from '../sim/noise';
import { rollAt, WHEEL } from '../sim/bigwheel';
import { POND } from '../sim/maps/carnivalroute';
import { DT, type Race } from '../sim/race';
import type { Track } from '../sim/track';
import { add, v3, type V3 } from '../sim/vec';
import type { Particles } from './fx';
import { free } from './kit';
import { boulderGeometry, noiseTile, rockMaterial } from './rock';
import type { Stage } from './stage';

/** How it sounds. `near` runs from 0 far away to 1 right here. */
export interface Noises { quake: (near: number) => void; crack: (near: number) => void; blast: (near: number) => void; splash: (near: number) => void }

/** What a frame of it needs. */
interface Moment {
  /** The seconds since it began, now and in the last frame. */
  t: number;
  was: number;
  dt: number;
  fx: Particles;
  /** Fewer sparks, for phones. */
  few: number;
}
interface Show {
  /** Moves everything to where it is at that moment, and returns what is loudest there: its place, and how strongly the ground shakes. */
  draw: (m: Moment) => { at: V3; force: number };
  dispose?: () => void;
}

const UP = new THREE.Vector3(0, 1, 0);
const { sin, cos, PI, random } = Math;
const any = (n: number): number => (random() - 0.5) * 2 * n;
/** Something that happens `rate` times a second. */
const times = (rate: number, dt: number): number => Math.floor(rate * dt + random());
const passed = (m: Moment, at: number): boolean => m.was < at && m.t >= at && m.t - m.was < 0.5;

/** The one big thing that happens in a race. Everything follows the plan from the rules, and only the dust is made up here. */
export class CalamityModel {
  readonly group = new THREE.Group();
  private readonly show: Show;
  private was = -1;
  /** Where the camera is. */
  private readonly eye = new THREE.Vector3();
  private frames = 0;

  constructor(private readonly race: Race, private readonly stage: Stage, private readonly lean: boolean, private readonly noises: Noises | null) {
    const { plan } = race.calamity!;
    this.show = plan.kind === 'boulder' ? this.boulder(plan) : plan.kind === 'tree' ? this.tree(plan) : plan.kind === 'avalanche' ? this.avalanche(plan) : plan.kind === 'ember' ? this.ember(plan) : plan.kind === 'wheel' ? this.wheel(plan.end) : this.train();
    // Every shader gets ready during the countdown, so that nothing jerks when it begins.
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  /** Call this once per frame. `part` says how far the frame is between the last two steps. It returns how much the camera shakes. */
  draw(part: number, dt: number, eye: THREE.Vector3): number {
    const { calamity, time } = this.race;
    const { since, plan } = calamity!;
    const t = since === null ? -1 : time - DT * (1 - part) - since;
    if (this.frames++ === 4) this.group.traverse((o) => (o.frustumCulled = !o.userData.wide));
    const over = t > plan.end;
    this.group.visible = this.frames < 5 || (!over && (t >= 0 || plan.kind === 'tree' || plan.kind === 'boulder'));
    if (over) {
      if (this.was <= plan.end) this.noises?.quake(0);
      this.was = t;
      return 0;
    }
    this.eye.copy(eye);
    const { at, force } = this.show.draw({ t, was: this.was, dt, fx: this.stage.fx, few: this.lean ? 0.42 : 1 });
    this.was = t;
    if (t < 0) return 0;
    const far = eye.distanceTo(at as THREE.Vector3);
    this.noises?.quake(clamp(force, 0, 1) * clamp(1.15 - far / 260, 0, 1));
    return force * 0.42 * clamp(1.1 - far / 170, 0, 1) ** 1.5;
  }

  dispose(): void {
    this.noises?.quake(0);
    this.show.dispose?.();
    free(this.group);
  }

  /** How loud something is there. */
  private near(at: V3): number {
    return clamp(1.15 - this.eye.distanceTo(at as THREE.Vector3) / 240, 0, 1);
  }
  private solid(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  private boulder(plan: Boulder): Show {
    const { track } = this.race;
    const { trail, cloud, bits, stones } = rubble(track);
    const rock = this.solid(boulderGeometry(2, false).scale(plan.r, plan.r, plan.r), rubble(track).rock());
    this.group.add(rock);
    const at = new THREE.Vector3().copy(plan.at(0)!.a as THREE.Vector3);
    const [old, axis, turn] = [at.clone(), new THREE.Vector3(), new THREE.Quaternion()];
    rock.position.copy(at);
    let bumped = 0;
    let fallen = 0;
    return {
      draw: ({ t, dt, fx, few, was }) => {
        const body = t < 0 ? null : plan.at(t);
        if (body) {
          at.copy(body.a as THREE.Vector3);
          const step = axis.copy(at).sub(old);
          const high = step.y / Math.max(dt, 1e-3);
          step.y = 0;
          const far = step.length();
          // It turns as far as it rolls.
          if (far > 1e-4 && far < 6) rock.quaternion.premultiply(turn.setFromAxisAngle(axis.crossVectors(UP, step).normalize(), far / plan.r));
          rock.position.copy(at);
          old.copy(at);
          const ground = track.heightAt(at.x, at.z);
          const low = at.y - ground < plan.r + 0.6;
          const foot = v3(at.x, ground + 0.4, at.z);
          const speed = far / Math.max(dt, 1e-3);
          if (t < 1.2) for (let i = times(26 * few, dt); i > 0; i--) fx.emit(add(foot, v3(any(4), 0, any(4))), v3(any(2), 1, any(2)), { colour: trail[0], size: 2, life: 1.3, alpha: 0.5, grow: 2 });
          // Stones come loose and run ahead of it.
          for (let i = times((t < 1.2 ? 30 : 16) * few, dt); i > 0; i--) fx.emit(add(foot, v3(any(4), 0.5, any(4))), v3(any(5), 4, any(5)), { kind: 'drop', colour: stones[random() < 0.5 ? 0 : 1], size: 0.35, life: 1.2, alpha: 1, gravity: 13, grow: 0 });
          if (low && speed > 4) for (let i = times(speed * 5.5 * few, dt); i > 0; i--) fx.emit(add(foot, v3(any(3), 0.3, any(3))), v3(any(3), 1.6 + random() * 2.5, any(3)), { colour: random() < 0.6 ? cloud : trail[1], size: 2.6, life: 1.9, alpha: 0.62, grow: 2 });
          // It comes down hard after a fall.
          if (low && fallen < -9 && high > fallen + 6 && t - bumped > 0.35) {
            bumped = t;
            fx.burst(foot, Math.round(26 * few), 9, 4, { colour: cloud, size: 3.4, life: 2, alpha: 0.7, grow: 2 });
            fx.burst(foot, Math.round(22 * few), 9, 8, { kind: 'drop', colour: bits, size: 0.42, life: 1.5, alpha: 1, gravity: 13, grow: 0 });
            this.noises?.blast(this.near(at));
          }
          fallen = high;
        } else if (t >= 0 && was < plan.breaks) {
          for (const [n, colour] of [[34, cloud], [22, trail[1]]] as const) fx.burst(at, Math.round(n * few), 9, 6, { colour, size: 4.2, life: 2.2, alpha: 0.75, grow: 1.8 });
          fx.burst(at, Math.round(60 * few), 10, 10, { kind: 'drop', colour: bits, size: 0.6, life: 1.8, alpha: 1, gravity: 13, grow: 0 });
          this.noises?.blast(this.near(at));
        }
        rock.visible = t < plan.breaks;
        const force = t < 0 || !body ? 0 : t < 1.2 ? 0.45 * smoothstep(0, 0.4, t) : 0.6 + (t - bumped < 0.25 ? 0.9 : 0);
        return { at, force };
      },
    };
  }

  private tree(plan: Tree): Show {
    const { track } = this.race;
    const { prop } = plan;
    const own = this.stage.fell!(prop);
    const [whole, top, squash] = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    // Only the part above the ground is a tree. Below it the roots end in a lump of earth.
    const geo = own.trunk;
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < -1) p.setXYZ(i, p.getX(i) * 0.6, -3.4, p.getZ(i) * 0.6);
    const earth = new THREE.MeshStandardMaterial({ color: '#5a3018', roughness: 1, vertexColors: true });
    const clod = this.solid(boulderGeometry(1, this.lean).scale(4.6, 2.5, 4.6).translate(0, -2.9, 0), earth);
    whole.add(this.solid(geo, own.bark), clod);
    top.add(own.crown);
    squash.add(top);
    this.group.add(whole, squash);
    const yaw = new THREE.Quaternion().setFromAxisAngle(UP, prop.yaw);
    const hinge = new THREE.Vector3(plan.way.z, 0, -plan.way.x);
    const q = new THREE.Quaternion();
    const line = (d: number): V3 => v3(prop.x + plan.way.x * d, 0, prop.z + plan.way.z * d);
    const floor = (d: number): V3 => {
      const l = line(d);
      return { ...l, y: track.floorAt(l.x, prop.y + 3, l.z) };
    };
    const [foot, over] = [v3(prop.x, prop.y + 1, prop.z), floor(20)];
    return {
      draw: (m) => {
        const { t, fx, few, dt } = m;
        const now = Math.max(0, t);
        const angle = plan.angle(now);
        const down = plan.sunk(now);
        q.setFromAxisAngle(hinge, angle).multiply(yaw);
        // It tears itself out of the ground on the side that it falls to.
        for (const g of [whole, top]) {
          g.quaternion.copy(q);
          g.scale.setScalar(prop.scale);
        }
        whole.position.set(prop.x, prop.y - down, prop.z);
        const past = now - plan.hit;
        // The crown is crushed on the ground, and springs back a little.
        const flat = past < 0 ? 1 : 0.42 + 0.58 * Math.exp(-past * 9) + 0.07 * Math.exp(-past * 3) * sin(past * 14);
        const ground = floor(56).y;
        squash.position.set(0, ground, 0);
        squash.scale.y = flat * (1 - 0.85 * smoothstep(0, 1, (now - plan.hit - 2.3) / 2.4));
        top.position.set(prop.x, prop.y - ground - down, prop.z);
        if (t < 0) return { at: foot, force: 0 };
        const turning = (plan.angle(now + 0.05) - angle) * 20;
        if (past < 0) {
          for (const at of [0.05, 0.75, 1.35, 1.9]) if (passed(m, at)) {
            this.noises?.crack(this.near(foot));
            fx.burst(foot, Math.round(16 * few), 7, 7, { kind: 'drop', colour: '#4a2814', size: 0.42, life: 1.4, alpha: 1, gravity: 13, grow: 0 });
            fx.burst(foot, Math.round(9 * few), 5, 3, { colour: '#9a7a58', size: 2.6, life: 1.6, alpha: 0.55, grow: 2 });
          }
          // Mud flies from the roots, and leaves rain from the crown.
          for (let i = times((14 + turning * 40) * few, dt); i > 0; i--) fx.emit(add(foot, v3(any(4.5), 0, any(4.5))), v3(any(3), 4 + random() * 4, any(3)), { kind: 'drop', colour: random() < 0.5 ? '#4a2814' : '#6d4022', size: 0.38, life: 1.2, alpha: 1, gravity: 13, grow: 0 });
          const high = 44 * prop.scale;
          for (let i = times((26 + turning * 60) * few, dt); i > 0; i--) {
            const d = 8 + random() * high;
            fx.emit(v3(prop.x + plan.way.x * d * sin(angle) + any(12), prop.y + cos(angle) * d + any(3), prop.z + plan.way.z * d * sin(angle) + any(12)), v3(any(2), -1.5, any(2)), { kind: 'drop', colour: random() < 0.5 ? '#5f9a34' : '#8ab84a', size: 0.36, life: 2.4, alpha: 1, gravity: 2.2, grow: 0, spread: 2 });
          }
        }
        if (passed(m, plan.hit)) {
          this.noises?.blast(this.near(over));
          this.noises?.crack(this.near(over));
          this.noises?.splash(this.near(over) * 0.8);
          for (let d = 7; d < 52; d += 3) {
            const at = add(floor(d), v3(0, 0.5, 0));
            fx.burst(at, Math.round(9 * few), 9, 6, { kind: 'drop', colour: d % 2 ? '#5d3419' : '#7a4825', size: 0.42, life: 1.5, alpha: 1, gravity: 13, grow: 0 });
            fx.burst(at, Math.round(5 * few), 8, 2.5, { colour: '#a08a68', size: 3.6, life: 2.2, alpha: 0.6, grow: 1.8 });
            if (d > 32) fx.burst(at, Math.round(16 * few), 10, 10, { kind: 'drop', colour: d % 2 ? '#5f9a34' : '#8ab84a', size: 0.42, life: 3, alpha: 1, gravity: 4, grow: 0, spread: 3 });
          }
        }
        // The mud bubbles where it sinks.
        if (past > 2.2 && past < 4.6) for (let i = times(70 * few, dt); i > 0; i--) {
          const at = floor(8 + random() * 26);
          fx.emit(add(at, v3(any(2.4), 0.3, any(2.4))), v3(any(1.5), 2.6, any(1.5)), { kind: 'drop', colour: random() < 0.5 ? '#5d3419' : '#7a4825', size: 0.4, life: 0.9, alpha: 1, gravity: 12, grow: 0 });
        }
        return { at: past < -0.4 ? foot : over, force: past < 0 ? 0.3 + turning * 0.5 : 1.7 * Math.exp(-past * 4) + (past > 2.2 && past < 4.2 ? 0.2 : 0) };
      },
      dispose: () => own.back(),
    };
  }

  private avalanche(plan: Avalanche): Show {
    const { track } = this.race;
    const r = rng(8);
    const n = this.lean ? 34 : 90;
    const along = v3(-plan.way.z, 0, plan.way.x);
    const lumps = Array.from({ length: n }, (_, i) => ({ u: ((i + r()) / n) * 2 - 1, lag: -4 + r() ** 1.4 * 22, size: 0.7 + r() ** 2 * 2.3, hop: 0.6 + r() * 1.8, beat: 4 + r() * 5, phase: r() * 7, spin: 2 + r() * 4 }));
    const mesh = new THREE.InstancedMesh(boulderGeometry(3, true), new THREE.MeshStandardMaterial({ color: '#dce8fa', roughness: 0.9, vertexColors: true, emissive: '#7f9fd0', emissiveIntensity: 0.12 }), n);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.wide = true;
    this.group.add(mesh);
    const o = new THREE.Object3D();
    const place = (far: number, u: number): V3 => {
      const at = add(plan.from, v3(plan.way.x * far + along.x * u * plan.wide, 0, plan.way.z * far + along.z * u * plan.wide));
      return { ...at, y: track.heightAt(at.x, at.z) };
    };
    return {
      draw: (m) => {
        const { t, dt, fx, few } = m;
        const far = plan.far(Math.max(0, t));
        const on = t > 0 && far < plan.long - 0.1;
        const speed = on ? (plan.far(t + 0.05) - plan.far(t)) * 20 : 0;
        const left = on ? 0 : smoothstep(0, 1.6, t - (plan.end - 2.5));
        lumps.forEach((l, i) => {
          // The front is a tongue: its middle is ahead of its sides.
          const d = Math.max(0, far - Math.max(0, l.lag) - l.u * l.u * 7 + Math.min(0, l.lag) * -0.6);
          const at = place(d, l.u);
          const size = l.size * smoothstep(0, 0.8, t - 0.7 - l.phase * 0.12) * (1 - left);
          const hop = Math.abs(sin(t * l.beat + l.phase)) * l.hop * clamp(speed / 20, 0, 1);
          o.position.set(at.x, at.y + size * 0.5 + hop, at.z);
          o.quaternion.setFromAxisAngle(along as THREE.Vector3, -(d / 2.2) * (l.spin / 3) - l.phase);
          o.scale.setScalar(Math.max(0.001, size));
          o.updateMatrix();
          mesh.setMatrixAt(i, o.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
        const mid = place(far, 0);
        if (t < 0) return { at: mid, force: 0 };
        // The slope breaks loose along a line.
        if (passed(m, 0.05) || passed(m, 0.6) || passed(m, 1.3)) {
          this.noises?.crack(this.near(mid));
          for (let u = -1; u <= 1; u += 0.14) fx.burst(add(place(0, u), v3(0, 0.8, 0)), Math.round(4 * few), 4, 4, { colour: '#f3f8ff', size: 3.4, life: 1.8, alpha: 0.8, grow: 1.8 });
          // The cloud over it stands higher than any bank beside the road.
          for (let i = Math.round(26 * few); i > 0; i--) fx.emit(add(place(random() * 6, any(1)), v3(0, 2, 0)), v3(plan.way.x * 5 + any(3), 9 + random() * 9, plan.way.z * 5 + any(3)), { colour: random() < 0.5 ? '#c6d6ee' : '#f3f8ff', size: 7, life: 2.6, alpha: 0.85, grow: 1.5 });
        }
        if (t < 2.2) for (let i = times(90 * few, dt); i > 0; i--) fx.emit(add(place(random() * 5, any(1)), v3(0, 0.6, 0)), v3(plan.way.x * 4, 2.5, plan.way.z * 4), { colour: '#f3f8ff', size: 3, life: 1.6, alpha: 0.75, grow: 2 });
        if (on && speed > 0) {
          // A wall of powder boils up over the front, and thin snow hangs behind it.
          const go = v3(plan.way.x * speed, 0, plan.way.z * speed);
          for (let i = times(300 * few, dt); i > 0; i--) {
            const u = any(1);
            const lag = u * u * 7 + random() ** 2 * 10;
            const high = random() ** 1.3 * 6.5;
            const keep = 0.95 + random() * 0.5;
            fx.emit(add(place(Math.max(0, far - lag + 2.5), u), v3(0, 0.8 + high, 0)), v3(go.x * keep + any(3), 2.5 + random() * 5, go.z * keep + any(3)), { colour: high > 3.4 ? '#fbfdff' : random() < 0.5 ? '#dbe7f8' : '#a9c0e2', size: 4.6, life: 1.25, alpha: 0.92, grow: 1.1 });
          }
          for (let i = times(44 * few, dt); i > 0; i--) fx.emit(add(place(Math.max(0, far - 3 - random() * 8), any(0.9)), v3(0, 6 + random() * 4, 0)), v3(go.x * 0.8 + any(3), 6 + random() * 6, go.z * 0.8 + any(3)), { colour: random() < 0.5 ? '#c6d6ee' : '#f3f8ff', size: 7.5, life: 1.9, alpha: 0.8, grow: 1.3 });
          for (let i = times(60 * few, dt); i > 0; i--) fx.emit(add(place(Math.max(0, far - 14 - random() * 12), any(1)), v3(0, 2, 0)), v3(go.x * 0.2, 1.2, go.z * 0.2), { colour: '#eaf2fd', size: 6.5, life: 2.4, alpha: 0.4, grow: 1.4 });
          for (let i = times(130 * few, dt); i > 0; i--) fx.emit(add(place(far + 1.5, any(1)), v3(0, 0.8, 0)), v3(go.x * 1.25 + any(3), 5 + random() * 5, go.z * 1.25 + any(3)), { kind: 'drop', colour: '#ffffff', size: 0.42, life: 1.1, alpha: 1, gravity: 13, grow: 0 });
        }
        return { at: mid, force: on ? 0.4 + 0.6 * clamp(speed / 22, 0, 1) : 0 };
      },
    };
  }

  /** The noise of a train that jumps the rails. The stage draws it with all of its dust and fire, because it is there from the start of the race. */
  private train(): Show {
    const { calamity } = this.race;
    const railway = this.race.railway!;
    // The first car hits the road, and the others run into it one after the other.
    const bangs = [0.1, 0.75, 1.5, 2.3, 3.4];
    return {
      draw: (m) => {
        const from = railway.jumps;
        const at = v3();
        if (from === null) return { at, force: 0 };
        const age = calamity!.since! + m.t - from;
        const head = railway.times.cars(from + Math.max(0, age), from)[0];
        if (!head || age < 0) return { at, force: 0 };
        Object.assign(at, { x: head.x, y: head.y, z: head.z });
        const was = age - (m.t - m.was);
        bangs.forEach((when, i) => {
          if (was >= when || age < when || age - was > 0.5) return;
          const near = this.near(at) * (1 - i * 0.12) + 0.12;
          if (i % 2) this.noises?.crack(near);
          else this.noises?.blast(near);
        });
        return { at, force: clamp(1 - age / 6, 0, 1) };
      },
    };
  }

  /** The noise and the dust of the big wheel. The stage moves the wheel itself, because it turns there from the start of the race. */
  private wheel(end: number): Show {
    const { track } = this.race;
    const lands = end - WHEEL.sinks;
    const at = v3();
    return {
      draw: (m) => {
        const { t, dt, fx, few } = m;
        const p = rollAt(Math.max(0, t));
        if (t < 0 || !p) return { at, force: 0 };
        Object.assign(at, { x: p.x, y: track.heightAt(p.x, p.z), z: p.z });
        const [cx, cz] = [cos(p.way), sin(p.way)];
        const axle = add(at, v3(0, WHEEL.r, 0));
        // Its bolts burst one after the other.
        for (const [i, when] of [0.15, 0.9, 1.6].entries()) if (passed(m, when)) {
          this.noises?.crack(clamp(this.near(at) + 0.25, 0, 1));
          for (const s of [-1, 1]) fx.burst(add(axle, v3(-cz * 3 * s, 0, cx * 3 * s)), Math.round((16 + i * 10) * few), 7, 6, { kind: 'glow', colour: '#ffc04a', size: 0.7, life: 1.3, alpha: 1, gravity: 12, grow: -0.3 });
        }
        if (passed(m, WHEEL.creak)) this.noises?.blast(this.near(at) * 0.8 + 0.15);
        if (t < WHEEL.creak) return { at, force: 0.35 };
        if (t < lands) {
          const v = 15;
          for (let i = times(46 * few, dt); i > 0; i--) fx.emit(add(at, v3(any(1.4) - cx * 2, 0.4, any(1.4) - cz * 2)), v3(-cx * v * 0.15 + any(4), 1.5 + random() * 2.5, -cz * v * 0.15 + any(4)), { colour: random() < 0.5 ? '#9a8fd0' : '#c9b6e8', size: 2.4, life: 1.4, alpha: 0.5, grow: 2.2 });
          for (let i = times(70 * few, dt); i > 0; i--) fx.emit(add(at, v3(any(1), 0.3, any(1))), v3(cx * v * 0.4 - cz * any(8), 3 + random() * 6, cz * v * 0.4 + cx * any(8)), { kind: 'glow', colour: ['#ff4fa0', '#38e1ee', '#ffd23c'][Math.floor(random() * 3)], size: 0.42, life: 0.9, alpha: 1, gravity: 12, grow: -0.3 });
          return { at, force: 0.75 };
        }
        // It falls over into the pond, and all of the water goes up.
        const pond = v3(POND.x, track.heightAt(POND.x, POND.z) + 1, POND.z);
        if (passed(m, lands + 0.1)) this.noises?.crack(this.near(at));
        if (passed(m, end - 0.25)) {
          this.noises?.splash(1);
          this.noises?.blast(this.near(at) * 0.9 + 0.1);
          for (let i = Math.round(90 * few); i > 0; i--) {
            const [a, q] = [random() * 2 * PI, 6 + random() * 15];
            const up = 9 + random() * 13;
            fx.emit(add(pond, v3(cos(a) * q, 0, sin(a) * q * 0.75)), v3(cos(a) * 7, up, sin(a) * 7), { kind: 'drop', colour: i % 2 ? '#bfe9ff' : '#7fc4ff', size: 0.6, life: 2.4, alpha: 1, gravity: 12, grow: 0 });
            if (i % 2) fx.emit(add(pond, v3(cos(a) * q, 0, sin(a) * q * 0.75)), v3(cos(a) * 5, up * 0.7, sin(a) * 5), { colour: '#cfe4ff', size: 4.4, life: 1.9, alpha: 0.7, gravity: 7, grow: 1.5 });
          }
        }
        return { at: pond, force: t > end - 0.3 ? 1.6 : 0.4 };
      },
    };
  }

  private ember(plan: Ember): Show {
    const { track } = this.race;
    const heat = { value: 1 };
    const mat = molten(heat);
    const lump = this.solid(boulderGeometry(4, false).scale(plan.r, plan.r, plan.r), mat);
    // The pieces that it breaks into.
    const bits = Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * 2 * PI + 0.4;
      const bit = this.solid(boulderGeometry(i % 5, true).scale(1, 0.8, 1), mat);
      return { bit, a, size: 0.7 + (i % 3) * 0.35, far: 4 + (i % 2) * 2.6 };
    });
    const spot = glow(plan.to, 8.5, track.floorAt.bind(track));
    this.group.add(lump, spot.mesh, ...bits.map((b) => b.bit));
    const axis = new THREE.Vector3(0.6, 0.35, 0.72).normalize();
    return {
      draw: (m) => {
        const { t, dt, fx, few } = m;
        const body = plan.at(t);
        const past = t - plan.hit;
        lump.visible = !!body || t < 0;
        const at = body?.a ?? (t < plan.hit ? plan.from : plan.to);
        lump.position.copy(at as THREE.Vector3);
        lump.quaternion.setFromAxisAngle(axis, Math.min(t, plan.hit) * 4.2);
        heat.value = past < 0 ? 1.5 : 1.5 - 0.95 * smoothstep(0, 2.6, past);
        // The road glows where it is going to land, more and more.
        spot.level.value = t < 0 ? 0 : past < 0 ? 1.5 * smoothstep(plan.leaves, plan.hit, t) * (0.72 + 0.28 * sin(t * (5 + t * 2.4))) : 1.25 * (1 - smoothstep(0.2, 4, past));
        for (const { bit, a, size, far } of bits) {
          bit.visible = t < 0 || past > 0;
          if (past <= 0) continue;
          const out = far * (1 - Math.exp(-past * 5));
          const [x, z] = [plan.to.x + cos(a) * out, plan.to.z + sin(a) * out];
          const s = size * (1 - smoothstep(1.6, 3, past));
          bit.position.set(x, track.floorAt(x, plan.to.y + 1, z) + s * 0.4 + Math.max(0, sin(Math.min(PI, past * 5.2))) * 2.4, z);
          bit.scale.setScalar(Math.max(0.001, s));
          bit.rotation.set(Math.min(past, 0.8) * 7, a, 0);
        }
        if (t < 0) return { at, force: 0 };
        const from = plan.from;
        // The lava swells and shoots up.
        if (t < plan.leaves + 0.9) {
          const wild = t < plan.leaves ? 0.5 : 1;
          for (let i = times(130 * few * wild, dt); i > 0; i--) fx.emit(add(from, v3(any(5), 4, any(5))), v3(any(9), (16 + random() * 22) * wild, any(9)), { kind: 'glow', colour: random() < 0.6 ? '#ff7a1c' : '#ffc04a', size: 2.3, life: 1.7, alpha: 1, gravity: 13, grow: -0.4 });
          for (let i = times(26 * few, dt); i > 0; i--) fx.emit(add(from, v3(any(6), 6, any(6))), v3(any(4), 14, any(4)), { colour: '#3b302e', size: 9, life: 2.8, alpha: 0.7, grow: 1.8 });
        }
        if (passed(m, plan.leaves)) this.noises?.blast(this.near(from) * 0.8 + 0.2);
        // So close to the camera its flames would hide everything.
        if (body && past < 0 && this.eye.distanceTo(at as THREE.Vector3) > 15) {
          // Fire and black smoke behind it.
          for (let i = times(120 * few, dt); i > 0; i--) fx.emit(add(at, v3(any(2.6), any(2.2), any(2.6))), v3(any(1.5), 0.5, any(1.5)), { kind: 'glow', colour: random() < 0.55 ? '#ff6a14' : '#ffb63a', size: 4.6, life: 0.7, alpha: 0.75, grow: -0.6 });
          for (let i = times(60 * few, dt); i > 0; i--) fx.emit(add(at, v3(any(2), 1 + any(2), any(2))), v3(any(1.5), 2.5, any(1.5)), { colour: random() < 0.5 ? '#2c2523' : '#54433c', size: 5, life: 2.4, alpha: 0.7, grow: 1.5 });
        }
        if (passed(m, plan.hit)) {
          this.noises?.blast(this.near(at));
          fx.burst(at, Math.round(70 * few), 15, 11, { kind: 'glow', colour: '#ff8a22', size: 1.1, life: 1, alpha: 1, gravity: 13, grow: -0.3 });
          fx.burst(at, Math.round(40 * few), 9, 20, { kind: 'glow', colour: '#ff6a14', size: 1.6, life: 1.3, alpha: 1, gravity: 15, grow: -0.4 });
          fx.burst(at, Math.round(16 * few), 7, 4, { kind: 'glow', colour: '#ffc05a', size: 2.6, life: 0.3, alpha: 0.8, grow: 0.8 });
          fx.burst(at, Math.round(44 * few), 11, 7, { kind: 'drop', colour: '#2b2322', size: 0.6, life: 1.6, alpha: 1, gravity: 13, grow: 0 });
          fx.burst(at, Math.round(34 * few), 10, 8, { colour: '#54433c', size: 4.6, life: 2.4, alpha: 0.7, grow: 1.9 });
        }
        if (past > 0 && past < 3.4) {
          for (let i = times(24 * few, dt); i > 0; i--) fx.emit(add(plan.to, v3(any(3), 0.4, any(3))), v3(any(0.6), 3.4, any(0.6)), { colour: '#3a2f2c', size: 2.2, life: 1.9, alpha: 0.5, grow: 2 });
          for (let i = times(20 * few, dt); i > 0; i--) fx.emit(add(plan.to, v3(any(4), 0.4, any(4))), v3(any(1), 5, any(1)), { kind: 'glow', colour: '#ff9a3c', size: 0.3, life: 1.1, alpha: 1, grow: -0.5 });
        }
        // It falls apart when it has cooled down.
        if (passed(m, plan.cools)) {
          fx.burst(at, Math.round(26 * few), 6, 5, { colour: '#4b3d38', size: 3, life: 1.8, alpha: 0.75, grow: 1.8 });
          fx.burst(at, Math.round(30 * few), 7, 7, { kind: 'drop', colour: '#2b2322', size: 0.5, life: 1.4, alpha: 1, gravity: 13, grow: 0 });
          this.noises?.crack(this.near(at) * 0.7);
        }
        return { at: t < plan.leaves + 0.6 ? lerped(from, plan.to, 0.6) : at, force: past < 0 ? 0.45 * smoothstep(0, 0.4, t) * (1 - 0.6 * smoothstep(plan.leaves, plan.leaves + 1.5, t)) : 1.8 * Math.exp(-past * 4.5) };
      },
      dispose: () => {
        mat.dispose();
        (spot.mesh.material as THREE.Material).dispose();
      },
    };
  }
}

const lerped = (a: V3, b: V3, t: number): V3 => v3(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t));

/** What falls down where there is no wood, snow or lava, and the dust of it. The cliffs of the coast are black. */
interface Rubble { rock: () => THREE.Material; trail: [string, string]; cloud: string; bits: string; stones: [string, string] }
let [sandstone, black]: (THREE.Material | null)[] = [null, null];
const SAND: Rubble = { rock: () => (sandstone ??= rockMaterial(1, true)), trail: ['#d98f5e', '#b8764c'], cloud: '#e3a06c', bits: '#9a4f2c', stones: ['#8c4526', '#b8683c'] };
const BLACK: Rubble = { rock: () => (black ??= rockMaterial(1, true, 'wet')), trail: ['#8f9a9c', '#6f7b7e'], cloud: '#8f9a9c', bits: '#39444a', stones: ['#2c353a', '#4b575c'] };
export const rubble = (track: Track): Rubble => (track.map.look === 'coast' || track.map.look === 'killard' ? BLACK : SAND);

/** Black rock with fire in its cracks. */
export function molten(heat: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: '#1d1614', roughness: 0.9, vertexColors: true });
  mat.customProgramCacheKey = () => 'molten';
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: noiseTile() };
    s.uniforms.uHeat = heat;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vP = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vP; uniform sampler2D uTile; uniform float uHeat;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        vec3 w = pow(abs(normalize(vP)), vec3(4.0)); w /= w.x + w.y + w.z;
        vec3 o = vO * 0.034;
        vec4 n = texture2D(uTile, o.zy) * w.x + texture2D(uTile, o.xz + 0.37) * w.y + texture2D(uTile, o.xy + 0.71) * w.z;
        float crack = 1.0 - smoothstep(0.01, 0.07 + 0.13 * uHeat * n.r, n.g);
        float hot = smoothstep(0.42, 0.75, n.r) * 0.35 * uHeat;
        totalEmissiveRadiance += (vec3(1.7, 0.34, 0.01) * crack + vec3(0.7, 0.09, 0.0) * hot + vec3(0.12, 0.012, 0.0)) * uHeat;`);
  };
  return mat;
}

/** A round patch of light that lies on the road. */
function glow(at: V3, radius: number, floorAt: (x: number, y: number, z: number) => number): { mesh: THREE.Mesh; level: THREE.IUniform<number> } {
  const [rings, sides] = [6, 28];
  const [pos, uv, idx]: number[][] = [[], [], []];
  for (let i = 0; i <= rings; i++) for (let k = 0; k < sides; k++) {
    const [a, d] = [(k / sides) * 2 * PI, (i / rings) * radius];
    const [x, z] = [at.x + cos(a) * d, at.z + sin(a) * d];
    pos.push(x, floorAt(x, at.y + 1, z) + 0.12, z);
    uv.push((cos(a) * i) / rings, (sin(a) * i) / rings);
    if (i < rings) idx.push(i * sides + k, i * sides + ((k + 1) % sides), (i + 1) * sides + k, (i + 1) * sides + k, i * sides + ((k + 1) % sides), (i + 1) * sides + ((k + 1) % sides));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const level = { value: 0 };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10,
    uniforms: { uLevel: level, uTile: { value: noiseTile() } },
    vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vU; uniform float uLevel; uniform sampler2D uTile;
      void main(){
        float d = length(vU);
        float n = texture2D(uTile, vU * 0.12).r;
        float rim = smoothstep(0.62, 0.8, d) * (1.0 - smoothstep(0.86, 1.0, d));
        float a = (1.0 - smoothstep(0.0, 0.95, d + (n - 0.5) * 0.3)) * 0.8 + rim * 0.55;
        gl_FragColor = vec4(mix(vec3(1.0, 0.20, 0.02), vec3(1.0, 0.62, 0.18), a * a) * a * uLevel, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = 1;
  return { mesh, level };
}
