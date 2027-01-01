import { ADDONS_OF, SLOTS } from '../sim/addons';
import type { Race, Racer } from '../sim/race';
import { placesOf } from '../sim/pickups';
import type { Sample } from '../sim/track';
import { rotate, type V3 } from '../sim/vec';
import { fireproof, isBig, KINDS } from '../sim/vehicle';

/** The driver decides once in so many steps of the race, which is 15 times a second. */
export const HOLD = 4;
/** How many metres ahead it sees the road, how many others around it, and how many things on the road. */
const EYES = [6, 12, 20, 30, 42, 56, 72, 90, 110, 135, 165];
const OTHERS = 5;
const THINGS = 3;
export const SEES = 78 + EYES.length * 8 + OTHERS * 7 + THINGS * 3 + 2;
/** The wheel, the pedals, the handbrake, the boost, the special move and the bomb. */
export const DOES = 6;

/** What was learned. Each layer has its weights row by row, one row for each output. */
export interface Brain { mean: number[]; std: number[]; layers: { w: number[]; b: number[] }[]; spread: number[] }

/** A net that is ready to run. */
export class Net {
  private readonly layers: { w: Float32Array; b: Float32Array; out: Float32Array }[];
  private readonly x: Float32Array;
  readonly spread: number[];
  constructor(private readonly brain: Brain) {
    this.layers = brain.layers.map(({ w, b }) => ({ w: Float32Array.from(w), b: Float32Array.from(b), out: new Float32Array(b.length) }));
    this.spread = brain.spread;
    // One from before it learned to see more goes on without that.
    this.x = new Float32Array(brain.mean.length);
  }
  run(see: Float32Array): Float32Array {
    const { mean, std } = this.brain;
    for (let i = 0; i < this.x.length; i++) this.x[i] = Math.max(-6, Math.min(6, (see[i] - mean[i]) / std[i]));
    let x: Float32Array = this.x;
    this.layers.forEach(({ w, b, out }, l) => {
      const n = x.length;
      let j = 0;
      // Four rows at once, which is much faster than one after the other.
      for (; j + 3 < out.length; j += 4) {
        let p = b[j];
        let q = b[j + 1];
        let r = b[j + 2];
        let s = b[j + 3];
        const k = j * n;
        const k2 = k + n;
        const k3 = k2 + n;
        const k4 = k3 + n;
        for (let i = 0; i < n; i++) {
          const v = x[i];
          p += w[k + i] * v;
          q += w[k2 + i] * v;
          r += w[k3 + i] * v;
          s += w[k4 + i] * v;
        }
        out[j] = p;
        out[j + 1] = q;
        out[j + 2] = r;
        out[j + 3] = s;
      }
      for (; j < out.length; j++) {
        let sum = b[j];
        for (let i = 0; i < n; i++) sum += w[j * n + i] * x[i];
        out[j] = sum;
      }
      if (l < this.layers.length - 1) for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]);
      x = out;
    });
    return x;
  }
}

// The bots know which way a road goes on that somebody has picked, so the driver asks them. It uses nothing else of theirs.
interface Ways { aim(r: Racer, s: number): Sample; missed(r: Racer): void; leap(r: Racer): unknown; safe(r: Racer): number }
export const waysOf = (race: Race): Ways => (race as unknown as { bots: Ways }).bots;

