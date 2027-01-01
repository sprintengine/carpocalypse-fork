import { beforeAll, expect, test, vi } from 'vitest';
import { initPhysics } from '../src/sim/race';
import { mapsFor } from '../src/sim/maps';
import { gap, HOME, MOBILE, place, racing, WIFI } from './network';

// Racing on every map takes long, so these are not in link.test.ts. That way both files run at once.
vi.setConfig({ testTimeout: 120_000 });
beforeAll(async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

const share = (all: number[], part: number): number => all.sort((a, b) => a - b)[Math.floor(all.length * part)];

test.each(mapsFor('race'))('friends on bad connections see each other in the right place on %s', (map) => {
  const { net, friends } = racing([HOME, WIFI, MOBILE], map);
  net.run(3);
  const off: number[] = [];
  const jumps: number[] = [];
  const order: number[] = [];
  let was = new Map<string, { x: number; y: number; z: number }>();
  net.run(12, () => {
    const now = new Map<string, { x: number; y: number; z: number }>();
    friends.forEach((a, i) => friends.forEach((b, j) => {
      if (i === j) return;
      const p = place(b, i);
      now.set(`${i}${j}`, p);
      off.push(gap(p, place(a, i)));
      const old = was.get(`${i}${j}`);
      const { x, z } = b.race!.racers[i].vehicle.body.linvel();
      // How far it went without driving there.
      if (old) jumps.push(Math.max(0, gap(p, old) - Math.hypot(x, z) * 0.034));
    }));
    was = now;
    friends.slice(1).forEach((f) => f.race!.racers.slice(0, 3).forEach((r, i) => order.push(Math.abs(r.progress - friends[0].race!.racers[i].progress))));
  });
  expect(share(off, 0.5)).toBeLessThan(1.2);
  expect(share(off, 0.95)).toBeLessThan(5);
  expect(share(jumps, 0.99)).toBeLessThan(0.4);
  // In a tight pack a few metres are several places, and news of them takes a moment. Right after a crash it can be more, so this looks at the whole drive and not at one moment of it.
  expect(share(order, 0.99)).toBeLessThan(12);
});
