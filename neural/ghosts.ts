/**
 * Finds the ghosts: lets bots race alone on a map, as that game has it, and keeps the fastest race.
 * `game` stands for the nets that the bots of a race have. `node ghosts.mjs <map> <game | brain.json> [seeds] [who,who] [out]` tries these characters, or all of them. With `FITS=all` each of them also tries other add-ons, and with `FIT={...}` only these.
 * With `out`, which is `src/ghosts`, it writes the best race down there, unless the one that is there is faster.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { ADDONS_OF, type Fit } from '../src/sim/addons';
import { CAST } from '../src/sim/cast';
import { EVERY, writeGhost, type Haunt, type Trace } from '../src/sim/ghost';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, LAPS, Race, type Racer } from '../src/sim/race';
import type { Net } from '../src/learned/driver';
import { unpack } from '../src/learned/unpack';
import { KINDS } from '../src/sim/vehicle';
import { learned } from '../src/learned/pilots';
import { netsFrom } from './nets';

const [map, brains, many = '3', only = '', out] = process.argv.slice(2);
await initPhysics();
const track = trackOf(map as MapId);
const binOf = (kind: string): Net => { const b = readFileSync(`src/learned/brains/${map}-${kind}.bin`); return unpack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const own = new Map(brains === 'game' ? KINDS.map((k) => [k, binOf(k)]) : []);
const net = brains === 'game' ? (r: Racer): Net => own.get(r.vehicle.kind)! : netsFrom(brains);
const outfits = JSON.parse(readFileSync('src/learned/brains/outfits.json', 'utf8'))[map] as Record<string, Fit>;
/** It rolls on for so many seconds behind the finish. */
const ROLLS = 3;

/** One race. It is null when they had an accident, because a ghost that crashes is no fun to chase, or when it is slower than `most`. */
function drive(who: number, fit: Fit, seed: number, most: number): { time: number; lines: Trace[] } | null {
  const race = new Race(track, [], seed, LAPS, undefined, 'carnage', 'rally', undefined, undefined, { who, fit, seed, time: 0 });
  // As in the game, a crash hurts the engine and the axles.
  race.harm = true;
  learned(race, net);
  const [r] = race.racers;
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
  return bad || time === null ? null : { time, lines };
}

/** Other sets of add-ons that could suit somebody who races alone. */
const sets = (own: Fit): Fit[] => (process.env.FIT ? [JSON.parse(process.env.FIT) as Fit] : process.env.FITS !== 'all' ? [own] : [undefined, ...ADDONS_OF.tyres].flatMap((tyres) => [undefined, 'tank' as const, 'daredevil' as const, 'redline' as const].map((engine) => ({ tyres, engine }))));
let best: (Haunt & { lines: Trace[] }) | null = null;
const whom = only ? only.split(',').map(Number) : CAST.map((_, i) => i);
for (const who of whom) {
  let top: { time: number; fit: Fit; seed: number } | null = null;
  let [ok, tries] = [0, 0];
  for (const fit of sets(outfits[who] ?? {})) for (let seed = 1; seed <= +many; seed++) {
    tries++;
    const got = drive(who, fit, seed, 420);
    if (!got) continue;
    ok++;
    if (!top || got.time < top.time) top = { time: got.time, fit, seed };
    if (!best || got.time < best.time) best = { who, fit, seed, time: got.time, lines: got.lines };
  }
  console.log(JSON.stringify({ map, who, kind: CAST[who].kind, best: top && +top.time.toFixed(2), fit: top?.fit, seed: top?.seed, clean: `${ok}/${tries}` }));
}
if (best && out) {
  const file = `${out}/laps.json`;
  const all = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Haunt>;
  const { lines, ...lap } = best;
  if (all[map] && all[map].time <= lap.time) console.log(`the one from before is faster: ${all[map].time}`);
  else {
    all[map] = lap;
    writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
    writeFileSync(`${out}/${map}.bin`, Buffer.from(writeGhost(lines)));
    console.log(`${map} now has a ghost of ${lap.time.toFixed(2)} s`);
  }
}
