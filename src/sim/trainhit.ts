import { clamp } from './noise';
import { racing } from './out';
import type { Race, Racer } from './race';
import { TRAIN, type Car } from './railway';
import { v3 } from './vec';

/** Faster than this into something, in m/s, and somebody is wrecked: the front of the train, its side, and a car that has come to rest on the road. */
const BREAKS = { front: 6, side: 13, still: 19 };
/** Below this speed a car counts as lying still, in m/s. */
const STILL = 5;
/** Its side throws people back with this much more than the speed at which they touch it, and drags them along by a little of its own. */
const BRUSH = { back: 1.25, least: 1, drag: 0.03 };
/** Whoever comes down on the roof slides off it sideways, this fast in m/s. Everybody within `deep` metres below the roof is on it. */
const ROOF = { off: 9, deep: 1.1, up: 1 };
/** How a wreck flies away from it, in m/s, for a jeep. */
const FLING = { out: 9, up: 8, on: 0.8 };
/** Nobody is moved out of a car by more than this in one step, in metres. */
const MOST = 1.2;
const { abs, hypot } = Math;

/**
 * What the train does to vehicles. It has no bodies in the physics: this works from the same places as the picture. The
 * computer that drives a vehicle decides whether it is hit, and the others hear about it with the next message.
 */
export class TrainHits {
  private readonly brushed: number[];
  private readonly hopped: number[];

  constructor(private readonly race: Race) {
    this.brushed = race.racers.map(() => -9);
    this.hopped = race.racers.map(() => -9);
  }

  step(cars: readonly Car[]): void {
    for (const r of this.race.racers) {
      if (r.outAt !== null || r.wait) continue;
      this.hop(r, cars);
      if (!r.remote && !r.burn) this.hit(r, cars);
    }
  }

  /** Whoever flies over the moving train gets told so, once. */
  private hop(r: Racer, cars: readonly Car[]): void {
    const { vehicle: v } = r;
    const { time } = this.race;
    if (v.grounded || r.ragdoll || !racing(r) || time - this.hopped[r.id] < 3) return;
    const { pos } = v;
    const under = cars.some((c) => !c.off && pos.y > c.y + TRAIN.high && hypot(c.vx, c.vz) > STILL
      && abs((pos.x - c.x) * c.tx + (pos.z - c.z) * c.tz) < TRAIN.apart / 2 && abs((pos.z - c.z) * c.tx - (pos.x - c.x) * c.tz) < TRAIN.wide / 2);
    if (!under) return;
    this.hopped[r.id] = time;
    this.race.events.push({ type: 'hop', id: r.id, at: pos });
  }

  private hit(r: Racer, cars: readonly Car[]): void {
    const v = r.vehicle;
    const { half, boxY, wheelR, wheelY, mass } = v.spec;
    const { pos, fwd } = v;
    const [low, high] = [pos.y + wheelY - wheelR, pos.y + boxY + half.y];
    for (const c of cars) {
      const [dx, dz] = [pos.x - c.x, pos.z - c.z];
      // People on the bridges and in the dips are left alone.
      if (abs(dx) + abs(dz) > 26 || low > c.y + TRAIN.high || high < c.y) continue;
      const [along, side] = [dx * c.tx + dz * c.tz, dz * c.tx - dx * c.tz];
      const [fa, fs] = [abs(fwd.x * c.tx + fwd.z * c.tz), abs(fwd.z * c.tx - fwd.x * c.tz)];
      // Between two cars on the rails there is no way through.
      const long = (c.off ? TRAIN.long : TRAIN.apart) / 2;
      const ends = long + half.z * fa + half.x * fs - abs(along);
      const sides = TRAIN.wide / 2 + half.z * fs + half.x * fa - abs(side);
      if (ends <= 0 || sides <= 0) continue;
      const vel = v.body.linvel();
      const at = v.body.translation();
      const right = Math.sign(side) || (r.id % 2 ? 1 : -1);
      if (low > c.y + TRAIN.high - ROOF.deep) {
        // The roof holds nobody and takes nobody along.
        const now = (vel.z * c.tx - vel.x * c.tz) * right;
        const more = Math.max(0, ROOF.off - now) * right;
        v.body.setTranslation(v3(at.x, at.y + c.y + TRAIN.high - low, at.z), true);
        v.body.setLinvel(v3(vel.x - c.tz * more, Math.max(vel.y, ROOF.up), vel.z + c.tx * more), true);
        this.brush(r);
        return;
      }
      const end = ends < sides && (c.off || c.k === 0 || c.k === TRAIN.cars - 1);
      const n = end ? Math.sign(along) || 1 : right;
      const [nx, nz] = end ? [c.tx * n, c.tz * n] : [-c.tz * n, c.tx * n];
      const [rx, rz] = [vel.x - c.vx, vel.z - c.vz];
      const into = -(rx * nx + rz * nz);
      const still = hypot(c.vx, c.vz) < STILL;
      const out = Math.min(MOST, end ? ends : sides);
      v.body.setTranslation(v3(at.x + nx * out, at.y, at.z + nz * out), true);
      if (into <= 0) return;
      // Whoever has finished, or lies in a wreck already, is only pushed out of the way.
      if (into > (still ? BREAKS.still : end ? BREAKS.front : BREAKS.side) && racing(r) && !r.ragdoll) {
        this.wreck(r, c, nx, nz, end ? 1 : FLING.on, mass);
        return;
      }
      if (still) v.body.setLinvel(v3(vel.x + nx * into, vel.y, vel.z + nz * into), true);
      else {
        const k = into * BRUSH.back + BRUSH.least;
        v.body.setLinvel(v3(vel.x + nx * k - rx * BRUSH.drag, vel.y, vel.z + nz * k - rz * BRUSH.drag), true);
      }
      if (!still || into > 2) this.brush(r);
      return;
    }
  }

  private wreck(r: Racer, c: Car, nx: number, nz: number, on: number, mass: number): void {
    const { race } = this;
    const light = clamp((1400 / mass) ** 0.35, 0.75, 1.35);
    const { pos, body } = r.vehicle;
    race.calamity?.hits.add(r.id);
    race.events.push({ type: 'train', id: r.id, at: pos, crash: c.off });
    // The race looks at how fast they came to see how far the rider flies.
    race.throwRider(r);
    const [x, z] = [c.vx * on + nx * FLING.out * light, c.vz * on + nz * FLING.out * light];
    body.setLinvel(v3(x, FLING.up * light, z), true);
    body.setAngvel(v3(z * 0.2, (r.id % 2 ? 1 : -1) * 2.5, -x * 0.2), true);
  }

  private brush(r: Racer): void {
    const { time } = this.race;
    if (time - this.brushed[r.id] > 1 && !r.ragdoll) this.race.events.push({ type: 'brush', id: r.id, at: r.vehicle.pos });
    this.brushed[r.id] = time;
  }
}
