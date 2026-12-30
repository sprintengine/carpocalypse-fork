import { beforeAll, expect, test } from 'vitest';
import { parse } from '../balance/args';
import type { Check } from '../balance/check';
import { mixed } from '../balance/cast';
import { jobsOf, seedOf } from '../balance/jobs';
import { CHECKS } from '../balance/modes';
import { play } from '../balance/play';
import { Wrecks } from '../balance/road';
import { best, margin, quantile, share, spread } from '../balance/stats';
import { table } from '../balance/table';
import { CAST } from '../src/sim/cast';
import { mapsFor, trackOf } from '../src/sim/maps';
import { rng } from '../src/sim/noise';
import { initPhysics, Race, type RaceEvent } from '../src/sim/race';
import { ROADS } from '../src/sim/roads';
import { doom, Trial, TRIAL } from './trial';

beforeAll(initPhysics);

test('a share comes with the interval of Wilson', () => {
  const [low, high] = margin(8, 32);
  expect([low, high]).toEqual([expect.closeTo(0.1325, 3), expect.closeTo(0.4211, 3)]);
  // Nobody is sure to lose, or to win, after 8 matches.
  expect(share(0, 8)).toBe('0% (0 to 32)');
  expect(share(8, 8)).toBe('100% (68 to 100)');
  expect(share(0, 0)).toBe('none to count');
});

test('the middle and the ends of some numbers', () => {
  expect([0, 0.5, 0.9, 1].map((q) => quantile([4, 1, 3, 2], q))).toEqual([1, 2.5, expect.closeTo(3.7), 4]);
  expect(spread([5])).toBe('median 5.0, most 5.0 to 5.0, all 5.0 to 5.0');
  expect(spread([])).toBe('none to count');
});

test('what people type becomes an order', () => {
  expect(parse(['race'], { BALANCE_WORKERS: '2' })).toEqual({ mode: 'race', maps: mapsFor('race'), races: 32, base: 1, workers: 2, field: 'usual' });
  expect(parse(['race', 'canyon', '8', '--seed=5', '--workers=3'], { BALANCE_WORKERS: '2' })).toEqual({ mode: 'race', maps: ['canyon'], races: 8, base: 5, workers: 3, field: 'usual' });
  expect(parse(['flags', '200'])).toMatchObject({ maps: mapsFor('flags'), races: 200 });
  expect(parse(['race']).workers).toBeGreaterThan(0);
});

test.each([
  [[], 'Which mode?'],
  [['chess'], 'There is no mode "chess" to check. There are race, flags, infected'],
  [['toString'], 'There is no mode "toString"'],
  [['test'], 'There is no mode "test"'],
  [['race', 'moon'], 'There is no map "moon". For race there are canyon'],
  [['race', 'ember'], 'Nobody can play race on ember.'],
  [['race', 'canyon', '0'], 'The number of races has to be a whole number from 1 on'],
  [['race', 'canyon', '2.5'], 'not "2.5"'],
  [['race', 'canyon', '8', '9'], '"9" is too much'],
  [['race', '--workers=0'], 'The number of workers'],
  [['race', '--sed=1'], '"--sed=1" is not an option'],
])('%j is turned down in plain words', (args, why) => {
  expect(() => parse(args)).toThrow(why);
});

test('every match has a seed of its own, and more matches keep the ones from before', () => {
  const order = { mode: 'race' as const, maps: mapsFor('race'), races: 200, base: 1, workers: 1 };
  const jobs = jobsOf(order);
  expect(new Set(jobs.map((j) => j.seed)).size).toBe(200 * order.maps.length);
  expect(jobsOf({ ...order, races: 3, maps: ['jungle'] })[2]).toEqual(jobs.filter((j) => j.map === 'jungle')[2]);
  // The matches of the next seed are other ones, and not the same ones a little further on.
  expect(jobs.map((j) => j.seed)).not.toContain(seedOf(2, 'canyon', 'usual', 0));
});

test('the same match goes the same way twice, and says so when it runs out of time', () => {
  const job = { mode: 'race' as const, map: 'canyon' as const, field: 'usual' as const, seed: 3 };
  const match = play(job, 5);
  expect(play(job, 5)).toEqual(match);
  expect(match).toMatchObject({ ended: false, winner: null, finishes: [] });
  expect(match.left).toHaveLength(20);
  const text = table([match, { job, error: 'it blew up' }]);
  expect(text).toContain('race on canyon, only bots');
  expect(text).toMatch(/matches +0/);
  expect(text).toMatch(/NEVER ENDED +seed 3 was stopped after 0:05/);
  expect(text).toMatch(/BROKE +seed 3: it blew up/);
});

