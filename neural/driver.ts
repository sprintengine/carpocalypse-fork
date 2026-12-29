import type { Race, Racer } from '../src/sim/race';
import { placesOf } from '../src/sim/pickups';
import type { Sample } from '../src/sim/track';
import { rotate } from '../src/sim/vec';

/** The driver decides once in so many steps of the race, which is 15 times a second. */
export const HOLD = 4;
/** How many metres ahead it sees the road. */
const EYES = [6, 12, 20, 30, 42, 56, 72, 90, 110, 135, 165];
export const SEES = 36 + EYES.length * 5;
/** The wheel, the pedals, the handbrake, the boost and the dash. */
export const DOES = 5;

/** What was learned. Each layer has its weights row by row, one row for each output. */
export interface Brain { mean: number[]; std: number[]; layers: { w: number[]; b: number[] }[]; spread: number[] }

/** A net that is ready to run. */
export class Net {
  private readonly layers: { w: Float32Array; b: Float32Array; out: Float32Array }[];
  private readonly x = new Float32Array(SEES);
  readonly spread: number[];
  constructor(private readonly brain: Brain) {
    this.layers = brain.layers.map(({ w, b }) => ({ w: Float32Array.from(w), b: Float32Array.from(b), out: new Float32Array(b.length) }));
    this.spread = brain.spread;
  }
  run(see: Float32Array): Float32Array {
    const { mean, std } = this.brain;
    for (let i = 0; i < SEES; i++) this.x[i] = Math.max(-6, Math.min(6, (see[i] - mean[i]) / std[i]));
    let x: Float32Array = this.x;
    this.layers.forEach(({ w, b, out }, l) => {
      const n = x.length;
      for (let j = 0; j < out.length; j++) {
        let sum = b[j];
        for (let i = 0, k = j * n; i < n; i++) sum += w[k + i] * x[i];
        out[j] = l < this.layers.length - 1 ? Math.tanh(sum) : sum;
      }
      x = out;
    });
    return x;
  }
}

// The bots know which way a road goes on that somebody has picked, so the driver asks them. It uses nothing else of theirs.
interface Ways { aim(r: Racer, s: number): Sample; missed(r: Racer): void }
export const waysOf = (race: Race): Ways => (race as unknown as { bots: Ways }).bots;

/** Everything that the driver knows, as the car sees it. */
export function look(race: Race, r: Racer, last: ArrayLike<number>, out: Float32Array): void {
  const ways = waysOf(race);
  ways.missed(r);
  const v = r.vehicle;
  const pos = v.pos;
  const q = v.rot;
  const back = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
  const vel = rotate(back, v.body.linvel());
  const ang = rotate(back, v.body.angvel());
  const up = rotate(back, { x: 0, y: 1, z: 0 });
  const fwd = rotate(q, { x: 0, y: 0, z: 1 });
  const flat = Math.hypot(fwd.x, fwd.z) || 1;
  const [fx, fz] = [fwd.x / flat, fwd.z / flat];
  const here = ways.aim(r, r.s);
  const across = (pos.z - here.z) * here.tx - (pos.x - here.x) * here.tz;
  let n = 0;
  const put = (x: number): void => void (out[n++] = x);
  put(vel.x / 10); put(vel.y / 10); put(vel.z / 30);
  put(ang.x / 2); put(ang.y / 2); put(ang.z / 2);
  put(up.x); put(up.y); put(up.z);
  put(v.grounded / 4); put(Math.min(3, v.airTime)); put(v.steerAngle * 2);
  put(r.fuel); put(r.gold); put(r.charge); put(v.lit ? 1 : 0); put(v.nitro); put(v.lost ? 1 : 0);
  put(across / 8); put((here.half - across) / 8); put((here.half + across) / 8); put(here.half / 8);
  put(fx * here.tx + fz * here.tz); put(fz * here.tx - fx * here.tz);
  put(Math.max(-5, Math.min(20, pos.y - race.track.floorAt(pos.x, pos.y, pos.z))) / 4);
  for (let i = 0; i < DOES; i++) put(last[i]);
  // Where the next boost strip lies across the road, when one is near.
  const strip = race.boosts.find((b) => b.s - r.s > 0 && b.s - r.s < 70 && Math.abs(b.y - pos.y) < 12 && !(b.heavy && b.lane) && ways.aim(r, b.s) === race.track.sampleAt(b.route, b.s));
  put(strip ? 1 : 0); put(strip ? (strip.lane - across) / 5 : 0);
  // The same for whatever it can pick up there.
  for (const what of ['gold', 'charge'] as const) {
    const q = placesOf(race.track).find((o) => o.what === what && o.s - r.s > 0 && o.s - r.s < 70 && Math.abs(o.y - pos.y) < 12 && ways.aim(r, o.s) === race.track.sampleAt(o.route, o.s));
    put(q ? 1 : 0); put(q ? (q.lane - across) / 5 : 0);
  }
  for (const far of EYES) {
    const p = ways.aim(r, r.s + far);
    const [dx, dz] = [p.x - pos.x, p.z - pos.z];
    put((dx * -fz + dz * fx) / 30); put((dx * fx + dz * fz) / 60); put((p.y - pos.y) / 10); put(p.half / 8); put(p.solid ? 1 : 0);
  }
  if (n !== SEES) throw new Error(`It sees ${n} things`);
}

/** Moves the controls. Both the wheel and the pedals go from -1 to 1. */
export function act(r: Racer, a: ArrayLike<number>): void {
  const c = r.controls;
  c.steer = Math.max(-1, Math.min(1, a[0]));
  c.throttle = Math.max(0, Math.min(1, a[1]));
  c.brake = Math.max(0, Math.min(1, -a[1]));
  c.handbrake = a[2] > 0.5;
  c.boost = a[3] > 0.5;
  c.move = a[4] > 0.5;
}
