import { beforeAll, expect, test, vi } from 'vitest';
import { readNews, writeNews } from '../src/net/wire';
import { mapsFor, trackOf, type MapId } from '../src/sim/maps';
import { DT, initPhysics, Race, type Racer } from '../src/sim/race';
import type { Route } from '../src/sim/track';
import { add, dot, len, mul, sub, v3 } from '../src/sim/vec';
import type { VehicleKind } from '../src/sim/vehicle';
import { HOME, MOBILE, racing } from './network';

vi.setConfig({ testTimeout: 180_000 });
beforeAll(() => initPhysics());

const maps = mapsFor('race');
/** These seeds pick the three places of every map. */
const SEEDS = [1, 4, 8];

test.each(maps)('it happens once near the end on %s, nobody is put back in front of it, and every bot finishes', (map) => {
  const track = trackOf(map);
  const race = new Race(track, [], 4, 2);
  const c = race.calamity!;
  const began: (number | null)[] = [null];
  const back = new Map<Racer, number>();
  let progress = 0;
  while (race.time < 400 && race.racers.some((r) => r.finishedAt === null)) {
    race.step();
    if (c.since !== began.at(-1)) {
      began.push(c.since);
      progress = race.standings[0].progress;
    }
    const body = c.plan.at(c.age);
    for (const r of race.racers) {
      if (r.wait || race.events.some((e) => e.type === 'reset' && e.id === r.id)) back.set(r, race.time);
      if (body && race.time - (back.get(r) ?? -9) < 1) expect(c.hits.has(r.id) && race.events.some((e) => e.type === 'impact' && e.id === r.id && e.force === 30)).toBe(false);
    }
    race.events = [];
  }
  expect(began).toHaveLength(2);
  // On the last lap, or a few hundred metres before it when the place is just behind the line. On the way down it is in the second half.
  expect(progress).toBeGreaterThan(track.round ? track.length - 200 : track.distance(1) / 2);
  expect(race.racers.every((r) => r.finishedAt !== null)).toBe(true);
  race.dispose();
});

test('the seed picks the place, except for the big wheel and the train, which have only one, and capture the flag has nothing of the kind', () => {
  for (const map of maps) {
    const places = SEEDS.map((seed) => {
      const race = new Race(trackOf(map), [], seed);
      const { s } = race.calamity!.plan.meets(race.track.main);
      race.dispose();
      return Math.round(s);
    });
    // On the way down each of them is in the second half.
    if (!trackOf(map).round) expect(Math.min(...places), map).toBeGreaterThan(trackOf(map).distance(1) / 2);
    expect(new Set(places).size, map).toBe(['carnival', 'runaway'].includes(map) ? 1 : 3);
  }
  const race = new Race(trackOf(mapsFor('flags')[0]), [], 1);
  expect(race.calamity).toBeNull();
  race.dispose();
});

/** Somebody races towards the place alone, and it begins at the moment when it would for a leader. Returns whether they were hit. */
function meets(map: MapId, seed: number, careful: boolean, kind: VehicleKind = 'jeep'): boolean {
  const track = trackOf(map);
  const race = new Race(track, [kind], seed, 3);
  const [c, r] = [race.calamity!, race.racers[0]];
  // The others stay out of the way.
  for (const o of race.racers.slice(1)) [o.finishedAt, o.remote] = [0, true];
  // Before the start nobody can move.
  race.time = 0;
  // A bot is at the wheel. Whoever is careful looks up early, and the others do not see it coming.
  Object.assign(c, { salt: careful ? 0 : 7 });
  r.bot = true;
  // They keep to the left, whichever place they drew at the start.
  r.lane = -5.4;
  const { s, t } = c.plan.meets(track.main);
  const { a, b } = c.plan.at(t)!;
  const mid = mul(add(a, b), 0.5);
  const near = (q: { x: number; z: number }): number => Math.hypot(q.x - mid.x, q.z - mid.z);
  const least = (q: Route): number => Math.min(...q.samples.map(near));
  const there = track.routes.reduce((x, y) => (least(y) < least(x) ? y : x));
  const p = track.net ? track.ahead(there, s, -228, []) : track.sampleAt(track.main, s - 228);
  const route = track.routes.find((q) => q.samples.includes(p))!;
  [r.s, r.route] = [p.s, route];
  // They take the roads that lead there.
  const lead = (q: Route | undefined): boolean => !!q && (q === there || !!q.next?.some((n) => track.net!.places[track.net!.ways.find((w) => w.name === n.name)!.from] < s && lead(n)));
  if (track.net) r.branchPick = r.branchPick.map((k, i) => {
    const at = track.routes.find((q) => q.end === i && q.next?.length);
    const n = at?.next!.findIndex(lead) ?? -1;
    return n < 0 ? k : n;
  });
  r.vehicle.place(race['roadPoint'](p, 0, 1), Math.atan2(p.tx, p.tz), 20);
  // They roll towards it for a moment, and then the bot takes the wheel.
  race.taught = () => race.time < 3.5;
  for (let k = 0; k < 60 * 25; k++) {
    race.step();
    if (c.since === null && c['eta'](r, s) <= t) c.since = race.time;
  }
  const hit = c.hits.has(0);
  expect(c.since).not.toBeNull();
  race.dispose();
  return hit;
}

