/**
 * Is a race fair to people? Puts a learned bot in the seat of a person, one in each vehicle, against the usual field: `node seat.mjs <brains> <map> <races> <seed>`.
 * The game treats those five as people in every way. They wear nothing, or with `WEAR=1` what the bot of that vehicle wears on this map. `TWEAK` tries other numbers, as in `outfits.ts`.
 * With `REC=file` it writes down where everybody was in the last race.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { CAST } from '../src/sim/cast';
import { trackOf, type MapId } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import { KINDS, RACING, RACING_CHOPPER, type VehicleKind } from '../src/sim/vehicle';
import { learned } from '../src/learned/pilots';
import { netsFrom } from './nets';

const [brains, map, many, first] = process.argv.slice(2);
for (const [kind, more] of Object.entries(JSON.parse(process.env.TWEAK ?? '{}') as Record<string, object>)) {
  Object.assign(RACING[kind as VehicleKind], more);
  if (kind === 'bike') Object.assign(RACING_CHOPPER, more);
}
const fits = JSON.parse(readFileSync('src/learned/brains/outfits.json', 'utf8'))[map];
await initPhysics();
const net = netsFrom(brains);
for (let seed = +first; seed < +first + +many; seed++) {
  const people = KINDS.map((_, i) => KINDS[(i + seed) % KINDS.length]);
  const race = new Race(trackOf(map as MapId), people, seed, 3);
  /** Whose temper the one in the seat has. It is another one of the four in every race. */
  const minds = people.map((kind) => CAST.filter((c) => c.kind === kind)[seed % 4]);
  for (const r of race.racers) {
    if (r.mind) race.equip(r.id, fits[CAST.indexOf(r.mind)]);
    else race.equip(r.id, process.env.WEAR === '1' ? fits[CAST.indexOf(minds[r.id])] : {});
  }
  learned(race, net);
  const S = race.racers.map(() => ({ falls: 0, lit: 0, n: 0, speed: 0 }));
  const paths: number[][][] = race.racers.map(() => []);
  /** For how long each of them has stood still. */
  const still = people.map(() => 0);
  let k = 0;
  while (race.racers.some((r) => r.finishedAt === null) && race.time < 450) {
    if (race.time >= 0) for (const r of race.racers.slice(0, people.length)) if (r.finishedAt === null) {
      // The net asks for a temper, which nobody else in the game does of a person.
      r.mind = minds[r.id];
      race.taught!(r);
      r.mind = null;
      // The game puts back a bot that gets no further, and a person has a key for that. They press it when a bot would be put back.
      still[r.id] = Math.abs(r.vehicle.speed) < 1.5 && !r.ragdoll && !r.wait && race.time > 2 ? still[r.id] + DT : 0;
      if (!r.ragdoll && !r.wait && (still[r.id] > 2.4 || race.time - Math.max(0, r.farAt) > 9)) {
        still[r.id] = 0;
        r.farAt = race.time;
        race.reset(r);
      }
    }
    race.events = [];
    race.step();
    if (race.time < 0) continue;
    for (const e of race.events) if (e.type === 'reset') S[e.id].falls++;
    for (const r of race.racers) if (r.finishedAt === null) { const s = S[r.id]; s.n++; s.lit += +r.vehicle.lit; s.speed += r.vehicle.speed * 3.6; }
    if (process.env.REC && k++ % 10 === 0) race.racers.forEach((r, i) => {
      if (r.finishedAt !== null && race.time > r.finishedAt + 2) return;
      const { pos, rot, lit, speed } = r.vehicle;
      paths[i].push([+race.time.toFixed(2), +pos.x.toFixed(1), +pos.y.toFixed(2), +pos.z.toFixed(1), ...[rot.x, rot.y, rot.z, rot.w].map((x) => +x.toFixed(3)), Math.round(speed * 3.6), +lit, r.place]);
    });
  }
  race.racers.forEach((r, i) => console.log(JSON.stringify({ map, seed, person: i < people.length, kind: r.vehicle.kind, time: +(r.finishedAt ?? 450).toFixed(1), place: r.place, falls: S[i].falls, lit: +(S[i].lit / S[i].n).toFixed(3), speed: +(S[i].speed / S[i].n).toFixed(1) })));
  if (process.env.REC) writeFileSync(process.env.REC, JSON.stringify(race.racers.map((r, i) => ({ name: r.mind?.name ?? '', person: i < people.length, kind: r.vehicle.kind, finish: r.finishedAt, place: r.place, path: paths[i] }))));
  race.dispose();
}