test('a mode with rules of its own ends when they say so, and its numbers come into the table', () => {
  const checks = CHECKS as Record<string, Check<{ out: number }>>;
  ROADS[TRIAL] = (race) => new Trial(race);
  checks[TRIAL] = {
    watch(race) {
      race.racers[4].progress = 50;
      doom(race, ...race.racers.map((r) => r.id));
      return { result: () => ({ out: race.racers.filter((r) => r.outAt !== null).length }) };
    },
    lines: (all) => [{ name: 'out', value: String(all[0].out), aim: 'all of them' }],
  };
  try {
    const match = play({ mode: TRIAL, map: 'canyon', field: 'usual', seed: 1 });
    // Nobody got to the finish, so whoever came furthest has won.
    expect(match).toMatchObject({ ended: true, winner: 4, finishes: [], own: { out: 20 } });
    const text = table([match]);
    expect(text).toMatch(/truck +100% \(21 to 100\) +of the wins, 20% of the grid/);
    expect(text).toMatch(/out +20 {3}\[wanted: all of them\]/);
  } finally {
    delete ROADS[TRIAL];
    delete checks[TRIAL];
  }
});

/** Plays some steps of a race in which these are put out in the first one, and counts the wrecks. */
function wrecks(out: number[], before: (race: Race) => void): { counted: number; events: RaceEvent[] } {
  ROADS[TRIAL] = (race) => new Trial(race);
  try {
    const race = new Race(trackOf('canyon'), [], 1, undefined, undefined, undefined, TRIAL);
    const count = new Wrecks(race);
    const events: RaceEvent[] = [];
    before(race);
    doom(race, ...out);
    for (let i = 0; i < 10; i++) {
      race.step();
      count.step(race.events);
      events.push(...race.events.filter((e) => (e.type === 'out' || e.type === 'thrown') && out.includes(e.id)));
      race.events = [];
    }
    race.dispose();
    return { counted: Object.values(count.places).reduce((a, b) => a + b, 0), events };
  } finally {
    delete ROADS[TRIAL];
  }
}

test('the wreck that puts somebody out counts, and once', () => {
  const { counted, events } = wrecks([4], (race) => race.throwRider(race.racers[4]));
  expect(events.map((e) => e.type)).toEqual(['thrown', 'out']);
  expect(counted).toBe(1);
});

test('whoever is out only for being last was not wrecked', () => {
  const { counted, events } = wrecks([4, 5], () => {});
  expect(events.map((e) => e.type)).toEqual(['out', 'thrown', 'out', 'thrown']);
  expect(counted).toBe(0);
});

test('the seed draws among those who are level', () => {
  const drawn = (seed: number): number => best([0, 1, 2, 3], (n) => (n === 1 || n === 3 ? 5 : n), rng(seed));
  const all = Array.from({ length: 40 }, (_, seed) => drawn(seed));
  expect(new Set(all)).toEqual(new Set([1, 3]));
  expect(all).toEqual(all.map((_, seed) => drawn(seed)));
});

test('other bots come to every small match, alike on both teams, and the cast stays as it was', () => {
  const usual = [...CAST];
  const kinds = Array.from({ length: 12 }, (_, seed) => {
    const race = mixed(seed, () => new Race(trackOf('ember'), [], seed, undefined, undefined, undefined, 'flags'));
    const grid = race.racers.map((r) => r.vehicle.kind);
    race.dispose();
    expect(grid.filter((_, id) => id % 2)).toEqual(grid.filter((_, id) => id % 2 === 0));
    return grid;
  });
  expect(new Set(kinds.flat())).toEqual(new Set(CAST.map((c) => c.kind)));
  expect(CAST).toEqual(usual);
});

test('the table says which vehicles were not there', () => {
  const job = { mode: 'flags' as const, map: 'ember' as const, field: 'usual' as const, seed: 1 };
  const own = { won: 0, score: [3, 0], late: false, taken: 3, scored: 3, broke: 1 };
  const text = table([{ job, ended: true, seconds: 200, grid: [{ kind: 'jeep', name: 'Rusty', place: 1, fit: {} }, { kind: 'jeep', name: 'Rusty', place: 1, fit: {} }], winner: 0, finishes: [], left: [], own }]);
  expect(text).toMatch(/tanker +not on the grid/);
  expect(text).toMatch(/jeep +100% .* 100% of the grid/);
});
