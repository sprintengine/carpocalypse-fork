import { expect, test } from 'vitest';
import { DT, initPhysics, Race } from '../src/sim/race';
import { trackOf } from '../src/sim/maps';
import { BURNEY, END, offPad, PAD } from '../src/sim/maps/killard/survey';
import { WATER_Y } from '../src/sim/track';
import { mistakes } from './maps/check';

const track = trackOf('killard');

test.each(['killard', 'killardloop'] as const)('the roads of %s have no mistakes in them', (id) => {
  expect(mistakes(trackOf(id))).toEqual([]);
});

test.each(['killard', 'killardloop'] as const)('no house, rock or bunker reaches into a road of %s', (id) => {
  const track = trackOf(id);
  const spots = track.routes.flatMap((r) => r.samples.filter((p) => p.solid).map((p) => ({ x: p.x, z: p.z, half: p.half, name: r.name })));
  for (const solid of track.map.solids!) {
    const corners = Array.from({ length: solid.length / 3 }, (_, i) => [solid[i * 3], solid[i * 3 + 2]]);
    const near = spots.filter((p) => Math.hypot(p.x - corners[0][0], p.z - corners[0][1]) < 60);
    // Its edges matter as well as its corners.
    for (const [ax, az] of corners) for (const [bx, bz] of corners) for (const t of [0, 0.25, 0.5]) {
      const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
      for (const p of near) if (Math.hypot(p.x - x, p.z - z) < p.half - 0.5) throw new Error(`something solid stands on ${p.name} at ${x.toFixed()}, ${z.toFixed()}`);
    }
  }
});

test('people drive through shallow water on the way to the island and back, and none of it gives them back to the road', () => {
  for (const name of ['the wade', 'the sea ledge', 'the sound']) {
    const wet = track.routes.find((r) => r.name === name)!.samples.filter((p) => p.solid && p.y < WATER_Y - 0.15);
    expect(wet.length, name).toBeGreaterThan(20);
    for (const p of wet) for (const lane of [-0.9, 0, 0.9]) expect(track.heightAt(p.x - p.tz * p.half * lane, p.z + p.tx * p.half * lane), name).toBeGreaterThan(WATER_Y - 1);
  }
});

test('the radar station is level, and the road goes through it', () => {
  const on = track.routes.find((r) => r.name === 'over the top')!.samples.filter((p) => offPad(p.x, p.z) === 0);
  expect(on.length * track.routes[0].step).toBeGreaterThan(110);
  for (let x = -60; x <= 50; x += 10) for (let z = -35; z <= 35; z += 10) expect(Math.abs(track.heightAt(PAD.x + x, PAD.z + z) - PAD.y)).toBeLessThan(0.5);
});

test('whoever goes fast and straight over the last ramp flies into the hole with the sea in it, and whoever does not smashes on the rocks', async () => {
  await initPhysics();
  const race = new Race(track, ['jeep', 'buggy', 'truck', 'jeep'], 4, 1, 4);
  race.time = 100;
  const road = track.routes.reduce((a, b) => (b.s1 > a.s1 ? b : a));
  race.racers.forEach((r, i) => {
    r.bot = false;
    // The last one is slow, and turned a little too far to the left.
    const slow = i === 3;
    const p = road.samples[road.samples.length - 1 - Math.round((slow ? 26 : 40 + i * 14) / road.step)];
    r.vehicle.place({ x: p.x, y: p.y + 1, z: p.z + (slow ? -5 : i * 1.5) }, Math.PI / 2 + (slow ? 0.3 : 0), slow ? 14 : 41);
    Object.assign(r, { route: road, s: p.s, progress: race.goal + 5, finishedAt: 100, wait: 0 });
  });
  for (let t = 0; t < 24; t += DT) {
    for (const r of race.racers) Object.assign(r.controls, { throttle: 1, steer: 0 });
    race.step();
    race.events = [];
  }
  expect(race.racers.map((r) => !!r.plunge?.holed)).toEqual([true, true, true, false]);
  for (const r of race.racers) expect(r.plunge?.done, `${r.id}`).toBe(true);
  const { pos } = race.racers[0].vehicle;
  expect(Math.hypot(pos.x - BURNEY.x, pos.z - BURNEY.z)).toBeLessThan(BURNEY.wide + 2);
  expect(track.heightAt(END.x - 6, END.z) - track.heightAt(BURNEY.x - BURNEY.wide - 6, BURNEY.z)).toBeGreaterThan(40);
  race.dispose();
}, 60_000);
