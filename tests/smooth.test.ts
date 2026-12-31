import { beforeAll, describe, expect, test, vi } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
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

test.each(['canyon', 'cauldron', 'snowpark', 'stormcoast', 'carnival', 'runaway', 'jungle', 'scrapyard', 'gulch', 'frost', 'ember', 'turini', 'vargasen', 'dunesea'] as const)('no road of %s has a sudden step in it', (id) => {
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

describe.each(['frost', 'ember', 'gulch'] as const)('the ramps on the open ground of %s', (id) => {
  const track = trackOf(id);
  const arena = track.map.arena!;
  // Each ramp is there twice. One of them leads over the wall of a fort, so it has a wall in its way.
  const ramps = arena.ramps.filter((_, i) => i % 2 === 0);
  const open = ramps.filter((r) => !arena.bases.some((b) => Math.hypot(b.x - r.x - Math.cos(r.yaw) * r.long, b.z - r.z + Math.sin(r.yaw) * r.long) < 40));

  test('have even ground without anything on it before them and where people land', () => {
    expect(open).toHaveLength(ramps.length - 1);
    for (const r of open) {
      const [dx, dz] = [Math.cos(r.yaw), -Math.sin(r.yaw)];
      const at = (along: number, side: number): [number, number] => [r.x + dx * along - dz * side, r.z + dz * along + dx * side];
      for (let m = -15; m <= r.long + 40; m++) for (const lane of [-0.8, -0.4, 0, 0.4, 0.8]) {
        const [x, z] = at(m, lane * r.half);
        const where = `the ramp at ${r.x}, ${r.z}, ${m} m along, lane ${lane}`;
        expect(arena.kind(x, z), where).not.toBe('wall');
        const [behind, here, ahead] = [m - 3, m, m + 3].map((q) => track.heightAt(...at(q, lane * r.half)));
        expect((ahead - 2 * here + behind) / 9, where).toBeLessThan(0.13);
      }
      // No road cuts a piece out of a ramp, so it is as high on one side as on the other.
      for (let m = 2; m < r.long; m++) {
        const [left, middle, right] = [-0.7, 0, 0.7].map((lane) => track.heightAt(...at(m, lane * r.half)));
        expect(Math.abs(left - 2 * middle + right), `the ramp at ${r.x}, ${r.z}, ${m} m along`).toBeLessThan(0.8);
      }
    }
  });

  test.each(KINDS)('do not stop a %s', (kind) => {
    const race = new Race(track, [kind], 1, 1, 1, undefined, 'flags');
    const me = race.racers[0];
    const v = me.vehicle;
    for (const r of race.racers.slice(1)) r.vehicle.body.setEnabled(false);
    const stopped: string[] = [];
    for (const r of ramps) for (const speed of [14, 20, 26, 32]) for (const lane of [-0.4, 0, 0.4]) {
      const [dx, dz] = [Math.cos(r.yaw), -Math.sin(r.yaw)];
      const [x, z] = [r.x - dz * lane * r.half, r.z + dx * lane * r.half];
      v.place({ x, y: track.heightAt(x + dx * 2, z + dz * 2) + 1, z }, Math.atan2(dx, dz), speed);
      const along = (): number => (v.pos.x - r.x) * dx + (v.pos.z - r.z) * dz;
      for (let t = 0; t < 4 && along() < r.long + 25; t += DT) {
        Object.assign(me.controls, { throttle: v.speed < speed ? 1 : 0.2, steer: 0, brake: 0 });
        const before = Math.hypot(v.body.linvel().x, v.body.linvel().z);
        race.step();
        const after = Math.hypot(v.body.linvel().x, v.body.linvel().z);
        if (t > 0.1 && before - after > 8) stopped.push(`${r.x}, ${r.z} at ${speed} m/s, lane ${lane}: ${before.toFixed()} to ${after.toFixed()} after ${along().toFixed()} m`);
      }
    }
    expect(stopped).toEqual([]);
    race.dispose();
  });
});
