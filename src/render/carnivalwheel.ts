import * as THREE from 'three';
import { rollAt, WHEEL } from '../sim/bigwheel';
import { HUB, POND } from '../sim/maps/carnivalroute';
import { STAND } from '../sim/maps/carnivaltents';
import { smoothstep } from '../sim/noise';
import type { Race } from '../sim/race';
import type { Track } from '../sim/track';
import { type Bulb, bulbs, Cloth, copies, joined, one, shines } from './carnivalkit';
import type { XYZ } from './kit';
import { livery } from './models';

const { cos, sin, PI, min } = Math;
const COUNT = 20;
/** The cabins hang on a ring inside of the rim, so that the wheel can roll on the ground with them. */
const RING = WHEEL.r - 3.1;
/** How fast it turns on its stand, in radians a second. */
const SLOW = 0.11;

/** A round cabin with a striped roof, which hangs from its axle at 0. It takes the colour of its racer. */
function cabin(phone: boolean): THREE.BufferGeometry {
  const seg = phone ? 10 : 14;
  const k = new Cloth();
  k.turned([[0.01, -2.5], [0.85, -2.4], [1.25, -1.95], [1.34, -1.3]], 1, '', '', [0.75, 0.75, 0.6, 0.6], true, seg);
  k.turned([[1.42, -0.35], [0.95, 0.05], [0, 0.45]], seg, '', '', [0.75, 0.6, 0.6], true);
  // The second colour of a cabin is always cream, so only the first one shows whose it is.
  k.rod(0.07, [-1.2, -1.3, 0], [-1.2, -0.3, 0], '#fff1d2', 0.4, 4).rod(0.07, [1.2, -1.3, 0], [1.2, -0.3, 0], '#fff1d2', 0.4, 4).rod(0.07, [0, -1.3, -1.2], [0, -0.3, -1.2], '#fff1d2', 0.4, 4).rod(0.07, [0, -1.3, 1.2], [0, -0.3, 1.2], '#fff1d2', 0.4, 4);
  k.add(new THREE.CylinderGeometry(1.36, 1.36, 0.14, seg).translate(0, -1.3, 0), '#ffffff', one(1.6));
  return joined(k);
}

/** The big wheel. It turns on its stand with a cabin for every racer, and in the last lap it comes off, rolls away and falls into the pond. */
export class BigWheel {
  readonly group = new THREE.Group();
  /** What stays where it is. */
  readonly stand: THREE.Mesh;
  private readonly root = new THREE.Group();
  private readonly spin = new THREE.Group();
  private readonly cabins: THREE.InstancedMesh;
  private readonly tints: THREE.InstancedBufferAttribute;
  private order = '';
  private orderAt = -9;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();

