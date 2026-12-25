import { beforeAll, expect, test } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';

beforeAll(() => initPhysics());

test('the engine does not go through every solid thing after each step, and forgets thrown riders all the same', () => {
  const race = new Race(trackOf('canyon'), ['jeep', 'bike'], 1, 1, 2);
  const { bodies, colliders, impulseJoints } = race.world;
  const count = (): number[] => [bodies.getAll().length, bodies.len(), colliders.getAll().length, colliders.len(), impulseJoints.len()];
  const before = count();
  let looked = 0;
  const { mapNewColliders } = colliders;
  colliders.mapNewColliders = (b) => {
    looked++;
    mapNewColliders.call(colliders, b);
  };
  for (let i = 0; i < 30; i++) race.step();
  race.throwRider(race.racers[0]);
  expect(count()).not.toEqual(before);
  for (let i = 0; i < 30; i++) race.step();
  race.reset(race.racers[0]);
  race.step();
  expect(count()).toEqual(before);
  expect(looked).toBe(0);
  race.dispose();
});
