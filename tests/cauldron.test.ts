import { beforeAll, expect, test } from 'vitest';
import { Room } from '../src/net/room';
import type { Tell } from '../src/net/wire';
import { trackOf } from '../src/sim/maps';
import { BURN, initPhysics, Race, type Racer } from '../src/sim/race';
import type { Route, Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { KINDS, type VehicleKind } from '../src/sim/vehicle';

let track: Track;
beforeAll(async () => {
  await initPhysics();
  track = trackOf('cauldron');
});

const road = (name: string): Route => track.routes.find((r) => r.name === name)!;

/** A race with one person in it, at `d` metres along a road. `turn` is how far they look to the left, in radians. */
function drop(kind: VehicleKind, name: string, d: number, speed: number, turn = 0): { race: Race; r: Racer } {
  const race = new Race(track, [kind], 1, 3, 1);
  while (race.time < 1) race.step();
  const r = race.racers[0];
  const route = road(name);
  const p = route.samples[Math.round(d / route.step)];
  Object.assign(r, { route, s: p.s, progress: p.s - track.startS, far: -Infinity });
  r.vehicle.place(v3(p.x, p.y + 1, p.z), Math.atan2(p.tx, p.tz) + turn, speed);
  race.events = [];
  return { race, r };
}

test('twenty bots finish three laps in about four minutes, and no road is always the best', () => {
  const race = new Race(track, [], 1);
  const at = race.racers.map(() => ({ name: '', since: 0 }));
  const times: Record<string, number[]> = {};
  while (race.time < 330 && race.racers.some((r) => r.finishedAt === null)) {
    race.step();
    race.events = [];
    for (const r of race.racers) {
      const a = at[r.id];
      if (a.name === r.route.name) continue;
      // Whoever swaps roads halfway does not count for either of them.
      const all = race.time - a.since;
      if (a.name && r.route.s0 !== road(a.name).s0 && all > 6) (times[a.name] ??= []).push(all);
      Object.assign(a, { name: r.route.name, since: race.time });
    }
  }
  const ends = race.racers.map((r) => r.finishedAt ?? Infinity);
  expect(Math.min(...ends)).toBeGreaterThan(200);
  expect(Math.max(...ends)).toBeLessThan(300);
  for (const split of ['hangman fork', 'the gallows', 'the breach', 'widowmaker', 'hot crust']) {
    const [rim, ledge] = ['rim', 'ledge'].map((w) => {
      const all = times[`${split}, ${w}`];
      expect(all.length, `${split}, ${w}`).toBeGreaterThan(5);
      return all.reduce((a, b) => a + b, 0) / all.length;
    });
    expect(Math.abs(rim - ledge), split).toBeLessThan(2.5);
  }
  for (const cut of ['the rib', 'the big jump', 'the broken bridge']) expect(times[cut].length, cut).toBeGreaterThan(2);
  race.dispose();
}, 60000);

test('whoever turns left goes into the volcano, wherever they are on the lower roads', () => {
  for (const [name, d] of [['start', 80], ['hangman fork, ledge', 170], ['the breach, ledge', 200], ['before widowmaker', 60], ['hot crust, ledge', 150]] as const) {
    const { race, r } = drop('jeep', name, d, 16, 0.9);
    let [touched, back] = [0, 0];
    const from = race.time;
    while (race.time < from + 9 && !back) {
      race.step();
      for (const e of race.events) {
        if (e.type === 'lava') touched ||= race.time;
        if (e.type === 'reset') back = race.time;
      }
      race.events = [];
    }
    expect(touched - from, name).toBeGreaterThan(0);
    expect(touched - from, name).toBeLessThan(4);
    expect(back - touched, name).toBeLessThan(BURN + 0.8);
    for (let i = 0; i < 30; i++) race.step();
    expect(r.offTrack, name).toBeLessThan(0);
    race.dispose();
  }
});

test.each(KINDS.flatMap((kind) => [['the big jump', kind], ['before the breach', kind]] as const))('%s: a %s gets across with the boost', (name, kind) => {
  const broken = road(name).samples.filter((p) => !p.solid);
  const { race, r } = drop(kind, name, broken[0].d - 62, 24);
  r.bot = true;
  const seen: string[] = [];
  let air = 0;
  for (let i = 0; i < 60 * 5; i++) {
    race.step();
    air = Math.max(air, r.vehicle.airTime);
    seen.push(...race.events.map((e) => e.type));
    race.events = [];
  }
  expect(air).toBeGreaterThan(1);
  expect(seen).not.toContain('lava');
  expect(r.s).toBeGreaterThan(broken.at(-1)!.s);
  race.dispose();
});

test('friends can race here together', () => {
  let now = 0;
  const told: Tell[] = [];
  const room = new Room('TEST', 'canyon', () => now);
  const hear = (m: unknown): unknown => typeof m === 'string' && told.push(JSON.parse(m) as Tell);
  const one = room.join(hear, 'jeep', undefined, () => 'a')!;
  const two = room.join(hear, 'truck', undefined, () => 'b')!;
  room.hear(one, { t: 'map', map: 'cauldron' });
  room.hear(one, { t: 'go' });
  room.hear(one, { t: 'ready' });
  room.hear(two, { t: 'ready' });
  now += 10;
  room.tick();
  expect(told.filter((m) => m.t === 'start')).toHaveLength(2);
  expect(told.at(-1)).toMatchObject({ t: 'start', map: 'cauldron' });
  room.close();
});