  constructor(private readonly track: Track, mat: THREE.Material, phone: boolean) {
    const k = new Cloth();
    const seg = phone ? 48 : 80;
    const ring = (r: number, tube: number, z: number, colour: string, glow: number): void => void k.add(new THREE.TorusGeometry(r, tube, phone ? 5 : 7, seg).translate(0, 0, z), colour, glow);
    for (const z of [-1, 1]) {
      ring(WHEEL.r - 0.3, 0.3, z * 0.85, '#ff4fa0', 0.8);
      ring(RING + 0.2, 0.17, z * 1.5, '#38e1ee', 1.0);
      ring(RING * 0.62, 0.15, z * 1.2, '#ffd23c', 1.0);
      ring(2.6, 0.22, z * 1.45, '#ffd23c', 1.2);
    }
    for (let i = 0; i < COUNT; i++) {
      const a = (i / COUNT) * 2 * PI;
      const point = (r: number, z: number, turn = 0): XYZ => [cos(a + turn) * r, sin(a + turn) * r, z];
      for (const z of [-1, 1]) k.rod(0.11, point(1.4, z * 1.5), point(WHEEL.r - 0.4, z * 0.85), '#fff1d2', 0.4, 4);
      k.rod(0.09, point(RING, -1.5), point(RING, 1.5), '#fff1d2', 0.5, 4);
      // The rim is a lattice.
      const step = PI / COUNT;
      for (const [r1, t1, r2, t2] of [[WHEEL.r - 0.4, 0, RING + 0.2, step], [RING + 0.2, step, WHEEL.r - 0.4, step * 2]]) for (const z of [-1, 1]) k.rod(0.07, point(r1, z * 0.85, t1), point(r2, z * 1.5, t2), '#ff8fc4', 0.5, 3);
      k.rod(0.09, point(WHEEL.r - 0.3, -0.85), point(WHEEL.r - 0.3, 0.85), '#ff8fc4', 0.5, 4);
    }
    // A star on the hub, on both sides.
    k.add(new THREE.CylinderGeometry(1.5, 1.5, 3.6, 16).rotateX(PI / 2), '#7a3bd0', 0.5);
    for (const z of [-1, 1]) {
      const star = new THREE.Shape(Array.from({ length: 10 }, (_, i) => new THREE.Vector2(cos((i / 5) * PI + PI / 2) * (i % 2 ? 0.95 : 2.3), sin((i / 5) * PI + PI / 2) * (i % 2 ? 0.95 : 2.3))));
      const g = new THREE.ExtrudeGeometry(star, { depth: 0.25, bevelEnabled: false });
      if (z < 0) g.rotateY(PI);
      k.add(g.translate(0, 0, z * 1.85), '#ffe27a', 1.7);
    }
    const frame = k.build(mat);
    const lights: Bulb[] = [];
    const rim = phone ? 60 : 96;
    for (const z of [-1, 1]) {
      for (let i = 0; i < rim; i++) lights.push({ x: cos((i / rim) * 2 * PI) * WHEEL.r, y: sin((i / rim) * 2 * PI) * WHEEL.r, z: z * 1.05, k: i, size: 1.25, colour: Math.floor(i / 3) % 2 ? 0 : 2 });
      // Rays of light run out from the middle, and turn a little as they go.
      for (let i = 0; i < COUNT; i++) for (let j = 1; j <= (phone ? 5 : 8); j++) {
        const [a, r] = [(i / COUNT) * 2 * PI, 3 + (j / (phone ? 5 : 8)) * (RING - 4.6)];
        lights.push({ x: cos(a) * r, y: sin(a) * r, z: z * 1.5, k: 300 - j + i, size: 1.1, colour: i % 2 ? 1 : '#fff0c8' });
      }
    }
    this.spin.add(frame, bulbs(lights, phone));
    this.cabins = copies(cabin(phone), mat, Array.from({ length: COUNT }, () => ({ m: new THREE.Matrix4(), one: '#ffffff', two: '#fff1d2' })));
    this.cabins.frustumCulled = false;
    this.tints = this.cabins.geometry.getAttribute('aOne') as THREE.InstancedBufferAttribute;
    this.root.add(this.spin, this.cabins, shines([{ x: 0, y: WHEEL.r, z: 0, size: 40, colour: '#ff6fb4', much: 0.09 }]));
    this.group.add(this.root);
    this.spin.position.y = WHEEL.r;

    // Two legs on both sides lead up to the axle, as solid as they look.
    const { foot, side, thick, axle } = STAND;
    const s = new Cloth();
    for (const o of [-1, 1]) {
      for (const a of [-1, 1]) {
        s.rod(thick * 1.25, [a * foot, -2, o * side], [0, axle, o * side], '#7a3bd0', 0.3, 8, thick);
        s.box([2.6, 0.7, 2.2], [a * foot, 0.1, o * side], '#ffd23c', 0.3);
        for (const h of [0.2, 0.4, 0.6, 0.8]) s.rod(thick * 1.36, [a * foot * (1 - h), axle * h - 0.4, o * side], [a * foot * (1 - h - 0.045), axle * (h + 0.045) - 0.4, o * side], '#ffd23c', 0.55, 8);
      }
      s.rod(0.3, [-foot * 0.5, axle * 0.5, o * side], [foot * 0.5, axle * 0.5, o * side], '#c79bff', 0.3, 6);
      s.ball(1.15, [0, axle, o * (side + 0.2)], '#ffd23c', 0.7, 1);
    }
    s.rod(0.5, [0, axle, -side], [0, axle, side], '#fff1d2', 0.4, 8);
    this.stand = s.build(mat);
    this.stand.position.set(HUB[0], track.heightAt(...HUB), HUB[1]);
    this.stand.rotation.y = -rollAt(0)!.way;
    this.stand.updateMatrix();
    this.stand.matrixAutoUpdate = false;
  }

