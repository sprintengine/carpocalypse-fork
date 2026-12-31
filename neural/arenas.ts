/** Practice for the games on an arena: `GAME=infected`, `flags` or `hill`, and for `heist`. It talks to the learner as `gym.ts` does. In every match some of the bots practise, or one of the two teams, and the others drive as the game has them. */
import { readSync, writeSync } from 'node:fs';
import { trackOf, type MapId } from '../src/sim/maps';
import type { Mode } from '../src/sim/arena';
import { OUTBREAK, pointsOf } from '../src/sim/infected';
import { teamOf } from '../src/sim/teams';
import { HEIST, heistOf } from '../src/sim/heist';
import { rng } from '../src/sim/noise';
import { DT, initPhysics, Race, type Racer } from '../src/sim/race';
import { HOLD, Net } from '../src/learned/driver';
import { SEES_HEIST } from '../src/learned/heist';
import { correct, lookAround, pilotOf, SEES_ARENA, SEES_TEAMS, wanted } from '../src/learned/arena';

const DOES = 6;
const GAME = (process.env.GAME ?? 'infected') as Mode;
const SEES = GAME === 'heist' ? SEES_HEIST : GAME === 'infected' ? SEES_ARENA : SEES_TEAMS;
const [seed, races, each, long] = process.argv.slice(2, 6).map(Number);
const maps = process.argv[6].split(',') as MapId[];
/** What the points of the game are worth here, and what it costs to be caught, to fall into the lava, and to wreck the car. */
const PAYS = { point: 0.2, caught: 5, lava: 3, wreck: 1, hunt: 30, flee: 60, far: 60 };
/**
 * The same where two teams fight. `hill` is for each point that the team gets and the other one does not, and `held` for each second in the ring. `scored` goes to
 * whoever brings a flag home, and `mates` to the others of the team. The other team loses that. `way` is how much of the way is worth one point.
 */
const TEAM = { broke: 1, broken: 1.5, hill: 0.3, held: 0.15, taken: 2, scored: 8, mates: 3, sent: 2, way: 30 };
/** The same in a heist: for each point of the game, for each metre of the tanker, of its driver and of the others, for each bit of health that it loses, and for a round that is won. */
const HAUL = { point: 0.04, drove: 0.1, metre: 0.02, lost: 0.015, won: 5 };
const GAMMA = +(process.env.GAMMA ?? 0.993);
/** How often somebody has a stock car. */
const STOCK = 0.25;
const rand = rng(seed);
const normal = (): number => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
// Nobody learns anything while they wait.
Object.assign(OUTBREAK, { rest: 0.2, ready: 0.3 });
Object.assign(HEIST, { rest: 0.2, ready: 0.3 });
await initPhysics();

interface Pupil { r: Racer; last: number[]; own: number[]; a: number[] | null; /** For a team, what they have earned so far, and what is still ahead of them. */ sum: number; hope: number; points: number; sick: boolean; out: boolean; wrecked: boolean; near: number }
interface Match { race: Race; map: number; pupils: Pupil[]; hand: Racer[]; round: number }

/** How far the nearest one of the other side is. */
function nearest(race: Race, r: Racer): number {
  let least = PAYS.far;
  const g = race.infected!;
  for (const o of race.racers) if (g.sick(o) !== g.sick(r) && !g.out(o)) least = Math.min(least, Math.hypot(o.vehicle.pos.x - r.vehicle.pos.x, o.vehicle.pos.z - r.vehicle.pos.z));
  return least;
}
const hope = (sick: boolean, far: number): number => (sick ? -far / PAYS.hunt : far / PAYS.flee);

function open(k: number): Match {
  const race = new Race(trackOf(maps[k % maps.length]), [], Math.floor(rand() * 1e6), undefined, undefined, 'carnage', GAME);
  for (const r of race.racers) if (rand() < STOCK) race.equip(r.id, {});
  const ids = race.racers.map((r) => r.id);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  const side = rand() < 0.5 ? 0 : 1;
  const pupils = (race.teams ? ids.filter((id) => teamOf(id) === side) : race.crew ? ids.filter((id) => race.crew!.side[id] % 2 === side) : ids).slice(0, each).map((id): Pupil => ({ r: race.racers[id], last: Array(DOES).fill(0), own: Array(DOES).fill(0), a: null, sum: 0, hope: 0, points: 0, sick: false, out: false, wrecked: false, near: PAYS.far }));
  const of = new Map(pupils.map((p) => [p.r.id, p]));
  race.taught = (r) => {
    const p = of.get(r.id);
    if (!p) return false;
    pilotOf(race).drive(r);
    p.own = wanted(r);
    if (p.a && !race.rules!.held(r) && race.time > 0) {
      correct(r, p.own, p.a);
      // One press is enough.
      p.a[4] = p.a[5] = 0;
    }
    return true;
  };
  while (race.time < 0) race.step();
  const m = { race, map: k % maps.length, pupils, hand: race.racers.filter((r) => !of.has(r.id)), round: 1 };
  for (const p of pupils) settle(m, p);
  return m;
}
/** Takes down how things stand for somebody. */
function settle({ race }: Match, p: Pupil): void {
  const { teams, flags, hill } = race;
  const heist = heistOf(race);
  if (heist) {
    const t = heist.own(p.r);
    const drives = heist.isTanker(p.r);
    const tally = heist.tally[t.team];
    // The points of the driver for the way are paid by the metre instead.
    Object.assign(p, { points: drives ? p.points : heist.points[p.r.id], sick: drives, near: heist.far(t) * (drives ? HAUL.drove : HAUL.metre), hope: t.health, sum: tally.won * HAUL.won, wrecked: !!p.r.ragdoll });
    return;
  }
  if (teams) {
    const mine = teamOf(p.r.id);
    const l = teams.lives[p.r.id];
    const { x, z } = p.r.vehicle.pos;
    const out = l.out > 0;
    const { nav } = teams;
    let [sum, hope] = [l.broke * TEAM.broke, 0];
    if (hill) {
      sum += (teams.score[mine] - teams.score[1 - mine]) * TEAM.hill + hill.lives[p.r.id].held * TEAM.held;
      hope = -Math.min(150, nav.costAt(nav.to(hill.spot.x, hill.spot.z, true), x, z)) / TEAM.way;
    } else if (flags) {
      const own = flags.lives[p.r.id];
      sum += own.sent * TEAM.sent + own.scored * (TEAM.scored - TEAM.mates) + (teams.score[mine] - teams.score[1 - mine]) * TEAM.mates;
      // Whoever has the flag is closer to a point the shorter the way home is.
      if (flags.laden(p.r)) hope = TEAM.taken + 3 - Math.min(150, nav.costAt(nav.home(mine, -1, false), x, z)) / TEAM.way * 0.8;
    }
    Object.assign(p, { points: hill ? hill.score[mine] : teams.score[mine], out, sum, hope: out ? 0 : hope });
    return;
  }
  const q = race.infected!.patients[p.r.id];
  Object.assign(p, { points: pointsOf(q), sick: q.sick, out: q.out > 0, wrecked: !!p.r.ragdoll, near: nearest(race, p.r) });
}

