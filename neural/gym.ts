/** Lets many cars practise at once and tells the learner what they did. The learner starts it, and talks to it through its input and output. */
import { readSync, writeSync } from 'node:fs';
import { ADDONS_OF, fitOf, SLOTS, type Fit } from '../src/sim/addons';
import { CAST } from '../src/sim/cast';
import { trackOf, type MapId } from '../src/sim/maps';
import { PICKUP, placesOf } from '../src/sim/pickups';
import { rng } from '../src/sim/noise';
import { DT, initPhysics, Race, type Racer } from '../src/sim/race';
import { v3 } from '../src/sim/vec';
import { Vehicle, type VehicleKind } from '../src/sim/vehicle';
import { act, DOES, HOLD, look, Net, SEES, waysOf } from './driver';

const [seed, races, each, long] = process.argv.slice(2, 6).map(Number);
const maps = process.argv[6].split(',') as MapId[];
const kinds = process.argv[7].split(',') as VehicleKind[];
/** How many of three races have traffic in them. In the others everybody drives alone. */
const crowded = Number(process.argv[8] ?? 0);
/** Everybody in a race with traffic is brought together again after so many seconds, or they would soon all be alone. */
const TOGETHER = 40;
/** Whoever is nearer than this counts as somebody to race against, in metres of the lap. */
const RIVAL = 70;
/**
 * What each character likes, in points, where ten metres of road are one point. A hit on somebody ahead or beside counts for the temper, and one on somebody behind, who
 * drives into a trap, for how sly they are. The calm ones mind it more when they are hit themselves, or fall off. The same two count once in so many seconds.
 */
const LIKES = { hit: 1.2, trap: 0.8, wreck: 2.5, bounty: 3, hurt: 0.8, fall: 1, again: 3 };
/** Nobody waits longer than this for somebody who gets no further, in seconds. */
const PATIENCE = 5;
const rand = rng(seed);
const normal = (): number => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

// Whoever practises alone drives through all the others, and always does.
const alone = new WeakSet<object>();
Object.defineProperty(Vehicle.prototype, 'ghost', { get() { return this.faint; }, set(on) { on ||= alone.has(this); if (on !== this.faint) { this.faint = on; this.sort(); } } });
await initPhysics();

interface Pupil { race: Race; r: Racer; last: number[]; lap: number; far: number; at: number; took: number[]; temper: number; sly: number; /** What they got and lost for hits since the last decision. */ joy: number; crowd: Crowd | null }
/** A race with traffic, and when they all last came together. */
interface Crowd { since: number; all: Pupil[] }

/** Who they are this time, and what is fitted to their vehicle. Half of the add-ons are what the game gives them, and the others are drawn by lot. */
function dress(p: Pupil): void {
  const { race, r } = p;
  const cast = CAST.filter((c) => c.kind === r.vehicle.kind);
  const who = cast[Math.floor(rand() * cast.length)];
  const about = (x: number): number => Math.max(0, Math.min(1, x + (rand() - 0.5) * 0.3));
  p.temper = about(who.temper);
  p.sly = about(who.sly);
  const fit: Record<string, string | undefined> = { ...fitOf(who, who.kind, CAST.indexOf(who)) };
  for (const slot of SLOTS) if (rand() < 0.5) fit[slot] = [undefined, ...ADDONS_OF[slot]][Math.floor(rand() * (ADDONS_OF[slot].length + 1))];
  race.equip(r.id, fit as Fit, true);
}

/** Pays everybody for what they do to others, as much as they like it. */
function judge(race: Race, all: Pupil[]): void {
  const { bounty } = race;
  if (!bounty) return;
  const inner = bounty as unknown as { wrong(r: Racer, by: Racer): void; wrecked(r: Racer, by: Racer): void };
  const [wrong, wrecked] = [inner.wrong.bind(bounty), inner.wrecked.bind(bounty)];
  const since = new Map<number, number>();
  inner.wrong = (r, by) => {
    wrong(r, by);
    const [p, o] = [all[r.id], all[by.id]];
    const pair = r.id * 100 + by.id;
    if (p === o || race.time - (since.get(pair) ?? -99) < LIKES.again) return;
    since.set(pair, race.time);
    o.joy += race.track.apart(by.s, r.s) < -3 ? LIKES.trap * o.sly : LIKES.hit * o.temper;
    p.joy -= LIKES.hurt * (1 - p.temper);
  };
  inner.wrecked = (r, by) => {
    all[by.id].joy += LIKES.wreck * Math.max(all[by.id].temper, all[by.id].sly) + (bounty.wanted === r.id ? LIKES.bounty : 0);
    wrecked(r, by);
  };
}

