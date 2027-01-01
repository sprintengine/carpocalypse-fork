/**
 * Finds the ghosts: lets bots race alone on a map, as that game has it, and keeps the fastest race.
 * `game` stands for the nets that the bots of a race have, and `bots` for those without any. `node ghosts.mjs <map> <game | brain.json> [seeds] [who,who] [out]` tries these characters, or all of them. With `FITS=all` each of them also tries other add-ons, and with `FIT={...}` only these.
 * `TRIES=60` then changes the way of the best race that often, one turn-off at a time, and keeps what is faster. Which roads somebody takes makes more of a difference than anything else.
 * With `out`, which is `src/ghosts`, it writes the best race down there, unless the one that is there is faster.
 */
import './real';
import { REAL_GAMES } from '../src/sim/real';
import { readFileSync, writeFileSync } from 'node:fs';
import { ADDONS_OF, type Fit } from '../src/sim/addons';
import { CAST } from '../src/sim/cast';
import { EVERY, writeGhost, type Haunt, type Trace } from '../src/sim/ghost';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, LAPS, Race, type Racer } from '../src/sim/race';
import type { Net } from '../src/learned/driver';
import { unpack } from '../src/learned/unpack';
import { alwaysChained, KINDS, type VehicleKind } from '../src/sim/vehicle';
import { learned } from '../src/learned/pilots';
import { isRallyCar, type RallyCar } from '../src/sim/rallycars';
import { rng } from '../src/sim/noise';
import { netsFrom } from './nets';

