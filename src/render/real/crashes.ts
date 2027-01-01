import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Race, Racer } from '../../sim/race';
import { isBig, type Vehicle } from '../../sim/vehicle';
import { add, len, mul, rotate, sub, v3, type V3 } from '../../sim/vec';
import type { Shown, Blow, Piece } from './soft/crash';
import type { Answer, Ask } from './soft/worker';
import { WIDE } from './soft/crash';
import type { RealBody } from './vehicle';

/** What a crash looks and sounds like, for whoever makes the sparks and the noise. */
export type News =
  | { type: 'sparks'; id: number; at: V3; vel: V3 }
  | { type: 'tear'; id: number; at: V3; much: number }
  | { type: 'shatter'; id: number; at: V3; much: number }
  /** It takes `much` seconds. */
  | { type: 'mend'; id: number; at: V3; much: number }
  | { type: 'clang'; at: V3; much: number }
  | { type: 'trunk'; id: number; at: V3; way: V3; much: number };

/** How sudden a change of speed has to be before metal bends, in m/s: against something that stands or drives, and on the ground. */
const BEND = { wall: 3, ground: 9, landing: 17 };
/** Nobody sees the dents of whoever is further away than this, in metres. */
const SEEN = 95;
/** A frame of a crash lasts so long. */
const FRAME = 1 / 60;
/** So many seconds after the last hit, everything bends back. It takes less time for a dent than for a wreck. */
const QUIET = 4;
const MEND = { least: 0.8, most: 6 };
const GRAVITY = 14;

interface Loose { piece: Piece; q: THREE.Quaternion; p: THREE.Vector3; v: THREE.Vector3; w: THREE.Vector3; from: THREE.Matrix4; points: THREE.Vector3[]; joint: RealBody['loose'][number]; still: number; age: number }
interface Metal {
  body: RealBody;
  frames: Shown[];
  clock: number;
  /** The worker still thinks about a crash. */
  waits: number;
  bent: boolean;
  quiet: number;
  /** The strongest hit of the last few steps. One crash is often several in a row. */
  hit: { blow: Blow; force: number; steps: number } | null;
  mend: { t: number; seconds: number; from: Float32Array } | null;
  /** How much of the dents the worker does not know to be gone. */
  left: number;
  loose: Loose[];
}

let worker: Worker | null | undefined;
let next = 1;
const listeners = new Map<number, (a: Answer) => void>();
function shop(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./soft/worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Answer>) => listeners.get(data.id)?.(data);
    // Without it, vehicles simply stay in shape.
    worker.onerror = () => (worker = null);
  } catch {
    worker = null;
  }
  return worker;
}
const ask = (a: Ask): void => shop()?.postMessage(a);

const smooth = (u: number): number => u * u * (3 - 2 * u);
const back = (v: Vehicle, a: V3): V3 => {
  const { x, y, z, w } = v.rot;
  return rotate({ x: -x, y: -y, z: -z, w }, a);
};
const PLACED = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 13, 14, 17];

/** What a vehicle has run into, or what has run into it, and where, as the vehicle sees it. */
function touch(race: Race, r: Racer): { at: V3; other: RAPIER.Collider } | null {
  const { body } = r.vehicle;
  let sum = v3();
  let all = 0;
  let most = 0;
  let other: RAPIER.Collider | null = null;
  for (let i = 0; i < body.numColliders(); i++) {
    const own = body.collider(i);
    race.world.contactPairsWith(own, (o) => race.world.contactPair(own, o, (m, flipped) => {
      for (let k = 0; k < m.numContacts(); k++) {
        const p = flipped ? m.localContactPoint2(k) : m.localContactPoint1(k);
        if (!p || m.contactDist(k) > 0.05) continue;
        const push = m.contactImpulse(k) || 1e-6;
        const at = own.translationWrtParent();
        sum = add(sum, mul(add(p, at ?? v3()), push));
        all += push;
        if (push > most) [most, other] = [push, o];
      }
    }));
  }
  return all && other ? { at: mul(sum, 1 / all), other } : null;
}

