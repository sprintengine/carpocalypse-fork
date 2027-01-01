/** Practice for Tanker Heist. It talks to the learner as `gym.ts` does. In every match two of the four teams practise, and the others drive as the game has them. */
import './real';
import { readSync, writeSync } from 'node:fs';
import { trackOf, type MapId } from '../src/sim/maps';
import { HEIST, heistOf } from '../src/sim/heist';
import { rng } from '../src/sim/noise';
import { DT, initPhysics, Race, type Racer } from '../src/sim/race';
import { HOLD, Net } from '../src/learned/driver';
import { ambushOf, correct, lookHeist, SEES_HEIST as SEES, wanted } from '../src/learned/heist';

const DOES = 6;
const [seed, races, each, long] = process.argv.slice(2, 6).map(Number);
const maps = process.argv[6].split(',') as MapId[];
/** What everything is worth here: each point of the game, each metre of the tanker, for its driver and for the others, each bit of health that it loses, and a round that is won. */
const HAUL = { point: 0.04, drove: 0.1, metre: 0.02, lost: 0.015, won: 5 };
/** How often somebody has a stock car. */
const STOCK = 0.25;
const rand = rng(seed);
const normal = (): number => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
// Nobody learns anything while they wait.
Object.assign(HEIST, { rest: 0.2, ready: 0.3 });
await initPhysics();

interface Pupil { r: Racer; last: number[]; own: number[]; a: number[] | null; /** The rounds that were won, and the health of the tanker. */ sum: number; hope: number; points: number; drives: boolean; wrecked: boolean; near: number }
interface Match { race: Race; map: number; pupils: Pupil[]; round: number }

function open(k: number): Match {
  const race = new Race(trackOf(maps[k % maps.length]), [], Math.floor(rand() * 1e6), undefined, undefined, 'carnage', 'heist');
  for (const r of race.racers) if (rand() < STOCK) race.equip(r.id, {});
  const ids = race.racers.map((r) => r.id);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  const side = rand() < 0.5 ? 0 : 1;
  const pupils = ids.filter((id) => race.crew!.side[id] % 2 === side).slice(0, each).map((id): Pupil => ({ r: race.racers[id], last: Array(DOES).fill(0), own: Array(DOES).fill(0), a: null, sum: 0, hope: 0, points: 0, drives: false, wrecked: false, near: 0 }));
  const of = new Map(pupils.map((p) => [p.r.id, p]));
  race.taught = (r) => {
    const p = of.get(r.id);
    if (!p) return false;
    ambushOf(race).drive(r);
    p.own = wanted(r);
    if (p.a && !race.rules!.held(r) && race.time > 0) {
      correct(r, p.own, p.a);
      // One press is enough.
      p.a[4] = p.a[5] = 0;
    }
    return true;
  };
  while (race.time < 0) race.step();
  const m = { race, map: k % maps.length, pupils, round: 1 };
  for (const p of pupils) settle(m, p);
  return m;
}
/** Takes down how things stand for somebody. */
function settle({ race }: Match, p: Pupil): void {
  const heist = heistOf(race)!;
  const t = heist.own(p.r);
  const drives = heist.isTanker(p.r);
  // The points of the driver for the way are paid by the metre instead.
  Object.assign(p, { points: drives ? p.points : heist.points[p.r.id], drives, near: heist.far(t) * (drives ? HAUL.drove : HAUL.metre), hope: t.health, sum: heist.tally[t.team].won * HAUL.won, wrecked: !!p.r.ragdoll });
}

const all = Array.from({ length: races }, (_, k) => open(k + seed));
const n = races * each;
const sees = new Float32Array(n * (long + 1) * SEES);
const does = new Float32Array(n * long * DOES);
const [odds, worth, ends] = [0, 0, 0].map(() => new Float32Array(n * long));
/** Metres of the tankers and seconds: of those who practise and then of the others, for every map and then in all. The learner expects a third number. */
const sums = new Float32Array((maps.length + 2) * 3);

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
    all.forEach((m, k) => {
      m.pupils.forEach((p, i) => {
        const at = (k * each + i) * (long + 1) + t;
        const see = sees.subarray(at * SEES, (at + 1) * SEES);
        lookHeist(m.race, p.r, p.own, p.last, see);
        if (t === long) return;
        const out = net.run(see);
        const j = (k * each + i) * long + t;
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
        p.a = a;
        p.last = [Math.max(-2, Math.min(2, a[0])), Math.max(-2, Math.min(2, a[1])), ...a.slice(2)];
      });
    });
    if (t === long) break;
    all.forEach((m, k) => {
      const { race } = m;
      const heist = heistOf(race)!;
      const side = m.pupils[0].r.id;
      const mine = (team: number): boolean => team % 2 === race.crew!.side[side] % 2;
      const before = heist.tanks.map((q) => heist.far(q));
      for (let h = 0; h < HOLD && !heist.over; h++) { race.events = []; race.step(); }
      const fresh = heist.over || heist.round !== m.round;
      m.round = heist.round;
      heist.tanks.forEach((q, i) => {
        const metres = fresh ? 0 : Math.max(0, heist.far(q) - before[i]);
        for (const row of mine(i) ? [m.map, maps.length] : [maps.length + 1]) { sums[row * 3] += metres; sums[row * 3 + 1] += HOLD * DT; }
      });
      m.pupils.forEach((p, i) => {
        const j = (k * each + i) * long + t;
        const was = { ...p };
        settle(m, p);
        const end = fresh || p.drives !== was.drives;
        worth[j] = (p.points - was.points) * HAUL.point + (p.sum - was.sum) + (end ? 0 : Math.max(-1, Math.min(1.5, p.near - was.near)) - Math.max(0, was.hope - p.hope) * HAUL.lost) - (p.wrecked && !was.wrecked ? 0.5 : 0);
        ends[j] = end ? 1 : 0;
      });
      if (heist.over) { race.dispose(); all[k] = open(k + seed); }
    });
  }
  for (const a of [sees, does, odds, worth, ends, sums]) write(a);
}
