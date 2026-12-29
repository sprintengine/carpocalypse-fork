/** Lets many cars practise at once and tells the learner what they did. The learner starts it, and talks to it through its input and output. */
import { readSync, writeSync } from 'node:fs';
import { trackOf, type MapId } from '../src/sim/maps';
import { PICKUP, placesOf } from '../src/sim/pickups';
import { rng } from '../src/sim/noise';
import { DT, initPhysics, Race, type Racer } from '../src/sim/race';
import { v3 } from '../src/sim/vec';
import { Vehicle, type VehicleKind } from '../src/sim/vehicle';
import { act, DOES, HOLD, look, Net, SEES, waysOf } from './driver';

const [seed, races, each, long] = process.argv.slice(2, 6).map(Number);
const [map, kind] = process.argv.slice(6, 8) as [MapId, VehicleKind];
/** Nobody waits longer than this for somebody who gets no further, in seconds. */
const PATIENCE = 5;
const rand = rng(seed);
const normal = (): number => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

// Everybody practises alone, so they drive through each other.
Object.defineProperty(Vehicle.prototype, 'ghost', { get() { return this.faint; }, set() { if (!this.faint) { this.faint = true; this.sort(); } } });
await initPhysics();
const track = trackOf(map);

interface Pupil { race: Race; r: Racer; last: number[]; lap: number; far: number; at: number; took: number[] }

function plan(r: Racer): void {
  const picks = track.branches.map((b) => (!b.start && rand() < 0.5 ? 1 : 0));
  track.branches.forEach((b, i) => track.branches.slice(0, i).forEach((o, k) => {
    if (picks[i] && picks[k] && b.s0 < o.s1 && o.s0 < b.s1) picks[rand() < 0.5 ? i : k] = 0;
  }));
  r.branchPick = picks;
}

/** Puts somebody down anywhere on any road, at any speed that makes sense there. */
function begin(p: Pupil): void {
  const { race, r } = p;
  for (;;) {
    plan(r);
    const all = track.routes.reduce((n, o) => n + o.samples.length, 0);
    let k = Math.floor(rand() * all);
    const route = track.routes.find((o) => (k -= o.samples.length) < 0)!;
    const at = route.samples[k + route.samples.length];
    const i = track.branches.indexOf(route);
    if (i >= 0) r.branchPick = r.branchPick.map((x, j) => (j === i ? 1 : track.branches[j].s0 < route.s1 && route.s0 < track.branches[j].s1 ? 0 : x));
    Object.assign(r, { route, s: at.s });
    if ([0, 15, 30, 45].some((d) => !waysOf(race).aim(r, at.s + d).solid)) continue;
    r.ragdoll?.remove();
    r.ragdoll = null;
    const lane = (rand() * 2 - 1) * (at.half - 2.5);
    const [x, z] = [at.x - at.tz * lane, at.z + at.tx * lane];
    const speed = rand() < 0.2 ? 0 : rand() * Math.min(34, at.vmax * 1.1);
    race.damage.step(r);
    r.vehicle.place(v3(x, track.roadY(at, x, z) + 1.1, z), Math.atan2(at.tx, at.tz) + (rand() - 0.5) * 0.3, speed);
    Object.assign(r, { progress: at.s - track.startS, far: -Infinity, farAt: race.time, wait: 0, trouble: 0, burn: 0, offTrack: 0, best: 0, fuel: rand() ** 2, gold: rand() < 0.15 ? 1 : 0, charge: rand(), holds: false });
    Object.assign(p, { last: [0, 0, 0, 0, 0], lap: Math.floor(r.progress / track.length), far: r.progress, at: race.time, took: [] });
    return;
  }
}

/** Everybody finds their own golden boosts and refills on the road, as somebody does who is alone in a race. */
const places = placesOf(track);
function gather({ race, r, took }: Pupil): void {
  const { pos, fwd, spec } = r.vehicle;
  places.forEach((q, i) => {
    const [dx, dy, dz] = [q.x - pos.x, q.y - pos.y, q.z - pos.z];
    if (q.what === 'doom' || Math.abs(dx) > 6 || Math.abs(dz) > 6 || Math.abs(dy) > 3.5 || race.time - (took[i] ?? -99) < PICKUP[q.what].again) return;
    if (Math.abs(dx * fwd.x + dz * fwd.z) > spec.half.z + 0.5 || Math.abs(dx * -fwd.z + dz * fwd.x) > spec.half.x + 1.5) return;
    took[i] = race.time;
    if (q.what === 'gold') r.fuel = r.gold = 1;
    else r.charge = 1;
  });
}

