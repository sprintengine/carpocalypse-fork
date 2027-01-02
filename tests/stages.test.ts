import { beforeAll, describe, expect, test, vi } from 'vitest';
import { ALL_IDS, MAP_IDS, mapsFor, modesOf, trackOf } from '../src/sim/maps';
import { CREST } from '../src/sim/maps/vargasen';
import { buildProps, shapeOf } from '../src/sim/props';
import { initPhysics, LAPS, Race } from '../src/sim/race';
import { notesOf } from '../src/sim/notes';
import { RALLY_CARS } from '../src/sim/rallycars';
import { PAR } from '../src/sim/season';
import { WATER_Y } from '../src/sim/track';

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
    // Only the cliff behind the finish goes deeper.
    expect(track.before(() => track.heights.reduce((a, b) => Math.min(a, b)))).toBeGreaterThan(WATER_Y + 1);
    for (const p of samples) {
      expect(Math.abs(p.x) + p.half + 40, `${p.d}`).toBeLessThan(track.world.halfX);
      expect(Math.abs(p.z) + p.half + 40, `${p.d}`).toBeLessThan(track.world.halfZ);
    }
  });

  test('has nothing solid on its road', () => {
    const props = buildProps(track).filter((p) => shapeOf(track, p.kind).solid !== 'no');
    for (const p of props) expect(track.edgeAt(p.x, p.z), `${p.kind} at ${p.x.toFixed()}, ${p.z.toFixed()}`).toBeGreaterThan(0.5);
  });

  test('is full of bends, and has grounds that hold very differently', () => {
    const notes = notesOf(track).filter((n) => n.side);
    expect(notes.length).toBeGreaterThan(40);
    expect(notes.some((n) => n.slick)).toBe(true);
    // Nowhere do people go straight on for long.
    notes.slice(1).forEach((n, i) => expect(n.from - notes[i].to, `${n.from}`).toBeLessThan(320));
    const grips = track.main.samples.map((p) => track.tyresAt(p.x, p.y, p.z).grip);
    expect(Math.max(...grips) / Math.min(...grips)).toBeGreaterThan(1.8);
  });

  test('is worse beside the road than on it', () => {
    let [on, off] = [0, 0];
    for (const p of track.main.samples) for (const side of [-1, 1]) {
      const [x, z] = [p.x + side * p.tz * (p.half + 6), p.z - side * p.tx * (p.half + 6)];
      if (track.edgeAt(x, z) < 5) continue;
      on += track.tyresAt(p.x, p.y, p.z).top;
      off += track.tyresAt(x, track.heightAt(x, z), z).top;
    }
    expect(off / on).toBeLessThan(0.8);
  });

  test('is no road for somebody who never lifts', () => {
    const race = new Race(track, ['jeep'], 1, LAPS, undefined, 'carnage', 'rally', undefined, [{ car: 'tempest' }]);
    const [r] = race.racers;
    const v = r.vehicle;
    let resets = 0;
    while (r.finishedAt === null && race.time < PAR[id]!.at(-1)! * 1.2) {
      race.events = [];
      const at = track.sampleAt(track.main, Math.min(track.main.s1, r.s + 7 + v.speed * 0.45));
      const off = Math.atan2(at.x - v.pos.x, at.z - v.pos.z) - Math.atan2(v.fwd.x, v.fwd.z);
      Object.assign(r.controls, { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, -Math.atan2(Math.sin(off), Math.cos(off)) * 3.2)) });
      race.step();
      resets += race.events.filter((e) => e.type === 'reset').length;
    }
    race.dispose();
    expect(r.finishedAt).toBeNull();
    expect(resets).toBeGreaterThan(2);
  });

  test.each(RALLY_CARS)('takes a %s to the finish in about three to four and a half minutes, with nothing broken', (car) => {
    const race = new Race(track, [], 1, LAPS, undefined, 'carnage', 'rally', undefined, undefined, { who: 0, car, fit: {}, seed: 1, time: 0 });
    race.harm = true;
    const [r] = race.racers;
    let air = 0;
    const bad: string[] = [];
    while (r.finishedAt === null && race.time < 340) {
      race.events = [];
      race.step();
      bad.push(...race.events.filter((e) => ['reset', 'thrown', 'wheel'].includes(e.type)).map((e) => `${e.type} at ${r.s.toFixed()}`));
      if (id === 'vargasen' && Math.abs(r.s - CREST - 30) < 60 && !r.vehicle.grounded) air++;
    }
    race.dispose();
    expect(bad).toEqual([]);
    expect(r.finishedAt).toBeGreaterThan(170);
    expect(r.finishedAt).toBeLessThan(270);
    // Everybody leaves the ground on Colin's Crest.
    if (id === 'vargasen') expect(air / 60).toBeGreaterThan(0.7);
  });
});