/** Everything that the driver knows, as the car sees it. `temper` is how much it likes to hit others, and `sly` how much it likes traps, both from 0 to 1. On the realistic cars `feel` adds more to this. */
export function look(race: Race, r: Racer, last: ArrayLike<number>, out: Float32Array, temper = 0, sly = 0): void {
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
  for (let i = 0; i < 5; i++) put(last[i]);
  // Where the next boost strip lies across the road, when one is near.
  const strip = race.boosts.find((b) => b.s - r.s > 0 && b.s - r.s < 70 && Math.abs(b.y - pos.y) < 12 && !(b.heavy && b.lane) && ways.aim(r, b.s) === race.track.sampleAt(b.route, b.s));
  put(strip ? 1 : 0); put(strip ? (strip.lane - across) / 5 : 0);
  // The same for whatever it can pick up there.
  for (const what of ['gold', 'charge'] as const) {
    const q = placesOf(race.track).find((o) => o.what === what && o.s - r.s > 0 && o.s - r.s < 70 && Math.abs(o.y - pos.y) < 12 && ways.aim(r, o.s) === race.track.sampleAt(o.route, o.s));
    put(q ? 1 : 0); put(q ? (q.lane - across) / 5 : 0);
  }
  for (const kind of KINDS) put(v.kind === kind ? 1 : 0);
  const { grip, top } = race.track.tyresAt(pos.x, pos.y, pos.z, race.real);
  put(v.sky); put(grip); put(top); put(race.track.map.lava ? 1 : 0);
  put(v.oiled ? 1 : 0); put(v.scorched ? 1 : 0); put(v.flat ? 1 : 0); put(v.dazed ? 1 : 0);
  // Something big moves on the road: how fast it may go there, and how far aside it should be, as the bots know it.
  const most = Math.min(race.calamity?.most(r) ?? Infinity, race.fair?.most(r) ?? Infinity, race.railway?.most(r) ?? Infinity);
  let lane = race.calamity?.lane(r, across) ?? across;
  lane = race.railway?.lane(r, lane) ?? lane;
  lane = race.pickups?.lane(r, lane) ?? lane;
  put(Math.min(40, most) / 40); put((lane - across) / 5);
  // Whatever stands in the road.
  const post = r.route.posts?.find((q) => race.track.apart(r.s, q.s) > -q.r - 3 && race.track.apart(r.s, q.s) < 90);
  put(post ? 1 - race.track.apart(r.s, post.s) / 90 : 0); put(post ? (post.lane - across) / 5 : 0);
  /** Where a place is, as the car sees it on the flat ground: to its right, and ahead. */
  const seen = (p: V3): [number, number] => [(p.x - pos.x) * -fz + (p.z - pos.z) * fx, (p.x - pos.x) * fx + (p.z - pos.z) * fz];
  const near = race.racers.flatMap((o) => {
    if (o === r || o.gone || o.vehicle.ghost) return [];
    const p = o.vehicle.pos;
    const far = Math.hypot(p.x - pos.x, p.z - pos.z);
    return far < 45 && Math.abs(p.y - pos.y) < 5 ? [{ o, p, far }] : [];
  }).sort((a, b) => a.far - b.far);
  const own = v.body.linvel();
  for (let i = 0; i < OTHERS; i++) {
    if (i >= near.length) { for (let k = 0; k < 7; k++) put(0); continue; }
    const { o, p, far } = near[i];
    const w = o.vehicle.body.linvel();
    const [side, ahead] = seen(p);
    const [dx, dz] = [w.x - own.x, w.z - own.z];
    put(1 - far / 45); put(side / 5); put(ahead / 15); put((p.y - pos.y) / 3); put((dx * -fz + dz * fx) / 10); put((dx * fx + dz * fz) / 10); put(isBig(o.vehicle.kind) ? 1 : 0);
  }
  const { pools, flames, barrels } = race.moves;
  const things = [...race.bombs.list, ...barrels, ...pools, ...(fireproof(v) ? [] : flames)].flatMap(({ pos: p }) => {
    const [side, ahead] = seen(p);
    return ahead > 0 && ahead < 50 && Math.abs(side) < 9 && Math.abs(p.y - pos.y) < 4 ? [[side, ahead]] : [];
  }).sort((a, b) => a[1] - b[1]);
  for (let i = 0; i < THINGS; i++) {
    const t = things[i];
    put(t ? 1 - t[1] / 50 : 0); put(t ? t[0] / 5 : 0); put(t ? 1 : 0);
  }
  for (const far of EYES) {
    const p = ways.aim(r, r.s + far);
    const [dx, dz] = [p.x - pos.x, p.z - pos.z];
    put((dx * -fz + dz * fx) / 30); put((dx * fx + dz * fz) / 60); put((p.y - pos.y) / 10); put(p.half / 8); put(p.solid ? 1 : 0);
    put(p.grip ?? 1); put((p.tilt ?? 0) * 4); put(p.deck ? 1 : 0);
  }
  // Whatever it learned to see later comes last, so that what it knew before still counts.
  put(temper); put(r.armed ? 1 : 0);
  put(sly);
  for (const slot of SLOTS) for (const a of ADDONS_OF[slot]) put(v.fit[slot] === a ? 1 : 0);
  // Who has a price on their head.
  const wanted = race.bounty?.wanted ?? null;
  put(wanted === r.id ? 1 : 0);
  for (let i = 0; i < OTHERS; i++) put(i < near.length && near[i].o.id === wanted ? 1 : 0);
  const bomb = r.armed ? undefined : placesOf(race.track).find((o) => o.what === 'bomb' && o.s - r.s > 0 && o.s - r.s < 70 && Math.abs(o.y - pos.y) < 12 && ways.aim(r, o.s) === race.track.sampleAt(o.route, o.s));
  put(bomb ? 1 : 0); put(bomb ? (bomb.lane - across) / 5 : 0);
  put(v.stalled ? -1 : v.heat);
  // The handicap, and a place that nobody uses now.
  put(race.weak(r)); put(0);
  if (n !== SEES) throw new Error(`It sees ${n} things`);
}

/** Where it looks at the ground ahead, in metres, and how far to the side of the middle, as a part of half the road. */
const GROUND = { far: [10, 22, 40, 65], lanes: [-0.6, 0, 0.6] };
/** How much more a net knows that learned on the realistic cars. */
export const FEELS = 4 * 2 + 4 + GROUND.far.length * GROUND.lanes.length * 2;
/** What a driver feels in a realistic car: how well the ground under each tyre holds and how hard it drags, the wheels that spin or lock, the slide, and the ground ahead. It goes behind what `look` has put there. */
export function feel(race: Race, r: Racer, out: Float32Array): void {
  const { track } = race;
  const v = r.vehicle;
  let n = SEES;
  const put = (x: number): void => void (out[n++] = x);
  const ground = (x: number, y: number, z: number): void => {
    const own = track.tyresAt(x, y, z, true).grip;
    const spot = track.patchAt(x, y, z, true);
    put(spot ? Math.min(own, spot.grip) : own);
    put((spot?.drag ?? track.groundOn(x, y, z)?.real?.drag ?? 0) / 4);
  };
  for (const w of v.wheels) {
    const p = rotate(v.rot, w.local);
    ground(v.pos.x + p.x, v.pos.y, v.pos.z + p.z);
  }
  const spins = v.spinning.map((x, i) => (v.wheels[i].ground ? Math.max(-3, Math.min(3, x / 36)) : 0));
  put((spins[0] + spins[1]) / 2); put((spins[2] + spins[3]) / 2); put(v.askew); put(v.sliding);
  const ways = waysOf(race);
  for (const far of GROUND.far) {
    const p = ways.aim(r, r.s + far);
    for (const lane of GROUND.lanes) ground(p.x - p.tz * p.half * lane, p.y, p.z + p.tx * p.half * lane);
  }
  if (n !== SEES + FEELS) throw new Error(`It feels ${n - SEES} things`);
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
  c.bomb = a[5] > 0.5;
}