function plan({ race: { track }, r }: Pupil): void {
  if (track.net) {
    // For every place, any of the roads that leave from it.
    r.branchPick = Object.keys(track.net.places).map((name) => Math.floor(rand() * track.net!.ways.filter((w) => w.from === name).length));
    return;
  }
  const picks = track.branches.map((b) => (!b.start && rand() < 0.5 ? 1 : 0));
  track.branches.forEach((b, i) => track.branches.slice(0, i).forEach((o, k) => {
    if (picks[i] && picks[k] && b.s0 < o.s1 && o.s0 < b.s1) picks[rand() < 0.5 ? i : k] = 0;
  }));
  r.branchPick = picks;
}

/** Puts somebody down anywhere on any road, at any speed that makes sense there. */
function begin(p: Pupil, near: Pupil[] = p.crowd?.all.filter((o) => o !== p && o.r.route && !o.r.ragdoll) ?? []): void {
  const { race, r } = p;
  const { track } = race;
  let tries = 0;
  for (;;) {
    plan(p);
    const all = track.routes.reduce((n, o) => n + o.samples.length, 0);
    let k = Math.floor(rand() * all);
    let route = track.routes.find((o) => (k -= o.samples.length) < 0)!;
    let at = route.samples[k + route.samples.length];
    // In traffic they begin just behind or in front of somebody.
    const mate = near[Math.floor(rand() * near.length)];
    if (mate && tries++ < 30) {
      route = mate.r.route;
      const s = mate.r.s + (rand() * 2 - 1) * 45;
      if (!route.closed && (s < route.s0 || s > route.s1)) continue;
      at = track.sampleAt(route, s);
      if (Math.abs(at.y - mate.r.vehicle.pos.y) > 9) continue;
      r.branchPick = [...mate.r.branchPick];
    }
    const i = track.net ? -1 : track.branches.indexOf(route);
    // A road without laps ends at the finish.
    if (!track.round && at.s > track.length - 200) continue;
    if (i >= 0) r.branchPick = r.branchPick.map((x, j) => (j === i ? 1 : track.branches[j].s0 < route.s1 && route.s0 < track.branches[j].s1 ? 0 : x));
    Object.assign(r, { route, s: at.s, finishedAt: null });
    if ([0, 15, 30, 45].some((d) => !waysOf(race).aim(r, at.s + d).solid)) continue;
    r.ragdoll?.remove();
    r.ragdoll = null;
    const lane = (rand() * 2 - 1) * Math.max(0, at.half - 2.5);
    if (p.crowd && near.some((o) => Math.hypot(o.r.vehicle.pos.x - (at.x - at.tz * lane), o.r.vehicle.pos.z - (at.z + at.tx * lane)) < 7)) continue;
    const [x, z] = [at.x - at.tz * lane, at.z + at.tx * lane];
    const speed = rand() < 0.2 ? 0 : rand() * Math.min(34, at.vmax * 1.1);
    race.damage.step(r);
    dress(p);
    // Now and then the weather is bad.
    r.vehicle.sky = rand() < 0.15 ? 0.7 + rand() * 0.3 : 1;
    r.vehicle.place(v3(x, track.roadY(at, x, z) + 1.1, z), Math.atan2(at.tx, at.tz) + (rand() - 0.5) * 0.3, speed);
    Object.assign(r, { progress: at.s - track.startS, far: -Infinity, farAt: race.time, wait: 0, trouble: 0, burn: 0, offTrack: 0, best: 0, fuel: rand() ** 2, back: 0, gold: rand() < 0.15 ? 1 : 0, charge: rand(), holds: false, armed: !!p.crowd && r.vehicle.fit.body !== 'jack' && rand() < 0.6, dropped: 99, used: 99 });
    if (p.crowd) race.haunt(r);
    Object.assign(p, { joy: 0, last: [0, 0, 0, 0, 0, 0], lap: Math.floor(r.progress / track.length), far: r.progress, at: race.time, took: [] });
    return;
  }
}