/** Bends the realistic vehicles in a crash, lets parts fly off them, and mends them again. All of it is only for the eye. */
export class Crashes {
  private readonly metal = new Map<number, Metal & { shop: number }>();
  news: News[] = [];
  private told = 0;
  private events: unknown = null;

  constructor(private readonly race: Race) {}

  private of(id: number, body: RealBody): Metal & { shop: number } {
    let m = this.metal.get(id);
    if (m?.body === body) return m;
    if (m) this.forget(id);
    const own = next++;
    const made: Metal & { shop: number } = (m = { shop: own, body, frames: [], clock: 0, waits: 0, bent: false, quiet: 0, hit: null, mend: null, left: 1, loose: [] });
    listeners.set(own, ({ shown, done }) => {
      if (shown) made.frames.push(shown);
      if (done) made.waits = Math.max(0, made.waits - 1);
    });
    this.metal.set(id, m);
    return m;
  }
  forget(id: number): void {
    const m = this.metal.get(id);
    if (!m) return;
    listeners.delete(m.shop);
    if (worker) ask({ type: 'gone', id: m.shop });
    this.metal.delete(id);
  }
  dispose(): void {
    for (const id of [...this.metal.keys()]) this.forget(id);
  }
  /** The same vehicle has a new model, which is just as bent. */
  swap(id: number, body: RealBody): void {
    const m = this.metal.get(id);
    if (!m) return;
    m.body = body;
    body.loose = m.loose.map((l) => l.joint);
  }

  /** Looks at the last step of the race. Call this after every one of them. `far` says how far away somebody is. */
  step(bodyOf: (id: number) => RealBody | null, far: (id: number) => number): void {
    const { race } = this;
    if (race.events !== this.events) [this.events, this.told] = [race.events, 0];
    for (; this.told < race.events.length; this.told++) {
      const e = race.events[this.told];
      if (e.type === 'reset') this.whole(e.id);
      else if (e.type === 'crushed') this.strike(e.id, bodyOf(e.id), { type: 'crush' }, 30, far(e.id));
      else if (e.type === 'blast') for (const r of race.racers) {
        const d = len(sub(e.at, r.vehicle.pos)) - r.vehicle.spec.half.z * 0.5;
        if (r.gone || d > 5) continue;
        const at = back(r.vehicle, sub(e.at, r.vehicle.pos));
        const body = bodyOf(r.id);
        // Bombs lie on the road below.
        if (body) this.strike(r.id, body, { type: 'blast', at: [at.x, Math.min(at.y + body.high, 0.35), at.z], power: Math.max(0.15, Math.min(1, 1.15 - Math.max(0, d) / 5)) }, 25, far(r.id));
      }
    }
    for (const r of race.racers) {
      const body = bodyOf(r.id);
      if (!body || r.gone || r.wait) continue;
      const v = r.vehicle;
      if (v.impact > BEND.wall && far(r.id) < SEEN) this.feel(r, body);
      const m = this.metal.get(r.id);
      if (m?.hit && --m.hit.steps <= 0) {
        this.strike(r.id, body, m.hit.blow, m.hit.force, far(r.id));
        m.hit = null;
      }
    }
  }

