import { beforeAll, expect, test } from 'vitest';
import { readMine, writeMine } from '../src/net/wire';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import { v3 } from '../src/sim/vec';
import { KINDS } from '../src/sim/vehicle';

beforeAll(initPhysics);

test.each(KINDS)('nobody crashes into a %s that has just been put back, and it is solid again once it is up to speed', (kind) => {
  const race = new Race(trackOf('canyon'), ['jeep', kind], 5, 3, 2);
  while (race.time < 4) race.step();
  const [a, b] = race.racers;
  const p = race.track.sampleAt(race.track.main, 60);
  race.reset(b);
  const on = (d: number) => v3(p.x + p.tx * d, race.track.heightAt(p.x + p.tx * d, p.z + p.tz * d) + 1, p.z + p.tz * d);
  const yaw = Math.atan2(p.tx, p.tz);
  b.vehicle.place(on(10), yaw, 0);
  a.vehicle.place(on(-4), yaw, 24);
  expect(b.vehicle.ghost).toBe(true);
  expect(readMine(writeMine(b, 1, 1, 0))!.me.ghost).toBe(true);
  let [hit, inside] = [0, false];
  race.events = [];
  for (let t = 0; t < 1; t += DT) {
    a.controls.throttle = 1;
    race.step();
    hit = Math.max(hit, a.vehicle.impact, b.vehicle.impact);
    inside ||= Math.hypot(a.vehicle.pos.x - b.vehicle.pos.x, a.vehicle.pos.z - b.vehicle.pos.z) < 1.5;
  }
  expect(inside).toBe(true);
  // Driving through somebody is not a close pass.
  expect(race.events.filter((e) => e.type === 'style' && e.way === 'pass' && e.id === a.id)).toEqual([]);
  expect(hit).toBeLessThan(5);
  for (let t = 0; t < 6; t += DT) {
    b.controls.throttle = 1;
    race.step();
  }
  expect(b.vehicle.ghost).toBe(false);
  race.dispose();
});

test('nobody becomes solid while somebody is inside them', () => {
  const race = new Race(trackOf('canyon'), ['jeep', 'jeep'], 5, 3, 2);
  while (race.time < 4) race.step();
  const [a, b] = race.racers;
  race.reset(b);
  for (let t = 0; t < 8; t += DT) {
    a.vehicle.place(b.vehicle.pos, 0, 0);
    race.step();
  }
  expect(b.vehicle.ghost).toBe(true);
  race.dispose();
});

test('a page that hears of a respawn gives it its whole time, every time, and knows whether the bomb is gone', () => {
  const make = (): Race => new Race(trackOf('canyon'), ['jeep', 'jeep'], 5, 3, 2);
  const [server, page] = [make(), make()];
  for (const race of [server, page]) while (race.time < 4) race.step();
  const [there, here] = [server.racers[0], page.racers[0]];
  there.armed = false;
  for (let n = 0; n < 3; n++) {
    server.haunt(there);
    page.follow(here, readMine(writeMine(there, 1, 1, 0))!.me, 0, true);
    let seconds = 0;
    for (; here.vehicle.ghost && seconds < 9; seconds += DT) {
      // Somebody who stands still.
      here.vehicle.place(here.vehicle.pos, 0, 0);
      for (const r of page.racers.slice(1)) r.vehicle.place(v3(0, 400 + r.id * 20, 0), 0, 0);
      page.step();
    }
    expect(seconds, `respawn ${n}`).toBeGreaterThan(3.9);
  }
  expect(here.armed).toBe(false);
  server.dispose();
  page.dispose();
});
