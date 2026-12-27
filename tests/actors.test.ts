import * as THREE from 'three';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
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