  private feel(r: Racer, body: RealBody): void {
    const v = r.vehicle;
    const met = touch(this.race, r);
    if (!met) return;
    const force = v.impact;
    const by = this.race.racers.find((o) => o !== r && o.vehicle.body.handle === met.other.parent()?.handle);
    const up = v.hit.y / force;
    const ground = !by && up > 0.7;
    if (force < (v.cleanLanding ? BEND.landing : ground ? BEND.ground : BEND.wall)) return;
    const m = this.of(r.id, body);
    if (m.hit && m.hit.force >= force) return;
    const way = back(v, mul(v.hit, 1 / force));
    // Half of what goes along it scrapes past, and all that goes against it is gone.
    const pace = back(v, by ? sub(v.expected, by.vehicle.expected) : v.expected);
    const against = pace.x * way.x + pace.y * way.y + pace.z * way.z;
    const speed = sub(mul(sub(pace, mul(way, against)), 0.5), mul(way, force * 1.1));
    const { other } = met;
    const shape = other.shapeType();
    const round = shape === 0 || shape === 2 || shape === 10;
    const size = shape === 1 ? other.halfExtents() : null;
    const y = met.at.y + body.high;
    const tall = by ? (isBig(by.vehicle.kind) ? 1.75 : by.vehicle.kind === 'bike' ? 1.1 : 1.2) : 5;
    m.hit = {
      force, steps: m.hit?.steps ?? 3,
      blow: {
        type: 'hit', at: [met.at.x, y, met.at.z], way: [way.x, way.y, way.z], speed: [speed.x, speed.y, speed.z],
        wide: by ? by.vehicle.spec.half.x : round ? 0 : size ? Math.max(0.2, Math.min(3, Math.max(size.x, size.z))) : 1.4,
        low: by ? (isBig(by.vehicle.kind) ? 0.5 : 0.3) : -1, high: tall, trunk: round ? Math.max(0.15, Math.min(1.2, other.radius())) : 0,
      },
    };
    if (round && !by) {
      const at = other.translation();
      this.news.push({ type: 'trunk', id: r.id, at: v3(at.x, v.pos.y, at.z), way: v.expected, much: force });
    }
  }

  private strike(id: number, body: RealBody | null, blow: Blow, force: number, far: number): void {
    if (!body || far > SEEN) return;
    const m = this.of(id, body);
    // A long queue would only show what is over.
    if (m.waits > 1 && force < 8) return;
    let { left } = m;
    if (m.mend) {
      left *= 1 - smooth(m.mend.t / m.mend.seconds);
      m.mend = null;
    }
    m.waits++;
    m.left = 1;
    m.quiet = 0;
    m.bent = true;
    ask({ type: 'blow', id: m.shop, kind: body.kind, blow, left, rank: far });
  }

  /** A blow that somebody else has worked out, for a vehicle that is not in the physics of a race. All of it is as the vehicle sees it: where, which way out of the rock, and how fast it went against that. */
  smash(id: number, body: RealBody, at: V3, way: V3, pace: V3, force: number): void {
    const against = pace.x * way.x + pace.y * way.y + pace.z * way.z;
    const speed = sub(mul(sub(pace, mul(way, against)), 0.5), mul(way, force * 1.1));
    this.strike(id, body, { type: 'hit', at: [at.x, at.y + body.high, at.z], way: [way.x, way.y, way.z], speed: [speed.x, speed.y, speed.z], wide: 1.4, low: -1, high: 5, trunk: 0 }, force, 0);
  }

  /** Somebody is put back on the road, and everything about them is new. */
  private whole(id: number): void {
    const m = this.metal.get(id);
    if (!m) return;
    m.body.whole();
    const { body } = m;
    // What the worker still sends is about the old one.
    this.forget(id);
    this.of(id, body);
  }

