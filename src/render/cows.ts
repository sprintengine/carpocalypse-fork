import * as THREE from 'three';
import { noise, rng } from '../sim/noise';
import type { Race } from '../sim/race';
import type { Track } from '../sim/track';
import { chunkGeometry, COATS, cowGeometry, POSES, type Pose } from './cow';
import type { Particles } from './fx';

/** A cow sees a car from so far away, and runs until the car is out of sight or this much further away. */
const SEES = 34;
const CALMS = 60;
/** How fast it runs, in m/s. A car is a lot faster. */
const RUNS = 8.5;
/** So many seconds after it is gone, there is another one in its field. */
const BACK = 26;
const CHUNKS = 11;
const MOST = 132;

interface Cow { x: number; z: number; home: [number, number]; yaw: number; pace: number; coat: number; size: number; seed: number; /** When it stops being afraid. */ calm: number; /** When there is another one, or 0 while it lives. */ back: number; grazes: boolean }
interface Bit { what: number; p: THREE.Vector3; v: THREE.Vector3; turn: THREE.Quaternion; spin: THREE.Vector3; size: number; until: number; lies: boolean }

/**
 * The cows of a map. They eat, look up, and run away from whoever comes near. Nobody feels it in the wheels when one of them is hit: it
 * bursts, and the pieces fly the way that the car was going. They are in the picture alone, so they never change a race, and nothing
 * about them goes over the network.
 */
export class Cows {
  readonly group = new THREE.Group();
  private readonly cows: Cow[];
  private readonly meshes = new Map<string, THREE.InstancedMesh>();
  private readonly chunks: THREE.InstancedMesh[] = [];
  private readonly bits: Bit[] = [];
  private last = 0;
  /** Nobody can make out a cow that is further away than this, in metres. */
  private readonly far: number;
  /** Where somebody has just hit one, and how fast. Whoever makes the sound empties this. */
  readonly hits: { x: number; y: number; z: number; speed: number }[] = [];

