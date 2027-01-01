/** With a fifth word it tries things out as it does in practice, instead of doing what it thinks is best. */
/** Runs whole races of three laps with one car in them, as the game has them, and says how long they take. `node lap.mjs <brain.json | bot | botnew> [races] [out.json]` */
import './real';
import { readFileSync, writeFileSync } from 'node:fs';
import { trackOf } from '../src/sim/maps';
import { rng } from '../src/sim/noise';
import { DT, initPhysics, Race } from '../src/sim/race';
import { act, HOLD, look, Net, SEES } from '../src/learned/driver';

const [who, many = '3', to, only, tries] = process.argv.slice(2);
await initPhysics();
const track = trackOf('canyon');
const names = track.branches.map((b) => b.name);
export type Path = number[][];

function drive(seed: number, picks: number[] | null, keep = false) {
  const bot = who.startsWith('bot');
  const race = new Race(track, ['buggy'], seed, 3, 1);
  const r = race.racers[0];
  for (const k of (process.env.WITHOUT ?? '').split(',').filter(Boolean)) Object.assign(race, { [k]: null });
  if (bot && who === 'bot') r.bot = true;
  // The same way of driving as a bot, but at the wheel of a car as people have it.
  const ways = (race as unknown as { bots: { pickBranches(r: unknown): void; drive(r: unknown): void } }).bots;
  if (!bot) {
    ways.pickBranches = () => { r.branchPick = [...picks!]; };
    ways.pickBranches(r);
  }
  const net = bot ? null : new Net(JSON.parse(readFileSync(who, 'utf8')));
  const dice = rng(seed);
  if (seed > 1) {
    // Alone it would do the same lap every time, so it starts a little further to one side.
    const { pos } = r.vehicle;
    const [d, { x: fx, z: fz }] = [(dice() - 0.5) * 5, r.vehicle.fwd];
    r.vehicle.body.setTranslation({ x: pos.x - fz * d, y: pos.y, z: pos.z + fx * d }, true);
  }
  const see = new Float32Array(SEES);
  let last = [0, 0, 0, 0, 0, 0];
  const laps: number[] = [];
  const falls: { t: number; s: number; how: string }[] = [];
  const path: Path = [];
  let [lap, k] = [0, 0];
  // How long all of it was beside the road, how far beside at most and where, how far it drove, and the biggest leap along the lap.
  let [beside, wide, at, drove, leap, was] = [0, 0, 0, 0, 0, r.progress];
  while (r.finishedAt === null && race.time < (to ? 420 : 300)) {
    if (race.time + DT >= 0) {
      if (net && k % HOLD === 0) {
        look(race, r, last, see);
        const a = net.run(see);
        const off = (d: number): number => (tries ? Math.sqrt(-2 * Math.log(1 - dice())) * Math.cos(2 * Math.PI * dice()) * net.spread[d] : 0);
        const on = (d: number): number => ((tries ? dice() < 1 / (1 + Math.exp(-a[d])) : a[d] > 0) ? 1 : 0);
        last = [Math.max(-1, Math.min(1, a[0] + off(0))), Math.max(-1, Math.min(1, a[1] + off(1))), on(2), on(3), on(4), 0];
      }
      if (net) act(r, last);
      else if (who === 'botnew') ways.drive(r);
      k++;
    }
    race.events = [];
    race.step();
    for (const e of race.events) if (e.type === 'thrown' || e.type === 'reset') falls.push({ t: +race.time.toFixed(1), s: Math.round(r.s), how: e.type });
    if (race.time > 0) {
      if (r.offTrack > 0) beside += DT;
      if (r.offTrack > wide) [wide, at] = [r.offTrack, r.s];
      drove += Math.abs(r.vehicle.speed) * DT;
      if (!race.events.some((e) => e.type === 'reset')) leap = Math.max(leap, r.progress - was);
      was = r.progress;
    }
    if (process.env.SAY && race.time > +process.env.SAY && race.time < +process.env.SAY + 14 && k % 20 === 0) console.log(race.time.toFixed(1), r.route.name, r.s.toFixed(0), 'off', r.offTrack.toFixed(1), 'v', r.vehicle.speed.toFixed(1), 'wait', r.wait.toFixed(1), 'did', last.map((x) => x.toFixed(2)).join(' '), 'up', r.vehicle.up.y.toFixed(2), 'lost', r.vehicle.lost, 'y', r.vehicle.pos.y.toFixed(1));
    if (keep && race.time >= 0 && k % 6 === 0) {
      const { pos, rot } = r.vehicle;
      path.push([race.time, pos.x, pos.y, pos.z, rot.x, rot.y, rot.z, rot.w, r.vehicle.speed].map((x) => +x.toFixed(3)));
    }
    if (Math.floor(r.progress / track.length) > lap) laps.push(+(race.time - laps.reduce((a, b) => a + b, 0)).toFixed(1)), lap++;
  }
  const out = { seed, picks: picks ? names.filter((_, i) => picks[i]).join('+') || 'main road' : 'its own', time: r.finishedAt === null ? null : +r.finishedAt.toFixed(1), metres: Math.round(r.progress), laps, falls, path, line: `beside the road ${beside.toFixed(1)} s, at most ${wide.toFixed(1)} m at ${Math.round(at)}, drove ${Math.round(drove)} m, leap ${leap.toFixed(0)} m` };
  race.dispose();
  return out;
}

const plans: (number[] | null)[] = who.startsWith('bot') ? [null] : [[0, 0, 0, 0], [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [1, 1, 0, 0], [1, 0, 1, 0]].filter((_, i) => only === undefined || +only === i);
let best: ReturnType<typeof drive> | null = null;
for (const picks of plans) for (let seed = 1; seed <= +many; seed++) {
  const m = drive(seed, picks, !!to);
  console.log(`${m.picks.padEnd(24)} seed ${seed}  ${m.time ?? `not there, ${m.metres} m`}  laps ${m.laps.join(' ')}  falls ${m.falls.filter((f) => f.how === 'reset').map((f) => f.s).join(' ') || 'none'}  ${m.line}`);
  if (!best || (m.time ?? 1e9 - m.metres) < (best.time ?? 1e9 - best.metres)) best = m;
}
if (to) writeFileSync(to, JSON.stringify(best));
