import { beforeAll, expect, test, vi } from 'vitest';
import type { Room } from '../src/net/room';
import type { Harm } from '../src/sim/harm';
import { woodOf } from '../src/sim/props';
import { initPhysics, INTRO, type Race } from '../src/sim/race';
import { PACE } from '../src/sim/vehicle';
import { Friend, HOME, MOBILE, Network, WIFI, type Quality } from './network';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(initPhysics);

const roomOf = (net: Network): Room => [...net.rooms.values()][0];
const serverOf = (net: Network): Race => roomOf(net)['race']!;
/** Two friends whose party has this rule. */
function party(harm: Harm, second: Quality = WIFI): { net: Network; a: Friend; b: Friend } {
  const net = new Network();
  const [a, b] = [new Friend(net, HOME, 'jeep'), new Friend(net, second, 'truck')];
  a.link.open();
  net.run(1);
  b.link.open(a.link.lobby!.code);
  net.run(1);
  b.link.pickHarm(harm);
  net.run(0.5);
  expect(a.link.lobby!.harm).toBe(harm);
  a.link.ready();
  b.link.ready();
  net.run(6 + INTRO / PACE);
  return { net, a, b };
}

test('one friend sets the rule, and it counts for both and for the server', () => {
  for (const [harm, hurts, fells] of [['full', true, true], ['off', false, false]] as const) {
    const { net, a, b } = party(harm);
    for (const race of [a.race!, b.race!, serverOf(net)]) expect([race.harm, race.fells]).toEqual([hurts, fells]);
    // Nobody can change it in the middle of a race.
    a.link.pickHarm('looks');
    net.run(0.5);
    expect(b.link.lobby!.harm).toBe(harm);
  }
});

test('everybody hears how badly an engine and an axle have suffered', () => {
  const { net, a, b } = party('full');
  net.run(5);
  Object.assign(a.race!.racers[a.you].vehicle.harm, { engine: 0.6, bent: -0.57, calm: 0 });
  net.run(0.6);
  for (const race of [b.race!, serverOf(net)]) {
    expect(race.racers[a.you].vehicle.harm.engine).toBeCloseTo(0.6, 0);
    expect(race.racers[a.you].vehicle.harm.engine).toBeGreaterThan(0.4);
    expect(race.racers[a.you].vehicle.harm.bent).toBeLessThan(-0.4);
  }
});

test('a tree that a friend knocks over comes down on every screen', () => {
  for (const quality of [HOME, MOBILE]) {
    const { net, a, b } = party('looks', quality);
    net.run(4);
    const race = b.race!;
    const { track } = race;
    const trees = race.props.flatMap((p, i) => (woodOf(p) && p.scale < 1.3 && [3, 6, 9, 12].every((d) => Math.abs(track.heightAt(p.x, p.z - d) - p.y) < 0.6)
      && race.props.every((q) => q === p || Math.abs(q.x - p.x) > 4 || q.z > p.z + 6 || q.z < p.z - 14) ? [i] : [])).slice(0, 10);
    // Now and then a hard hit puts them back on the road before the next tree, so there are more trees than it takes.
    const v = race.racers[b.you].vehicle;
    b.thumbs = (r) => Object.assign(r.controls, { throttle: 0, brake: 0, steer: 0 });
    let fell = 0;
    for (const i of trees) {
      const p = race.props[i];
      v.place({ x: p.x, y: track.heightAt(p.x, p.z - 12) + 0.9, z: p.z - 12 }, 0, 0);
      net.run(0.6);
      v.body.setLinvel({ x: 0, y: 0, z: 24 }, true);
      net.run(1.6);
      if (!race.broken.has(i)) continue;
      fell++;
      expect(serverOf(net).broken.has(i)).toBe(true);
      expect(a.race!.broken.has(i)).toBe(true);
    }
    expect(fell).toBeGreaterThan(3);
  }
});
