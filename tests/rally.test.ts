import { afterEach, beforeAll, expect, test } from 'vitest';
import { choicesAfter, planFrom } from '../src/net/ballot';
import { ALL_MODES, mapsFor, MODES, modeOn, modesOf, soloOn, trackOf } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';

let race: Race | null = null;
beforeAll(initPhysics);
afterEach(() => {
  race?.dispose();
  race = null;
});

test('every race map has a rally', () => {
  expect(mapsFor('rally')).toEqual(expect.arrayContaining(mapsFor('race')));
});

test('only somebody who is alone can pick a rally', () => {
  expect(ALL_MODES).toContain('rally');
  expect(MODES).not.toContain('rally');
  expect(modesOf('canyon')).not.toContain('rally');
  expect(soloOn('canyon', 'rally')).toBe('rally');
  // What a page asks a server for.
  expect(modeOn('canyon', 'rally')).toBe('race');
  expect(planFrom([{ mode: 'rally', map: 'canyon' }])).toEqual([{ mode: 'race', map: 'canyon' }]);
});

test('after a rally the same road comes first, and after any other game nobody is sent to one', () => {
  expect(choicesAfter({ mode: 'rally', map: 'canyon' })[0]).toEqual({ mode: 'rally', map: 'canyon' });
  for (let i = 0; i < 50; i++) expect(choicesAfter({ mode: 'race', map: 'canyon' }).some((c) => c.mode === 'rally')).toBe(false);
});

test.each(mapsFor('race'))('on %s there is nothing but one car, as fast as in a race, and the road', (map) => {
  race = new Race(trackOf(map), ['buggy'], 3, undefined, undefined, undefined, 'rally');
  expect(race.racers.length).toBe(1);
  expect([race.pickups, race.calamity, race.bounty, race.weather, race.pits, race.phantom]).toEqual([null, null, null, null, null, null]);
  const [r] = race.racers;
  while (race.time < 12) {
    Object.assign(r.controls, { throttle: race.time < 1.5 ? 1 : 0, move: true, bomb: true });
    race.step();
  }
  expect([r.charge, r.uses, race.bombs.list.length, r.vehicle.racing]).toEqual([0, 0, 0, true]);
});