const pupils: Pupil[] = [];
const all = Array.from({ length: races }, (_, k) => {
  const race = new Race(track, Array<VehicleKind>(each).fill(kind), seed * 100 + k, 1e6, each);
  race.time = 1;
  Object.assign(race, { calamity: null, pickups: null, pits: null, foes: () => false, wake: () => {} });
  waysOf(race);
  (race as unknown as { bots: { pickBranches(): void } }).bots.pickBranches = () => {};
  for (const r of race.racers) {
    r.vehicle.ghost = true;
    const p: Pupil = { race, r, last: [], lap: 0, far: 0, at: 0, took: [] };
    begin(p);
    pupils.push(p);
  }
  return race;
});
for (const race of all) race.step();

const n = pupils.length;
const sees = new Float32Array(n * (long + 1) * SEES);
const does = new Float32Array(n * long * DOES);
const [odds, worth, ends] = [0, 0, 0].map(() => new Float32Array(n * long));
const sums = new Float32Array(3);

function read(size: number): Buffer {
  const out = Buffer.alloc(size);
  for (let k = 0; k < size;) {
    let got = 0;
    try { got = readSync(0, out, k, size - k, null); } catch (e) { if ((e as { code?: string }).code !== 'EAGAIN') throw e; continue; }
    if (!got) process.exit(0);
    k += got;
  }
  return out;
}
function write(a: Float32Array): void {
  const out = Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  for (let k = 0; k < out.length;) try { k += writeSync(1, out, k); } catch (e) { if ((e as { code?: string }).code !== 'EAGAIN') throw e; }
}

for (;;) {
  const net = new Net(JSON.parse(read(read(4).readUInt32LE()).toString()));
  sums.fill(0);
  for (let t = 0; t <= long; t++) {
    pupils.forEach((p, i) => {
      const k = i * (long + 1) + t;
      const see = sees.subarray(k * SEES, (k + 1) * SEES);
      look(p.race, p.r, p.last, see);
      if (t === long) return;
      const out = net.run(see);
      const j = i * long + t;
      let odd = 0;
      const a = [0, 1].map((d) => {
        const e = normal();
        odd -= e * e / 2 + Math.log(net.spread[d]) + 0.9189385332;
        return out[d] + e * net.spread[d];
      });
      for (const d of [2, 3, 4]) {
        const on = 1 / (1 + Math.exp(-out[d]));
        a.push(rand() < on ? 1 : 0);
        odd += Math.log((a[d] ? on : 1 - on) + 1e-8);
      }
      does.set(a, j * DOES);
      odds[j] = odd;
      p.last = [Math.max(-1, Math.min(1, a[0])), Math.max(-1, Math.min(1, a[1])), a[2], a[3], a[4]];
      act(p.r, a);
    });
    if (t === long) break;
    const was = pupils.map((p) => p.r.progress);
    const out = new Set<Racer>();
    for (const race of all) {
      for (let h = 0; h < HOLD; h++) {
        race.events = [];
        race.step();
        for (const e of race.events) if (e.type === 'reset' || e.type === 'thrown') out.add(race.racers[e.id]);
      }
      // Now and then every fence stands again.
      if (rand() < 0.02) race.mend();
    }
    pupils.forEach((p, i) => {
      const { r, race } = p;
      const j = i * long + t;
      gather(p);
      const metres = Math.max(-12, Math.min(12, r.progress - was[i]));
      if (r.progress > p.far + 2) Object.assign(p, { far: r.progress, at: race.time });
      const end = out.has(r) || race.time - p.at > PATIENCE;
      worth[j] = metres / 10 - (end ? 1 : 0);
      ends[j] = end ? 1 : 0;
      sums[0] += metres;
      sums[1] += HOLD * DT;
      if (end) {
        sums[2]++;
        begin(p);
      } else if (Math.floor(r.progress / track.length) > p.lap) {
        p.lap++;
        plan(r);
      }
    });
  }
  for (const a of [sees, does, odds, worth, ends, sums]) write(a);
}