  constructor(private readonly track: Track, places: [x: number, z: number][], phone: boolean) {
    const r = rng(77);
    this.far = phone ? 170 : 280;
    this.cows = places.map(([x, z], i) => ({ x, z, home: [x, z], yaw: r() * 6.28, pace: 0, coat: r() < 0.5 ? 0 : Math.floor(r() * COATS), size: 0.98 + r() * 0.24, seed: i * 1.37 + r(), calm: 0, back: 0, grazes: r() < 0.6 }));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
    for (let coat = 0; coat < COATS; coat++) for (const pose of POSES) {
      const mesh = new THREE.InstancedMesh(cowGeometry(pose, coat, phone), mat, Math.max(1, places.length));
      this.meshes.set(`${pose}${coat}`, mesh);
    }
    const wet = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38 });
    for (let what = 0; what < 5; what++) this.chunks.push(new THREE.InstancedMesh(chunkGeometry(what, what === 1 ? 0 : what % 2), wet, MOST));
    for (const m of [...this.meshes.values(), ...this.chunks]) {
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      this.group.add(m);
    }
  }

  private burst(cow: Cow, vx: number, vz: number, blood: boolean, fx: Particles, time: number): void {
    const { track } = this;
    const y = track.heightAt(cow.x, cow.z) + 0.9;
    const speed = Math.hypot(vx, vz);
    this.hits.push({ x: cow.x, y, z: cow.z, speed });
    const at = { x: cow.x, y, z: cow.z };
    const [red, dark] = blood ? ['#a30d0d', '#5e0606'] : ['#e9e4da', '#c9c2b4'];
    for (let i = 0; i < 26; i++) fx.emit(at, { x: vx * (0.3 + Math.random() * 0.6), y: 2 + Math.random() * 8, z: vz * (0.3 + Math.random() * 0.6) }, { kind: 'drop', colour: i % 3 ? red : dark, size: 0.34, life: 1.1, alpha: 1, gravity: 16, grow: 0.2, spread: 6, sun: 0.8 });
    for (let i = 0; i < 9; i++) fx.emit(at, { x: vx * 0.45, y: 1.5 + Math.random() * 2, z: vz * 0.45 }, { colour: red, size: 1.5, life: 0.75, alpha: 0.75, gravity: 3, grow: 2.2, spread: 3, sun: 0.7 });
    for (let i = 0; i < (blood ? CHUNKS : 0); i++) {
      if (this.bits.length >= MOST) this.bits.shift();
      const throwing = 0.55 + Math.random() * 0.75;
      this.bits.push({
        what: i === 0 ? 0 : i < 5 ? 1 : i === 5 ? 2 : 3 + (i % 2), p: new THREE.Vector3(at.x + (Math.random() - 0.5), y + Math.random() * 0.4, at.z + (Math.random() - 0.5)),
        v: new THREE.Vector3(vx * throwing + (Math.random() - 0.5) * 9, 3.5 + Math.random() * (4 + speed * 0.16), vz * throwing + (Math.random() - 0.5) * 9),
        turn: new THREE.Quaternion().random(), spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(22), size: cow.size * (0.85 + Math.random() * 0.4), until: time + 14, lies: false,
      });
    }
  }

  tick(time: number, eye: { x: number; z: number }, race: Race | null, fx: Particles, blood: boolean): void {
    const { track } = this;
    // A new race begins at zero again, with all of its cows.
    if (time < this.last - 1) {
      this.bits.length = 0;
      for (const c of this.cows) { [c.x, c.z] = c.home; c.back = c.calm = c.pace = 0; }
    }
    const dt = Math.min(0.05, Math.max(0, time - this.last));
    this.last = time;
    const cars = (race?.racers ?? []).filter((r) => !r.gone).map((r) => { const { pos } = r.vehicle; const v = r.vehicle.body.linvel(); return { x: pos.x, y: pos.y, z: pos.z, vx: v.x, vz: v.z, speed: Math.hypot(v.x, v.z), r: r.vehicle.kind === 'tanker' ? 2.4 : 1.75 }; });
    for (const c of this.cows) {
      if (c.back) {
        if (time < c.back || cars.some((q) => Math.hypot(q.x - c.home[0], q.z - c.home[1]) < 90)) continue;
        c.back = c.calm = c.pace = 0;
        [c.x, c.z] = c.home;
      }
      let [near, ax, az] = [Infinity, 0, 0];
      for (const q of cars) {
        const [dx, dz] = [c.x - q.x, c.z - q.z];
        const d = Math.hypot(dx, dz) || 1;
        if (d > SEES + q.speed) continue;
        // The middle of a long vehicle is a little behind what hits the cow.
        const on = q.speed > 0.1 ? (dx * q.vx + dz * q.vz) / q.speed : 0;
        if (Math.abs(q.y - track.heightAt(c.x, c.z)) < 2.6 && q.speed > 3 && on > -2 && on < 3.1 && Math.sqrt(Math.max(0, d * d - on * on)) < q.r) {
          this.burst(c, q.vx, q.vz, blood, fx, time);
          c.back = time + BACK;
          break;
        }
        near = Math.min(near, d);
        // It runs away from the car, and out of its way more than along with it.
        const side = Math.sign(dx * q.vz - dz * q.vx) || 1;
        const w = 1 / (d * d + 20);
        ax += (dx / d + (side * q.vz) / (q.speed + 2)) * w;
        az += (dz / d - (side * q.vx) / (q.speed + 2)) * w;
      }
      if (c.back) continue;
      if (near < SEES) c.calm = time + 2.5 + (c.seed % 1) * 2;
      const scared = time < c.calm && near < CALMS;
      let to = c.yaw;
      if (scared && ax * ax + az * az > 0) to = Math.atan2(ax, az) + noise(time * 0.7, c.seed * 9) * 0.9;
      else if (Math.hypot(c.home[0] - c.x, c.home[1] - c.z) > 7) to = Math.atan2(c.home[0] - c.x, c.home[1] - c.z);
      const home = !scared && Math.hypot(c.home[0] - c.x, c.home[1] - c.z) > 5;
      const want = scared ? RUNS * (0.85 + (c.seed % 1) * 0.3) : home ? 1.3 : 0;
      c.pace += (want - c.pace) * Math.min(1, dt * (scared ? 3.5 : 1.5));
      const turn = Math.atan2(Math.sin(to - c.yaw), Math.cos(to - c.yaw));
      c.yaw += Math.max(-dt * 4, Math.min(dt * 4, turn));
      const [nx, nz] = [c.x + Math.sin(c.yaw) * c.pace * dt, c.z + Math.cos(c.yaw) * c.pace * dt];
      // It does not run into the sea, or off a cliff.
      const [now, next] = [track.heightAt(c.x, c.z), track.heightAt(nx + Math.sin(c.yaw) * 1.5, nz + Math.cos(c.yaw) * 1.5)];
      if (next > 2.3 && Math.abs(next - now) < 2.6) [c.x, c.z] = [nx, nz];
      else c.yaw += dt * 5;
    }
    this.draw(time, dt, eye, fx);
  }

  private draw(time: number, dt: number, eye: { x: number; z: number }, fx: Particles): void {
    const { track } = this;
    for (const m of this.meshes.values()) m.count = 0;
    const [m, up, ahead, side] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const c of this.cows) {
      if (c.back || Math.hypot(c.x - eye.x, c.z - eye.z) > this.far) continue;
      const beat = time * 2.9 + c.seed;
      const runs = c.pace > 2.5;
      const pose: Pose = runs ? (beat % 1 < 0.5 ? 'run' : 'leap') : c.grazes === (noise(time * 0.05, c.seed * 3) > -0.15) ? 'graze' : 'stand';
      const mesh = this.meshes.get(`${pose}${c.coat}`)!;
      const [sin, cos] = [Math.sin(c.yaw), Math.cos(c.yaw)];
      const y = track.heightAt(c.x, c.z);
      // It stands on the slope, but its back leans only half as much.
      const rise = (track.heightAt(c.x + sin, c.z + cos) - track.heightAt(c.x - sin, c.z - cos)) / 2;
      const rock = runs ? Math.sin(beat * Math.PI * 2) * 0.13 : 0;
      ahead.set(sin, rise * 0.8 + rock, cos).normalize();
      side.set(cos, 0, -sin);
      up.crossVectors(ahead, side);
      m.makeBasis(side, up, ahead).scale(new THREE.Vector3(c.size, c.size, c.size)).setPosition(c.x, y - 0.04 + (runs ? Math.abs(Math.sin(beat * Math.PI)) * 0.16 : 0), c.z);
      mesh.setMatrixAt(mesh.count++, m);
    }
    for (const mesh of this.meshes.values()) mesh.instanceMatrix.needsUpdate = true;
    for (const mesh of this.chunks) mesh.count = 0;
    const q = new THREE.Quaternion();
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i];
      if (time > b.until) { this.bits.splice(i, 1); continue; }
      if (!b.lies) {
        b.v.y -= 15 * dt;
        b.p.addScaledVector(b.v, dt);
        b.turn.premultiply(q.setFromAxisAngle(side.copy(b.spin).normalize(), b.spin.length() * dt));
        if (Math.random() < dt * 22) fx.emit(b.p, { x: b.v.x * 0.4, y: b.v.y * 0.4, z: b.v.z * 0.4 }, { kind: 'drop', colour: '#8a0b0b', size: 0.2, life: 0.7, alpha: 1, gravity: 14, grow: 0, spread: 1, sun: 0.8 });
        const floor = track.heightAt(b.p.x, b.p.z) + 0.1;
        if (b.p.y < floor) {
          b.p.y = floor;
          b.v.set(b.v.x * 0.55, Math.abs(b.v.y) * 0.32, b.v.z * 0.55);
          b.spin.multiplyScalar(0.5);
          if (b.v.length() < 1.6) b.lies = true;
        }
      }
      const mesh = this.chunks[b.what];
      const size = b.size * Math.min(1, b.until - time);
      mesh.setMatrixAt(mesh.count++, m.compose(b.p, b.turn, up.set(size, size, size)));
    }
    for (const mesh of this.chunks) mesh.instanceMatrix.needsUpdate = true;
  }
}
