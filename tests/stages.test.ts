import { beforeAll, describe, expect, test, vi } from 'vitest';
import { CAST } from '../src/sim/cast';
import { ALL_IDS, MAP_IDS, mapsFor, modesOf, trackOf } from '../src/sim/maps';
import { CREST } from '../src/sim/maps/vargasen';
import { buildProps, shapeOf } from '../src/sim/props';
import { initPhysics, LAPS, Race } from '../src/sim/race';
import { WATER_Y } from '../src/sim/track';
import { KINDS } from './leap';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });
beforeAll(() => initPhysics());

const STAGES = ['turini', 'vargasen', 'dunesea'] as const;

test('the rally stages are for a rally alone, and nobody else is sent there', () => {
  for (const id of STAGES) {
    expect(mapsFor('rally')).toContain(id);
    expect(modesOf(id)).toEqual([]);
    expect(ALL_IDS).toContain(id);
    expect(MAP_IDS).not.toContain(id);
  }
});

describe.each(STAGES)('%s', (id) => {
  const track = trackOf(id);
  const samples = track.routes.flatMap((r) => r.samples);

  test('is one road of a few kilometres that stays above the water', () => {
    expect(track.routes.map((r) => r.name)).toEqual(['stage', 'finish']);
    expect(track.net!.finish).toBeGreaterThan(4000);
    expect(track.net!.finish).toBeLessThan(6500);
    expect(track.heights.reduce((a, b) => Math.min(a, b))).toBeGreaterThan(WATER_Y + 1);
    for (const p of samples) {
      expect(Math.abs(p.x) + p.half + 40, `${p.d}`).toBeLessThan(track.world.halfX);
      expect(Math.abs(p.z) + p.half + 40, `${p.d}`).toBeLessThan(track.world.halfZ);
    }
  });

  test('has nothing solid on its road', () => {
    const props = buildProps(track).filter((p) => shapeOf(track, p.kind).solid !== 'no');
    for (const p of props) expect(track.edgeAt(p.x, p.z), `${p.kind} at ${p.x.toFixed()}, ${p.z.toFixed()}`).toBeGreaterThan(0.5);
  });

  test.each(KINDS)('takes a %s to the finish in two to four minutes, with nothing broken', (kind) => {
    const who = CAST.findIndex((c) => c.kind === kind);
    const race = new Race(track, [], 1, LAPS, undefined, 'carnage', 'rally', undefined, undefined, { who, fit: {}, seed: 1, time: 0 });
    race.harm = true;
    const [r] = race.racers;
    let air = 0;
    const bad: string[] = [];
    while (r.finishedAt === null && race.time < 260) {
      race.events = [];
      race.step();
      bad.push(...race.events.filter((e) => ['reset', 'thrown', 'wheel'].includes(e.type)).map((e) => `${e.type} at ${r.s.toFixed()}`));
      if (id === 'vargasen' && Math.abs(r.s - CREST - 30) < 60 && !r.vehicle.grounded) air++;
    }
    race.dispose();
    expect(bad).toEqual([]);
    expect(r.finishedAt).toBeGreaterThan(120);
    expect(r.finishedAt).toBeLessThan(240);
    // Everybody leaves the ground on Colin's Crest.
    if (id === 'vargasen') expect(air / 60).toBeGreaterThan(0.7);
  });
});
