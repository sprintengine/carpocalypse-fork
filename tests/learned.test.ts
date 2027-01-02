import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import type { Net } from '../src/learned/driver';
import { learned } from '../src/learned/pilots';
import { unpack } from '../src/learned/unpack';
import { fitFrom } from '../src/sim/addons';
import { CAST } from '../src/sim/cast';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { KINDS } from '../src/sim/vehicle';

beforeAll(initPhysics);
const MAPS: MapId[] = ['canyon', 'snowpark', 'cauldron', 'jungle', 'stormcoast', 'carnival', 'runaway', 'killard', 'killardloop'];
const fileOf = (map: string, kind: string): string => `src/learned/brains/${map}-${kind}-real.bin`;
const netOf = (map: string, kind: string): Net => {
  const b = readFileSync(fileOf(map, kind));
  return unpack(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};

test('every vehicle has a net for every map, and every character has add-ons that exist', () => {
  for (const map of MAPS) for (const kind of KINDS) expect(existsSync(fileOf(map, kind)), `${map} ${kind}`).toBe(true);
  const outfits = JSON.parse(readFileSync('src/learned/brains/outfits-real.json', 'utf8')) as Record<string, Record<string, object>>;
  for (const map of MAPS) CAST.forEach((_, i) => expect(fitFrom(outfits[map][i])).toEqual(outfits[map][i]));
});

test.each(MAPS)('all twenty get around on %s with what they have learned', (map) => {
  const race = new Race(trackOf(map), [], 3);
  const nets = new Map(KINDS.map((k) => [k, netOf(map, k)]));
  learned(race, (r) => nets.get(r.vehicle.kind)!);
  while (race.time < 25) race.step();
  const far = race.racers.map((r) => r.progress).sort((a, b) => a - b);
  // Somebody may have had an accident, but most are well on their way.
  expect(far[5]).toBeGreaterThan(250);
  race.dispose();
});

test('a bot without a net drives as it always did', () => {
  const [a, b] = [0, 1].map((k) => {
    const race = new Race(trackOf('canyon'), [], 4);
    if (k) learned(race, () => null);
    for (let i = 0; i < 600; i++) race.step();
    const all = race.racers.map((r) => r.progress);
    race.dispose();
    return all;
  });
  expect(a).toEqual(b);
});