const all = Array.from({ length: races }, (_, k) => open(k + seed));
const n = races * each;
const sees = new Float32Array(n * (long + 1) * SEES);
const does = new Float32Array(n * long * DOES);
const [odds, worth, ends] = [0, 0, 0].map(() => new Float32Array(n * long));
/** Points, seconds and falls into the lava: of those who practise and then of the others, for every map and then in all. */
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
        lookAround(m.race, p.r, p.own, p.last, see);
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
      const heist = heistOf(race);
      if (heist) {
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
          const end = fresh || p.sick !== was.sick;
          worth[j] = (p.points - was.points) * HAUL.point + (p.sum - was.sum) + (end ? 0 : Math.max(-1, Math.min(1.5, p.near - was.near)) - Math.max(0, was.hope - p.hope) * HAUL.lost) - (p.wrecked && !was.wrecked ? 0.5 : 0);
          ends[j] = end ? 1 : 0;
        });
        if (heist.over) { race.dispose(); all[k] = open(k + seed); }
        return;
      }
      if (race.teams) {
        const { teams } = race;
        const mine = teamOf(m.pupils[0].r.id);
        const before = [...teams.score];
        const fell = [0, 0];
        for (let h = 0; h < HOLD && !teams.over; h++) {
          race.events = [];
          race.step();
          for (const e of race.events) if (e.type === 'broke') fell[teamOf(e.id)]++;
        }
        for (const [row, team] of [[m.map, mine], [maps.length, mine], [maps.length + 1, 1 - mine]]) {
          sums[row * 3] += teams.score[team] - before[team]; sums[row * 3 + 1] += HOLD * DT; sums[row * 3 + 2] += fell[team];
        }
        m.pupils.forEach((p, i) => {
          const j = (k * each + i) * long + t;
          const was = { ...p };
          settle(m, p);
          const broken = p.out && !was.out;
          const end = broken || teams.over;
          worth[j] = p.sum - was.sum - (broken ? TEAM.broken : 0) + (was.out ? 0 : end ? -was.hope : GAMMA * p.hope - was.hope);
          ends[j] = end ? 1 : 0;
        });
        if (teams.over) { race.dispose(); all[k] = open(k + seed); }
        return;
      }
      const g = race.infected!;
      const before = m.hand.map((r) => pointsOf(g.patients[r.id]));
      const fell = new Set<number>();
      for (let h = 0; h < HOLD && !g.over; h++) {
        race.events = [];
        race.step();
        for (const e of race.events) if (e.type === 'broke') fell.add(e.id);
      }
      const fresh = g.over || g.round !== m.round;
      m.round = g.round;
      const count = (row: number, points: number, id: number): void => {
        sums[row * 3] += points; sums[row * 3 + 1] += HOLD * DT; if (fell.has(id)) sums[row * 3 + 2]++;
      };
      m.hand.forEach((r, i) => count(maps.length + 1, pointsOf(g.patients[r.id]) - before[i], r.id));
      m.pupils.forEach((p, i) => {
        const j = (k * each + i) * long + t;
        const was = { ...p };
        settle(m, p);
        const won = p.points - was.points;
        count(m.map, won, p.r.id); count(maps.length, won, p.r.id);
        const caught = !fresh && p.sick && !was.sick;
        const end = fresh || caught || (p.out && !was.out);
        worth[j] = won * PAYS.point - (caught ? PAYS.caught : 0) - (p.out && !was.out ? PAYS.lava : 0) - (p.wrecked && !was.wrecked ? PAYS.wreck : 0)
          // Hope for what comes next. It changes nothing about what is best, and only says sooner how it goes.
          + (end || was.out || p.out ? 0 : GAMMA * hope(p.sick, p.near) - hope(was.sick, was.near));
        ends[j] = end ? 1 : 0;
      });
      if (g.over) { race.dispose(); all[k] = open(k + seed); }
    });
  }
  for (const a of [sees, does, odds, worth, ends, sums]) write(a);
}
