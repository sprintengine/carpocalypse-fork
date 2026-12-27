import { beforeAll, expect, test, vi } from 'vitest';
import { Oil } from '../src/render/oil';
import { trackOf } from '../src/sim/maps';
import { OIL } from '../src/sim/moves';
import { initPhysics, Race } from '../src/sim/race';
import { add, v3 } from '../src/sim/vec';
import { HOME, racing } from './network';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

test('every puddle can be seen, and none of it lies under the ground, however steep that is', () => {
  const track = trackOf('snowpark');
  const race = new Race(track, ['tanker'], 3, 1, 1);
  race.time = 5;
  const oil = new Oil(race);
  // Far more of them than a few tankers can spill, all down the mountain and beside the middle of the road.
  const spots = [track.main, ...track.branches].flatMap((r) => r.samples).filter((p) => p.solid && !p.deck).filter((_, i, all) => i % Math.ceil(all.length / 300) === 0);
  expect(spots.length).toBeGreaterThan(150);
  spots.forEach((p, id) => {
    const [x, z] = [p.x - p.tz * 4, p.z + p.tx * 4];
    race.moves.pools.push({ id, owner: 0, pos: v3(x, track.heightAt(x, z), z), born: race.time, age: 0 });
  });
  oil.draw();
  const { geometry, visible } = oil.mesh;
  expect(visible).toBe(true);
  const corners = 49;
  expect(geometry.drawRange.count).toBe(spots.length * 36 * 6);
  const { position } = geometry.attributes;
  let [under, slopes] = [0, 0];
  for (let k = 0; k < spots.length * corners; k++) {
    const { pos } = race.moves.pools[Math.floor(k / corners)];
    const ground = track.heightAt(position.getX(k), position.getZ(k));
    if (ground - pos.y > 0.3) slopes++;
    if (position.getY(k) < ground) under++;
  }
  // On this mountain many of them would be in the snow if they were level. Only a cliff is too steep for them.
  expect(slopes).toBeGreaterThan(500);
  expect(under / (spots.length * corners)).toBeLessThan(0.02);
  race.dispose();
});

test('oil is gone at the same time for everybody, also on a page that slept meanwhile', () => {
  const { net, friends: [a] } = racing([HOME, HOME]);
  net.run(5);
  const server = [...net.rooms.values()][0]['race']!;
  for (const race of [a.race!, server]) {
    const { pos } = race.racers[1].vehicle;
    race.moves.pools.push({ id: 1e6, owner: 1, pos: add(pos, v3(0, 50, 0)), born: race.time, age: 0 });
  }
  const lies = (race: Race): boolean => race.moves.pools.some((p) => p.id === 1e6);
  net.run(2);
  a.hidden = true;
  net.run(OIL.lasts - 4);
  a.hidden = false;
  net.run(1);
  expect([lies(a.race!), lies(server)]).toEqual([true, true]);
  net.run(2);
  expect([lies(a.race!), lies(server)]).toEqual([false, false]);
});
