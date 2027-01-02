import { beforeAll, expect, test } from 'vitest';
import { cleared, cliffAt, FOOT, toLocal } from '../src/sim/chasm';
import { ALL_IDS, trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race, type Racer } from '../src/sim/race';
import { len, v3 } from '../src/sim/vec';
import { buildCliffs } from '../src/sim/cliffs';
import { buildProps } from '../src/sim/props';
import { Track } from '../src/sim/track';
import { Watch } from '../src/watch';
import { HOME, racing, WIFI } from './network';

beforeAll(initPhysics);

const ENDS: MapId[] = ['snowpark', 'stormcoast', 'turini', 'vargasen', 'dunesea'];
const lastOf = (track: Track): Track['main'] => track.routes.reduce((a, b) => (b.s1 > a.s1 ? b : a));
const where = (track: Track, r: Racer): [number, number, number] => {
  const { pos } = r.vehicle;
  return [...toLocal(track.chasm!, pos.x, pos.z), pos.y - track.chasm!.at.y];
};
/** Puts somebody on the last road, so many metres before the edge and at this speed. They are through. */
function bring(race: Race, r: Racer, before: number, speed: number, lane = 0): void {
  const { track } = race;
  const road = lastOf(track);
  const p = road.samples.reduce((a, b) => {
    const far = (q: typeof a): number => Math.abs(toLocal(track.chasm!, q.x, q.z)[1] + before) + Math.abs(toLocal(track.chasm!, q.x, q.z)[0]);
    return far(b) < far(a) ? b : a;
  });
  r.vehicle.place(v3(p.x - p.tz * lane, p.y + 1, p.z + p.tx * lane), Math.atan2(p.tx, p.tz), speed);
  Object.assign(r, { route: road, s: p.s, progress: race.goal + 20, finishedAt: race.time, wait: 0 });
}

test('only the maps that go one way end at a cliff, and the road that people race on stays the same', () => {
  for (const id of ALL_IDS) {
    const track = trackOf(id);
    expect(!!track.chasm, id).toBe(ENDS.includes(id) || id === 'killard');
    // Killard Point has a hole of its own in place of the cliff.
    if (!track.chasm || track.chasm.hole) continue;
    expect(track.round, id).toBe(false);
    const line = track.placeOf(track.distance(1));
    for (const route of track.routes) for (const p of route.samples) {
      const [a, b] = toLocal(track.chasm, p.x, p.z);
      if (p.solid && !p.deck && p.s < line) expect(b > 0 && b < 300 && Math.abs(a) < 30, `${id} ${p.s}`).toBe(false);
    }
    // The road leads straight to the edge, level at the end, and then there is nothing below it.
    const { at } = track.chasm;
    expect(Math.abs(track.heightAt(at.x - track.chasm.sin * 5, at.z - track.chasm.cos * 5) - at.y), id).toBeLessThan(0.15);
    expect(track.heightAt(at.x + track.chasm.sin * 12, at.z + track.chasm.cos * 12), id).toBeLessThan(at.y - 15);
  }
  expect(cliffAt(0, FOOT)).toBeLessThan(-200);
});

test.each(ENDS)('on %s people drive off the edge themselves, smash down the rocks and come to rest at the bottom', (id) => {
  const track = trackOf(id);
  const race = new Race(track, ['jeep', 'bike', 'truck'], 4, 1, 6);
  race.time = 100;
  race.racers.forEach((r, i) => bring(race, r, 20 + (i >> 1) * 9, 24 + i, (i % 2) * 4 - 2));
  const [me] = race.racers;
  let steers = 0;
  for (let i = 0; i < 60 * 32; i++) {
    me.controls.throttle = 1;
    me.controls.steer = 0;
    race.step();
    // Up to the edge nobody takes the pedals away from them.
    if (!me.plunge && me.controls.throttle === 1) steers++;
    race.events = [];
  }
  expect(steers).toBeGreaterThan(20);
  for (const r of race.racers) {
    const name = `${id} ${r.id} ${r.vehicle.kind}`;
    const [, along, high] = where(track, r);
    expect(r.plunge?.done, name).toBe(true);
    expect(along, name).toBeGreaterThan(60);
    expect(high, name).toBeLessThan(-70);
    expect(r.plunge!.blows, name).toBeGreaterThan(3);
    expect([r.vehicle.crewed, r.vehicle.lost], name).toEqual([false, 15]);
    expect(race.falling(r.id)).toBe(false);
  }
  race.dispose();
});