/** Everybody finds their own golden boosts and refills on the road, as somebody does who is alone in a race. */
function gather({ race, r, took }: Pupil): void {
  const { pos, fwd, spec } = r.vehicle;
  placesOf(race.track).forEach((q, i) => {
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
  const track = trackOf(maps[k % maps.length]);
  const race = new Race(track, Array.from({ length: each }, (_, i) => kinds[(i + k * 2 + seed) % kinds.length]), seed * 100 + k, 1e6, each);
  race.time = 1;
  Object.assign(race, { calamity: null, pickups: null, pits: null });
  const crowd: Crowd | null = (k + seed) % 3 < crowded ? { since: 0, all: [] } : null;
  if (!crowd) Object.assign(race, { foes: () => false, wake: () => {} });
  waysOf(race);
  (race as unknown as { bots: { pickBranches(): void } }).bots.pickBranches = () => {};
  for (const r of race.racers) {
    if (!crowd) alone.add(r.vehicle);
    r.vehicle.ghost = true;
    const p: Pupil = { race, r, last: [], lap: 0, far: 0, at: 0, took: [], temper: 0, sly: 0, joy: 0, crowd };
    crowd?.all.push(p);
    pupils.push(p);
    begin(p);
  }
  if (crowd) judge(race, crowd.all);
  return race;
});
for (const race of all) race.step();

const n = pupils.length;
const sees = new Float32Array(n * (long + 1) * SEES);
const does = new Float32Array(n * long * DOES);
const [odds, worth, ends] = [0, 0, 0].map(() => new Float32Array(n * long));
/** For every map and every kind: metres, seconds and falls. */
const sums = new Float32Array((maps.length + kinds.length) * 3);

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
      look(p.race, p.r, p.last, see, p.temper, p.sly);
      if (t === long) return;
      const out = net.run(see);
      const j = i * long + t;
      let odd = 0;
      const a = [0, 1].map((d) => {
        const e = normal();
        odd -= e * e / 2 + Math.log(net.spread[d]) + 0.9189385332;
        return out[d] + e * net.spread[d];
      });
      for (const d of [2, 3, 4, 5]) {
        const on = 1 / (1 + Math.exp(-out[d]));
        a.push(rand() < on ? 1 : 0);
        odd += Math.log((a[d] ? on : 1 - on) + 1e-8);
      }
      does.set(a, j * DOES);
      odds[j] = odd;
      p.last = [Math.max(-1, Math.min(1, a[0])), Math.max(-1, Math.min(1, a[1])), a[2], a[3], a[4], a[5]];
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
    const again: Pupil[] = [];
    const own = pupils.map(() => 0);
    pupils.forEach((p, i) => {
      const { r, race } = p;
      const j = i * long + t;
      gather(p);
      const metres = Math.max(-12, Math.min(12, r.progress - was[i]));
      if (r.progress > p.far + 2) Object.assign(p, { far: r.progress, at: race.time });
      const fell = out.has(r) || race.time - p.at > PATIENCE;
      const end = fell || r.finishedAt !== null;
      worth[j] = metres / 10 - (fell ? 1 + LIKES.fall * (1 - p.temper) : 0);
      own[i] = worth[j];
      worth[j] += p.joy;
      p.joy = 0;
      ends[j] = end ? 1 : 0;
      const rows = [maps.indexOf(maps[Math.floor(i / each) % maps.length]), maps.length + kinds.indexOf(r.vehicle.kind)];
      for (const q of rows) {
        sums[q * 3] += metres;
        sums[q * 3 + 1] += HOLD * DT;
        if (fell) sums[q * 3 + 2]++;
      }
      if (end) {
        again.push(p);
      } else if (Math.floor(r.progress / race.track.length) > p.lap) {
        p.lap++;
        plan(p);
      }
    });
    // What others near them win, they lose, as much as their temper says.
    pupils.forEach((p, i) => {
      if (!p.crowd || !p.temper) return;
      let [sum, n] = [0, 0];
      pupils.forEach((o, k) => {
        if (o === p || o.crowd !== p.crowd || Math.abs(p.race.track.apart(p.r.s, o.r.s)) > RIVAL) return;
        sum += own[k];
        n++;
      });
      if (n) worth[i * long + t] -= p.temper * 0.5 * (sum / n);
    });
    for (const p of again) begin(p);
    for (const c of new Set(pupils.flatMap((p) => p.crowd ?? []))) {
      const { time } = c.all[0].race;
      if (time - c.since < TOGETHER) continue;
      c.since = time + rand() * 10;
      c.all.forEach((p, i) => {
        // It is not their fault that this ends here.
        const j = pupils.indexOf(p) * long + t;
        if (!ends[j]) ends[j] = 2;
        begin(p, c.all.slice(0, i));
      });
    }
  }
  for (const a of [sees, does, odds, worth, ends, sums]) write(a);
}