  /** Call this once per frame, once the vehicles are where they are in this frame, and before they are drawn. */
  draw(dt: number, eye: THREE.Vector3): void {
    for (const [id, m] of this.metal) {
      const { body } = m;
      const r = this.race.racers[id];
      if (!m.bent && !m.loose.length) continue;
      if (m.frames.length) {
        m.clock += dt;
        // It never falls behind by more than a quarter of a second.
        while (m.frames.length && (m.clock >= FRAME || m.frames.length > 15)) {
          m.clock = Math.max(0, m.clock - FRAME);
          this.show(m, m.frames.shift()!, id, r);
        }
      } else m.clock = 0;
      if (m.loose.length) this.fly(m, dt);
      if (m.waits || m.frames.length || r.ragdoll) continue;
      m.quiet += dt;
      const { position } = body.group.parent!.parent!;
      if (!m.mend && m.quiet > QUIET) {
        const away = position.distanceTo(eye) > SEEN;
        this.gather(m);
        let sum = 0;
        for (let i = 0; i < body.n; i++) sum += body.shape[i * WIDE + 3];
        const seconds = away ? 0.01 : Math.min(MEND.most, MEND.least + (sum / body.n) * 22);
        m.mend = { t: 0, seconds, from: body.shape.slice() };
        if (!away) this.news.push({ type: 'mend', id, at: v3(position.x, position.y, position.z), much: seconds });
      }
      if (m.mend) this.heal(m, m.mend, dt);
    }
  }

  private heal(m: Metal, mend: NonNullable<Metal['mend']>, dt: number): void {
    mend.t = Math.min(mend.seconds, mend.t + dt);
    const { body } = m;
    if (mend.t >= mend.seconds) {
      body.whole();
      m.mend = null;
      m.bent = false;
      m.left = 0;
      return;
    }
    const left = 1 - smooth(mend.t / mend.seconds);
    for (let i = 0; i < body.n; i++) for (const k of PLACED) {
      const j = i * WIDE + k;
      // Every point goes back to not being turned or moved.
      body.shape[j] = mend.from[j] * left + (k === 0 || k === 5 || k === 10 ? 1 - left : 0);
      if (k === 17) body.shape[j] = 0;
    }
    if (left < 0.4) body.shatter(0);
    body.stale = true;
  }

  private show(m: Metal, f: Shown, id: number, r: Racer): void {
    const { body } = m;
    const gone = new Set(m.loose.flatMap((l) => l.piece.nodes));
    for (let i = 0; i < body.n; i++) if (!gone.has(i)) for (const k of PLACED) body.shape[i * WIDE + k] = f.bones[i * WIDE + k];
    body.stale = true;
    const { matrixWorld } = body.group;
    const at = new THREE.Vector3();
    const vel = r.vehicle.body.linvel();
    for (let i = 0; i < f.sparks.length; i += 3) this.news.push({ type: 'sparks', id, at: at.fromArray(f.sparks, i).applyMatrix4(matrixWorld).clone(), vel });
    if (f.tears) this.news.push({ type: 'tear', id, at: at.setFromMatrixPosition(matrixWorld).clone(), much: f.tears });
    if (f.glass && !body.bend.uCrack.value) this.news.push({ type: 'shatter', id, at: at.setFromMatrixPosition(matrixWorld).clone(), much: f.glass });
    body.shatter(f.glass);
    for (const piece of f.pieces ?? []) this.drop(m, piece, vel);
  }

  /** From now on a piece flies by itself. */
  private drop(m: Metal, piece: Piece, vel: V3): void {
    const { body } = m;
    const { matrixWorld } = body.group;
    const q = new THREE.Quaternion().setFromRotationMatrix(matrixWorld);
    const mid = new THREE.Vector3(...piece.mid);
    const own = piece.nodes.map((i) => new THREE.Vector3().fromArray(body.shell.rest, i * 3));
    const points = piece.nodes.map((i, k) => {
      const b = i * WIDE;
      const s = body.shape;
      const { x, y, z } = own[k];
      return new THREE.Vector3(s[b] * x + s[b + 4] * y + s[b + 8] * z + s[b + 12], s[b + 1] * x + s[b + 5] * y + s[b + 9] * z + s[b + 13], s[b + 2] * x + s[b + 6] * y + s[b + 10] * z + s[b + 14]).sub(mid);
    });
    const joint = { nodes: piece.nodes, m: new THREE.Matrix4() };
    const some = (): number => Math.random() - 0.5;
    m.loose.push({
      piece, q, p: mid.clone().applyMatrix4(matrixWorld), points, joint, still: 0, age: 0,
      v: new THREE.Vector3(...piece.speed).clampLength(0, 14).applyQuaternion(q).add(new THREE.Vector3(vel.x * 0.9 + some() * 2, vel.y + 2 + Math.random() * 2.5, vel.z * 0.9 + some() * 2)),
      w: new THREE.Vector3(...piece.turn).applyQuaternion(q).add(new THREE.Vector3(some() * 6, some() * 6, some() * 6)).clampLength(0, 14),
      from: new THREE.Matrix4().makeTranslation(-mid.x, -mid.y, -mid.z),
    });
    body.loose.push(joint);
  }