test('whoever brakes in time stays up there, and nobody is brought back from the cliff', () => {
  const race = new Race(trackOf('snowpark'), ['jeep', 'jeep'], 4, 1, 2);
  race.time = 100;
  const [a, b] = race.racers;
  bring(race, a, 60, 20, -4);
  bring(race, b, 15, 30, 4);
  for (let i = 0; i < 60 * 12; i++) {
    Object.assign(a.controls, { throttle: 0, brake: a.vehicle.speed > 1 ? 1 : 0 });
    race.step();
    if (i === 200) expect([race.falling(a.id), race.falling(b.id)]).toEqual([true, true]);
  }
  expect(a.plunge).toBeNull();
  expect(race.falling(a.id)).toBe(false);
  const was = b.vehicle.pos;
  race.reset(b);
  expect([b.wait, len(v3(b.vehicle.pos.x - was.x, b.vehicle.pos.y - was.y, b.vehicle.pos.z - was.z))]).toEqual([0, 0]);
  race.dispose();
});

test('whoever watches somebody stays with them until they lie at the bottom', () => {
  const race = new Race(trackOf('snowpark'), ['jeep', 'jeep', 'jeep'], 4, 1, 3);
  race.time = 100;
  const watch = new Watch();
  watch.tick(race);
  const first = race.racers[watch.at!];
  bring(race, first, 20, 30);
  for (let i = 0; i < 120; i++) race.step();
  expect(watch.tick(race)).toBe(false);
  expect(watch.at).toBe(first.id);
  while (race.falling(first.id)) race.step();
  expect(watch.tick(race)).toBe(true);
  expect(watch.at).not.toBe(first.id);
  race.dispose();
});

test('with friends everybody sees the same cars go over the edge, and nobody is cut off when the room ends the race', () => {
  const { net, friends } = racing([HOME, WIFI], 'snowpark');
  net.run(4);
  const server: Race = [...net.rooms.values()][0]['race']!;
  friends.forEach((f, i) => {
    for (const race of [server, ...friends.map((o) => o.race!)]) {
      const r = race.racers[f.you];
      bring(race, r, 70 + i * 10, 26, i * 6 - 3);
      r.finishedAt = race === server ? server.time : null;
      r.controls.throttle = 1;
    }
  });
  const bottom = friends.map(() => false);
  for (let t = 0; t < 30 && !bottom.every((b) => b); t += 0.5) {
    net.run(0.5);
    friends.forEach((f, i) => (bottom[i] ||= !!f.race!.racers[f.you].plunge?.done));
    if (t === 5) for (const f of friends) for (const o of friends) expect(f.race!.racers[o.you].plunge, `${f.you} sees ${o.you}`).not.toBeNull();
  }
  expect(bottom).toEqual([true, true]);
  for (const f of friends) expect(where(f.race!.track, f.race!.racers[f.you])[2]).toBeLessThan(-70);
}, 200_000);

test('the cliff moves no tree and no rock, in whatever order somebody asks for them', () => {
  for (const id of ['turini', 'vargasen', 'snowpark'] as const) {
    const flat = new Track({ ...trackOf(id).map, cliff: undefined });
    const [one, two] = [new Track(trackOf(id).map), new Track(trackOf(id).map)];
    buildCliffs(two);
    const names = (track: Track): string[] => buildProps(track).filter((p) => !cleared(one, p.x, p.z)).map((p) => `${p.kind} ${p.x} ${p.z}`);
    expect(names(one), id).toEqual(names(flat));
    expect(names(two), id).toEqual(names(flat));
  }
});
