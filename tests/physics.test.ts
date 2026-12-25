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

test('whoever looks for fences finds each one that is in reach, and only a few others', () => {
  const race = new Race(trackOf('snowpark'), [], 1, 1, 0);
  const posts = race.props.flatMap((p, i) => (p.kind.startsWith('post') || p.kind === 'snowman' ? [i] : []));
  expect(posts.length).toBeGreaterThan(1000);
  const wrong: number[] = [];
  for (const i of posts) {
    const { x, z } = race.props[i];
    for (const [dx, dz] of [[0, 0], [2.9, 2.9], [-2.9, 2.9], [2.9, -2.9], [-2.9, -2.9]]) {
      const near = race['fencesAt'](x + dx, z + dz);
      if (!near.includes(i) || near.length >= 20) wrong.push(i);
    }
  }
  expect(wrong).toEqual([]);
  race.dispose();
}, 60_000);
