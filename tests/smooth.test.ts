import { beforeAll, describe, expect, test, vi } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import type { Route, Track } from '../src/sim/track';
import { KINDS, start } from './leap';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });
beforeAll(() => initPhysics());

/**
 * How suddenly the ground turns upwards at the worst place of a road, as the change of its slope for each metre. A car at speed is
 * thrown up or hits its nose there. The top of a hill does no harm. Places beside a gap or a bridge are left out.
 */
function worst(track: Track, { name, samples }: Route): { turn: number; where: string } {
  let out = { turn: 0, where: '' };
  samples.forEach((p, i) => {
    if (samples.slice(Math.max(0, i - 3), i + 4).some((q) => !q.solid || q.deck)) return;
    for (const lane of [-0.7, -0.35, 0, 0.35, 0.7]) {
      const at = (m: number): number => track.heightAt(p.x - p.tz * lane * p.half + p.tx * m, p.z + p.tx * lane * p.half + p.tz * m);
      const turn = (at(3) - 2 * at(0) + at(-3)) / 9;
      if (turn > out.turn) out = { turn, where: `${name} at ${p.d.toFixed()} m` };
    }
  });
  return out;
}

test.each(['canyon', 'cauldron', 'snowpark', 'stormcoast', 'carnival', 'runaway', 'jungle', 'scrapyard', 'gulch', 'frost', 'ember'] as const)('no road of %s has a sudden step in it', (id) => {
  const track = trackOf(id);
  for (const route of track.routes) {
    const { turn, where } = worst(track, route);
    expect(turn, where).toBeLessThan(0.11);
  }
});

describe('the jumps of the canyon', () => {
  // A person's car falls faster than that of a bot, and a slow one falls short of the landing.
  test.each(KINDS.flatMap((kind) => ['cliff-drop', 'pillar'].map((name) => [kind, name] as const)))('do no harm to a %s that drives over the edge of %s too slowly', (kind, name) => {
    const track = trackOf('canyon');
    const route = track.routes.find((r) => r.name === name)!;
    const gap = route.samples.findIndex((p) => !p.solid);
    const land = route.samples.find((p, i) => i > gap && p.solid)!;
    for (const speed of [9, 14, 20]) {
      const race = new Race(track, [kind], 1, 1, 1);
      const me = start(race, route, route.samples[gap - 3].d, speed);
      const { vehicle: v } = me;
      const past = (): number => (v.pos.x - land.x) * land.tx + (v.pos.z - land.z) * land.tz;
      for (let i = 0; i < 480 && past() < 5; i++) {
        me.controls.throttle = 1;
        race.step();
      }
      expect(past(), `${speed} m/s`).toBeGreaterThanOrEqual(5);
      expect(race.events.filter((e) => e.type === 'wheel' || e.type === 'thrown' || e.type === 'reset'), `${speed} m/s`).toEqual([]);
      race.dispose();
    }
  });
});

test('the high roads of the gulch have a slope beside them that people can drive up', () => {
  const track = trackOf('gulch');
  let seen = 0;
  for (const { name, samples } of track.routes) {
    for (const p of samples) {
      // On top of the high road, away from its hole.
      if (Math.abs(p.x) < 50 || Math.abs(p.x) > 115 || track.heightAt(p.x, p.z) < track.heightAt(0, 30) + 7) continue;
      seen++;
      const to = -Math.sign(p.z);
      for (let m = 0; m < 40; m += 2) {
        const rise = (track.heightAt(p.x, p.z + to * m) - track.heightAt(p.x, p.z + to * (m + 2))) / 2;
        expect(rise, `${name} at ${p.x.toFixed()}, ${(p.z + to * m).toFixed()}`).toBeLessThan(1);
      }
    }
  }
  expect(seen).toBeGreaterThan(60);
});
