import * as THREE from 'three';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { heistOf } from '../src/sim/heist';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';

/** Stands in for a canvas, because the tests have no browser. Whatever anybody draws on it goes nowhere. */
const blank = (): unknown => new Proxy(() => {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : key === 'length' ? 0 : blank()), apply: () => blank(), set: () => true });
let Actors: typeof import('../src/render/actors').Actors;

beforeAll(async () => {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => blank() }) });
  await initPhysics();
  ({ Actors } = await import('../src/render/actors'));
});
afterAll(() => vi.unstubAllGlobals());

test('a vehicle that the server changes between a step and the picture is drawn at once as what it is now', () => {
  const race = new Race(trackOf('scrapyard'), ['bike', 'jeep'], 5, undefined, undefined, undefined, 'heist');
  const actors = new Actors(race);
  const eye = new THREE.Vector3();
  race.step();
  actors.capture();
  actors.draw(0, DT, eye);
  for (const kind of ['bike', 'tanker', 'jeep'] as const) for (const r of race.racers.slice(0, 2)) {
    race.recast(r, kind);
    actors.draw(0.5, DT, eye);
    expect(actors.list[r.id].model.wheels).toHaveLength(kind === 'bike' ? 2 : r.vehicle.wheels.length);
  }
  actors.dispose();
  race.dispose();
});

test('nobody blinks while everybody waits for a round of a heist, and those who are put back later do', () => {
  const race = new Race(trackOf('scrapyard'), ['jeep'], 5, undefined, undefined, undefined, 'heist');
  const game = heistOf(race)!;
  const actors = new Actors(race);
  const eye = new THREE.Vector3();
  const seen = (seconds: number): Set<boolean> => {
    const out = new Set<boolean>();
    for (let t = 0; t < seconds; t += DT) {
      race.step();
      actors.capture();
      actors.draw(1, DT, eye);
      out.add(actors.list[0].model.root.visible);
    }
    return out;
  };
  game['end']('late');
  while (game.round < 2) race.step();
  expect(race.racers[0].vehicle.ghost).toBe(true);
  expect(seen(game.from - race.time - 0.1)).toEqual(new Set([true]));
  race.time = game.from + 1;
  const me = race.racers[0];
  me.bot = false;
  Object.assign(me.controls, { throttle: 0, brake: 0 });
  race.haunt(me);
  expect(seen(1).has(false)).toBe(true);
  actors.dispose();
  race.dispose();
});
