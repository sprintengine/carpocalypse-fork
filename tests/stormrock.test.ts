import { beforeAll, expect, test, vi } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { along, CAVES, from } from '../src/sim/maps/coastworks';
import { initPhysics, Race } from '../src/sim/race';
import type { Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { hold, start } from './leap';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 240_000, hookTimeout: 60_000 });
let track: Track;
beforeAll(async () => {
  await initPhysics();
  track = trackOf('stormcoast');
});

test.each(CAVES)('whoever comes to the mouth of $way up to ten degrees off slides in and keeps their seat', (c) => {
  const route = track.routes.find((r) => r.name === c.way)!;
  for (const kind of ['jeep', 'truck', 'tanker'] as const) for (const off of [-10, -8, -6, 6, 8, 10]) {
    const race = new Race(track, [kind], 3, 1, 1);
    const me = start(race, route, c.from - 30, 0);
    const mouth = along(c.way)(c.from);
    me.vehicle.place({ ...me.vehicle.pos }, Math.atan2(mouth.x - me.vehicle.pos.x, mouth.z - me.vehicle.pos.z) - (off * Math.PI) / 180, 27);
    let d = 0;
    while (race.time < 10 && d < c.from + 40) {
      d = hold(me, route, () => true);
      // They only wake up when they are in the tunnel.
      if (d < c.from + 4) me.controls.steer = 0;
      race.step();
      expect(race.events.filter((e) => e.type === 'reset' || e.type === 'thrown'), `${kind}, ${off} degrees`).toEqual([]);
      race.events = [];
    }
    expect(d, `${kind}, ${off} degrees`).toBeGreaterThan(c.from + 39);
    race.dispose();
  }
});

test.each(['dry road 1', 'dry road 2'])('a tanker between the %s and the cliff gets away again', (name) => {
  const road = along(name);
  const route = track.routes.find((r) => r.name === name)!;
  // The first two are beside the ramp up to the bridge, and the last one is beside the place where people land.
  for (const d of [62, 72, 85, 100, 115, 130, 150, 170, 190]) for (const lane of [-6.5, -7.5]) for (const turn of [-0.8, 0, 0.8]) for (const way of [1, -1]) {
    // So close to the bridge a turned one would stand in its side, where nobody can drive.
    if (turn && lane > -7) continue;
    const race = new Race(track, ['tanker'], 3, 1, 1);
    const me = start(race, route, d, 0);
    const p = road(d);
    const [x, , z] = from(p, lane, 0);
    me.vehicle.place(v3(x, track.heightAt(x, z) + 1.1, z), Math.atan2(p.tx * way, p.tz * way) + turn, 0);
    const go = (seconds: number, controls: { throttle: number; brake: number; steer: number }): void => {
      for (let i = 0; i < seconds * 60; i++) {
        Object.assign(me.controls, controls);
        race.step();
      }
    };
    go(3.5, { throttle: 1, brake: 0, steer: 0 });
    const at = { ...me.vehicle.pos };
    const far = (): number => Math.hypot(me.vehicle.pos.x - at.x, me.vehicle.pos.z - at.z);
    if (me.vehicle.speed >= 3) go(1, { throttle: 1, brake: 0, steer: 0 });
    // Back, and when that does not help forwards and back again with the wheels turned. Some still roll and then stop at the cliff.
    if (far() <= 3) for (const steer of [0, 0.6, -0.6, 0]) {
      go(2.2, { throttle: 0, brake: 1, steer });
      if (far() > 4) break;
      go(1, { throttle: 1, brake: 0, steer: -steer });
    }
    expect(far(), `${d} m along, ${lane} m beside it, ${turn} ${way}`).toBeGreaterThan(3);
    race.dispose();
  }
});