test.each(maps)('a leader who drives on flat out can be hit on %s, and one who looks up in time is not', (map) => {
  // The big wheel is thin and stays on the main road, which has roads beside it, and so does the train. Their own tests put people in their way.
  if (map !== 'carnival' && map !== 'runaway') expect(SEEDS.filter((seed) => meets(map, seed, false)).length).toBeGreaterThan(0);
  // On the coast road the boulder comes down just where somebody slides in about one race of three, however careful they are.
  const caught = SEEDS.filter((seed) => meets(map, seed, true));
  if (map === 'stormcoast') expect(caught.length).toBeLessThan(2);
  else expect(caught).toEqual([]);
});

test.each(['bike', 'buggy', 'truck', 'tanker'] as const)('there is room on the coast road for a careful %s as well', (kind) => {
  // The boulder can still come down just where somebody slides, but never every time.
  expect(SEEDS.filter((seed) => meets('stormcoast', seed, true, kind)).length).toBeLessThan(SEEDS.length);
});

test('the giant tree is solid until it falls, and nothing is left where it stood', () => {
  const track = trackOf('jungle');
  for (const seed of SEEDS) {
    /** A jeep beside the road drives at the tree. Returns how far beyond the tree it gets. */
    const beyond = (since: number | null): number => {
      const race = new Race(track, ['jeep'], seed);
      // Before the start nobody can move.
      race.time = 0;
      const [{ vehicle: v }, plan] = [race.racers[0], race.calamity!.plan];
      if (plan.kind !== 'tree') throw new Error('no tree');
      race.calamity!.since = since === null ? null : since - plan.end;
      const { prop, way } = plan;
      const high = (d: number): number => track.heightAt(prop.x + way.z * d, prop.z - way.x * d);
      // One of the trees stands under a bank, so the jeep comes from the higher side.
      const along = mul(v3(way.z, 0, -way.x), high(-6) >= high(6) ? 1 : -1);
      const from = add(v3(prop.x, 0, prop.z), mul(along, -14));
      v.place(v3(from.x, Math.max(track.heightAt(from.x, from.z), prop.y) + 1, from.z), Math.atan2(along.x, along.z), 20);
      let far = -Infinity;
      for (let i = 0; i < 90; i++) {
        Object.assign(race.racers[0].controls, { throttle: 1, steer: 0 });
        race.step();
        far = Math.max(far, dot(sub(v.pos, v3(prop.x, 0, prop.z)), along));
      }
      race.dispose();
      return far;
    };
    expect(beyond(null)).toBeLessThan(0);
    // This is also what somebody finds who joins the race again afterwards.
    expect(beyond(-1)).toBeGreaterThan(5);
    // The next race has the tree again.
    expect(beyond(null)).toBeLessThan(0);
  }
});

test('the news says when it began', () => {
  const race = new Race(trackOf('canyon'), ['jeep'], 1);
  const told = (): number | null => readNews(writeNews(race).buffer as ArrayBuffer).calamity;
  expect(told()).toBeNull();
  race.calamity!.since = 61.5;
  expect(told()).toBe(61.5);
  race.dispose();
});

test('friends see it in the same place in spite of a slow connection, also after a reload', () => {
  const { net, friends } = racing([HOME, MOBILE], 'canyon');
  const server = [...net.rooms.values()][0]['race']!;
  const [a, b] = friends;
  net.run(3);
  server.calamity!.since = server.time;
  net.run(3.4);
  const at = (race: Race) => race.calamity!.plan.at(race.calamity!.age)!.a;
  for (const f of friends) {
    expect(f.race!.calamity!.since).toBeCloseTo(server.calamity!.since, 3);
    expect(len(sub(at(f.race!), at(server)))).toBeLessThan(3);
  }
  // A fresh page only knows what the server says.
  b.race = null;
  b.cut();
  net.run(1.6);
  expect(b.starts).toBe(2);
  expect(len(sub(at(b.race!), at(a.race!)))).toBeLessThan(3);
  expect(Math.abs(b.race!.calamity!.age - a.race!.calamity!.age)).toBeLessThan(12 * DT);
});