  /** Moves everything that has come off, and says where it is as the vehicle sees it. */
  private fly(m: Metal, dt: number): void {
    const { track } = this.race;
    const inside = m.body.group.matrixWorld.clone().invert();
    const r = new THREE.Vector3();
    const vel = new THREE.Vector3();
    const push = new THREE.Vector3();
    for (const l of m.loose) {
      l.age += dt;
      for (let left = Math.min(dt, 0.05); left > 0 && l.still < 0.6; left -= FRAME) {
        const h = Math.min(FRAME, left);
        l.v.y -= GRAVITY * h;
        l.p.addScaledVector(l.v, h);
        const turn = l.w.length();
        if (turn > 1e-3) l.q.premultiply(new THREE.Quaternion().setFromAxisAngle(r.copy(l.w).divideScalar(turn), turn * h));
        const floor = track.floorAt(l.p.x, l.p.y + 0.5, l.p.z);
        const heavy = 0.3 * l.piece.reach ** 2 + 0.02;
        let deep = 0;
        for (const o of l.points) {
          r.copy(o).applyQuaternion(l.q);
          const under = floor + 0.02 - (l.p.y + r.y);
          if (under <= 0) continue;
          deep = Math.max(deep, under);
          vel.crossVectors(l.w, r).add(l.v);
          if (vel.y > 0) continue;
          // It bounces a little, and the road holds it back.
          const mass = 1 / (1 + (r.x ** 2 + r.z ** 2) / heavy);
          const n = -vel.y * (vel.y < -1.5 ? 1.3 : 1) * mass;
          const slide = Math.hypot(vel.x, vel.z) || 1;
          const hold = Math.min(n * 0.45, slide * mass * 0.5) / slide;
          if (n > 2.5) this.news.push({ type: 'clang', at: l.p.clone(), much: n });
          push.set(-vel.x * hold, n, -vel.z * hold);
          l.v.add(push);
          l.w.add(vel.crossVectors(r, push).divideScalar(heavy));
        }
        if (deep) {
          l.p.y += deep;
          l.w.multiplyScalar(1 - Math.min(0.5, 2.5 * h));
        }
        l.still = deep && l.v.lengthSq() + l.w.lengthSq() * heavy < 0.3 ? l.still + h : 0;
        l.w.clampLength(0, 16);
      }
      l.joint.m.compose(l.p, l.q, new THREE.Vector3(1, 1, 1)).multiply(l.from).premultiply(inside);
    }
    m.body.stale = true;
  }

  /** Brings the pieces back close to where they belong, from where they fly into place. */
  private gather(m: Metal): void {
    const { body } = m;
    for (const { joint: { nodes, m: at } } of m.loose) {
      const way = new THREE.Vector3().setFromMatrixPosition(at).setY(0);
      way.clampLength(0, 0.4).setY(0.12);
      for (const i of nodes) {
        body.shape.fill(0, i * WIDE, i * WIDE + WIDE);
        for (const k of [0, 5, 10]) body.shape[i * WIDE + k] = 1;
        way.toArray(body.shape, i * WIDE + 12);
        body.shape[i * WIDE + 3] = 0.2;
      }
    }
    m.loose = [];
    body.loose = [];
  }
}