/** The rally car that they all drive, or their own vehicle without one: `CAR=tempest`. */
const car = process.env.CAR as RallyCar | undefined;
if (car && !isRallyCar(car)) throw new Error(`there is no rally car ${car}`);
const [map, brains, many = '3', only = '', out] = process.argv.slice(2);
await initPhysics();
const track = trackOf(map as MapId);
/** Which nets and add-ons go with the cars that a rally has now. */
const CARS = REAL_GAMES.has('rally') ? '-real' : '';
const binOf = (kind: string): Net => { const b = readFileSync(`src/learned/brains/${map}-${kind}${CARS}.bin`); return unpack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const own = new Map(brains === 'game' ? KINDS.map((k) => [k, binOf(k)]) : []);
const net = brains === 'game' ? (r: Racer): Net => own.get(r.vehicle.kind)! : brains === 'bots' ? null! : netsFrom(brains);
const outfits = (JSON.parse(readFileSync(`src/learned/brains/outfits${CARS}.json`, 'utf8'))[map] ?? {}) as Record<string, Fit>;
/** It rolls on for so many seconds behind the finish. */
const ROLLS = 3;

/** Which roads they take: for every lap, what `branchPick` says. */
type Ways = number[][];
const rand = rng(+(process.env.LOT ?? 1));
/** A way that nobody has tried yet, or `from` with one other turn-off in one lap, or in all of them. */
function other(from: Ways): Ways {
  const { net, branches } = track;
  const all = net ? Object.keys(net.places).map((name) => net.ways.filter((w) => w.from === name).length) : branches.map((b) => (b.start ? 1 : 2));
  const free = all.flatMap((n, i) => (n > 1 ? [i] : []));
  const i = free[Math.floor(rand() * free.length)];
  const to = Math.floor(rand() * all[i]);
  const lap = rand() < 0.4 ? -1 : Math.floor(rand() * from.length);
  // Nobody can take two branches that lie beside each other.
  return from.map((picks, l) => (lap >= 0 && l !== lap ? picks : picks.map((p, k) => (k === i ? to : !net && to && branches[i].s0 < branches[k].s1 && branches[k].s0 < branches[i].s1 ? 0 : p))));
}

/** One race. It is null when they had an accident, because a ghost that crashes is no fun to chase, or when it is slower than `most`. */
function drive(who: number, fit: Fit, seed: number, most: number, ways?: Ways): { time: number; lines: Trace[]; ways: Ways } | null {
  const race = new Race(track, [], seed, LAPS, undefined, 'carnage', 'rally', undefined, undefined, { who, fit, seed, time: 0, car });
  // A ghost has no cliff to fly off.
  race.falls = false;
  // As in the game, a crash hurts the engine and the axles.
  race.harm = true;
  if (brains !== 'bots') learned(race, net);
  const [r] = race.racers;
  const { bots } = race as unknown as { bots: { pickBranches(r: Racer): void } };
  const usual = bots.pickBranches.bind(bots);
  const took: Ways = [(r.branchPick = ways ? [...ways[0]] : r.branchPick)];
  bots.pickBranches = () => {
    if (ways) r.branchPick = [...(ways[took.length] ?? ways[0])];
    else usual(r);
    took.push([...r.branchPick]);
  };
  const lines: Trace[] = [];
  let [k, bad] = [0, false];
  while (!bad && race.time < (r.finishedAt ?? most) + (r.finishedAt === null ? 0 : ROLLS)) {
    race.events = [];
    race.step();
    if (race.time < -1e-6) continue;
    bad = race.events.some((e) => e.type === 'reset' || e.type === 'thrown');
    if (k++ % EVERY === 0) {
      const { pos, rot, lit, nitro } = r.vehicle;
      const { steer, throttle, brake, handbrake } = r.controls;
      lines.push({ pos: { ...pos }, rot: { ...rot }, steer, throttle, brake, handbrake, boost: lit || nitro > 0, progress: r.progress });
    }
  }
  const time = r.finishedAt;
  race.dispose();
  return bad || time === null ? null : { time, lines, ways: took };
}

/** Other sets of add-ons that could suit somebody who races alone. */
const sets = (own: Fit, kind: VehicleKind): Fit[] => (process.env.FIT ? [JSON.parse(process.env.FIT) as Fit] : process.env.FITS !== 'all' ? [own] : [undefined, ...ADDONS_OF.tyres].flatMap((tyres) => [undefined, 'tank' as const, 'daredevil' as const, 'redline' as const].map((engine) => ({ tyres, engine })))).filter((f) => !alwaysChained(kind) || !f.tyres);
let best: (Haunt & { lines: Trace[]; ways: Ways }) | null = null;
const whom = only ? only.split(',').map(Number) : CAST.map((_, i) => i);
for (const who of whom) {
  let top: { time: number; fit: Fit; seed: number } | null = null;
  let [ok, tries] = [0, 0];
  for (const fit of car ? [{}] : sets(outfits[who] ?? {}, CAST[who].kind)) for (let seed = 1; seed <= +many; seed++) {
    tries++;
    const got = drive(who, fit, seed, 420);
    if (!got) continue;
    ok++;
    if (!top || got.time < top.time) top = { time: got.time, fit, seed };
    if (!best || got.time < best.time) best = { who, fit, ...(car && { car }), seed, time: got.time, lines: got.lines, ways: got.ways };
  }
  console.log(JSON.stringify({ map, who, kind: car ?? CAST[who].kind, best: top && +top.time.toFixed(2), fit: top?.fit, seed: top?.seed, clean: `${ok}/${tries}` }));
}
for (let i = 0; best && i < +(process.env.TRIES ?? 0); i++) {
  // Two changes at once now and then get it out of a dead end.
  const ways = i % 3 ? other(best.ways) : other(other(best.ways));
  const got = drive(best.who, best.fit, best.seed, best.time, ways);
  if (!got || got.time >= best.time) continue;
  best = { ...best, ...got };
  console.log(`${i}: ${got.time.toFixed(2)} by ${JSON.stringify(got.ways)}`);
}
if (best && out) {
  const file = `${out}/laps.json`;
  const all = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Haunt>;
  const { lines, ways: _, ...lap } = best;
  if (all[map] && all[map].time <= lap.time) console.log(`the one from before is faster: ${all[map].time}`);
  else {
    all[map] = lap;
    writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
    writeFileSync(`${out}/${map}.bin`, Buffer.from(writeGhost(lines)));
    console.log(`${map} now has a ghost of ${lap.time.toFixed(2)} s`);
  }
}