  /** Gives the cabins the colours of the racers, in the order of the race. The leader gets the biggest one. */
  private rank(race: Race): void {
    const list = race.standings;
    const now = list.map((r) => r.colour).join();
    if (now === this.order) return;
    this.order = now;
    const c = new THREE.Color();
    for (let i = 0; i < COUNT; i++) c.set(livery(list[i % list.length].colour).paint).toArray(this.tints.array, i * 3);
    this.tints.needsUpdate = true;
  }

  /** `age` is how long ago it came off, or negative while it is on its stand. */
  draw(time: number, age: number, race: Race | null): void {
    if (race && Math.abs(time - this.orderAt) > 0.4) {
      this.orderAt = time;
      this.rank(race);
    }
    const { root, spin, track } = this;
    const off = age >= 0;
    let turn = time * SLOW;
    let tilt = 0;
    let swing = sin(time * 0.9) * 0.05;
    if (!off) {
      root.position.set(HUB[0], track.heightAt(...HUB), HUB[1]);
      root.rotation.y = -rollAt(0)!.way;
    } else {
      const now = rollAt(age);
      const sunk = now ? now.sunk : 1;
      const p = now ?? { ...POND, ...this.stop() };
      turn = (time - age) * SLOW - p.far / WHEEL.r;
      // It shakes on its axle first, then it sways as it rolls, and at last it falls over sideways into the water.
      const creaks = age < WHEEL.creak ? smoothstep(0, WHEEL.creak, age) : 0;
      tilt = creaks * sin(age * 34) * 0.018 + sin(p.far / 13) * 0.07 * smoothstep(20, 60, p.far) * (1 - sunk);
      swing = creaks * sin(age * 17) * 0.3 + (age > WHEEL.creak ? sin(age * 5) * 0.35 * (1 - sunk) : 0);
      const fall = min(1, sunk * 1.12) ** 2.2 * (PI / 2 - 0.05);
      tilt += fall;
      const [sx, sz] = [-sin(p.way), cos(p.way)];
      // Its foot slides away from under it, so that all of it ends in the pond.
      const slip = -sin(fall) * WHEEL.r;
      const [x, z] = [p.x + sx * slip, p.z + sz * slip];
      const y = track.heightAt(p.x, p.z);
      root.position.set(x, y + smoothstep(0.5, 1, sunk) * 0.75 + (creaks ? Math.abs(sin(age * 23)) * 0.12 * creaks : 0), z);
      root.rotation.y = -p.way;
    }
    root.rotation.order = 'YXZ';
    root.rotation.x = tilt;
    spin.rotation.z = turn;
    for (let i = 0; i < COUNT; i++) {
      const a = turn + PI / 2 + (i / COUNT) * 2 * PI;
      const big = i ? 1 : 1.55;
      this.at.set(cos(a) * RING, WHEEL.r + sin(a) * RING, 0);
      this.q.setFromAxisAngle(this.size.set(0, 0, 1), swing * (1 + 0.4 * sin(i * 1.7)));
      this.cabins.setMatrixAt(i, this.m.compose(this.at, this.q, this.size.setScalar(big)));
    }
    this.cabins.instanceMatrix.needsUpdate = true;
  }

  /** The way that it pointed at the end, and how far it had rolled by then. */
  private end: { way: number; far: number } | null = null;
  private stop(): { way: number; far: number } {
    if (!this.end) {
      let t = WHEEL.creak;
      while (rollAt(t + 0.05)) t += 0.05;
      const { way, far } = rollAt(t)!;
      this.end = { way, far };
    }
    return this.end;
  }
}
