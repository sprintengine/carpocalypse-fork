import { widthAt } from '../course';
import { nearestOf } from '../nearest';
import { fbm } from '../noise';
import type { Roof } from '../roofs';
import { along, block, circles, farOf, type Spot } from './along';
import type { Scatter, Way } from './map';
import { byRails, crossings, HALF, onRails, RAIL_Y } from './runawayroute';
import { CUT, runawayWays } from './runawayways';

/**
 * What stands beside the roads of Runaway Train: the walls of the mine, the bridges that carry the rails over the dips, and the
 * boulders and plants of the canyon. Whoever draws them should use the same numbers, so that everything is solid where it looks solid.
 */

/** The mine goes through a tunnel of timber along its road, from here to so many metres before its end, where the main road comes close. Its walls stand between `half` and `out` metres from the middle of the road, and its roof lies `high` metres above it. */
export const MINE = { road: 'mine', from: 62, before: 142, half: CUT + 0.9, out: CUT + 1.7, high: 6.5, piece: 8 };
/** The bridges of the rails over the dips: half of their width, and how thick they are. */
export const TRESTLE = { half: 2.4, thick: 0.9 };
/**
 * High walls of boards, always on the right of a road, where a rail would not hold whoever is fast. Behind their holes the bridges of
 * planks bend away from the way that people fly, from `before` metres before the landing on. The rim road bends just before its leap, and `rim` says how far along that is.
 * Every wall begins `flare` metres further out, so that nobody drives against its end.
 */
export const GUARD = { before: 8, rim: [58, 170], flare: 2.5, high: 2.6, thick: 0.4 };
/** So much ground beside every road, and beside the rails, stays free of anything solid, in metres. */
export const ROOM = 5;

const alongWay = (name: string): { at: (d: number) => Spot; long: number } => {
  const { points } = runawayWays().find((w) => w.name === name)!;
  return { at: along(points), long: farOf(points)[points.length - 1] };
};
/** Where the walls of the mine begin and end along its road. */
export const mineEnds = (): [from: number, to: number] => [MINE.from, alongWay(MINE.road).long - MINE.before];

/** Where the rails go over a road that dives below them, in metres along the rails. */
export function railBridges(): { name: string; from: number; to: number }[] {
  return [['underpass', crossings().east.u], ['culvert', crossings().west.u]].map(([name, u]) => {
    const way = runawayWays().find((w) => w.name === name)!;
    // The bed of the rails is as high as the road nine metres beside its edge.
    const open = (at: number): boolean => { const p = onRails(at); return way.points.some(([x, z, y]) => y < RAIL_Y - 3 && Math.hypot(x - p.x, z - p.z) < way.half + 9); };
    const on: number[] = [];
    for (let at = +u - 120; at < +u + 120; at++) if (open(at)) on.push(at);
    return { name: `${name}`, from: on[0] - 1, to: on[on.length - 1] + 1 };
  });
}

/** Whether a post stands on the end of such a bridge, on one side of the rails. The planks of a crossing can begin right there, and then none stands in the way. */
export function hasPost(u: number, side: number): boolean {
  const p = onRails(u);
  const [x, z] = [p.x - p.tz * side * 3, p.z + p.tx * side * 3];
  return runawayWays().every((w) => w.points.every(([a, b, y]) => y < RAIL_Y - 2 || y > RAIL_Y + 3 || Math.hypot(a - x, b - z) > w.half + 3));
}

/** The walls of boards, as the places along the edge of the road where their pieces begin and end. */
export function guards(): Spot[][] {
  const wall = (w: Way, from: number, to: number): Spot[] => {
    const at = along(w.points);
    const n = Math.ceil((to - from) / 8);
    return Array.from({ length: n + 1 }, (_, i): Spot => {
      const d = from + ((to - from) * i) / n;
      const [p, off] = [at(d), widthAt(w, d) + 0.2 + (i ? 0 : GUARD.flare)];
      return { ...p, x: p.x - p.tz * off, z: p.z + p.tx * off };
    });
  };
  const ways = runawayWays();
  const rim = ways.find((w) => w.name === 'rim road')!;
  return [...ways.filter((w) => w.deck && w.gap).map((w) => wall(w, w.gap!.d + w.gap!.length - GUARD.before, w.deck![1])), wall(rim, GUARD.rim[0], GUARD.rim[1])];
}

/** Everything solid that belongs to one place. */
export function runawaySolids(): Float32Array[] {
  const out: Float32Array[] = [];
  const { at } = alongWay(MINE.road);
  const [from, to] = mineEnds();
  const n = Math.ceil((to - from) / MINE.piece);
  const spot = (i: number): Spot => at(from + ((to - from) * i) / n);
  for (let i = 0; i < n; i++) for (const side of [-1, 1]) out.push(block(spot(i), spot(i + 1), side * MINE.half, side * MINE.out, -2, MINE.high));
  for (const line of guards()) line.slice(1).forEach((b, i) => out.push(block(line[i], b, 0, GUARD.thick, -0.9, GUARD.high)));
  const rail = (u: number): Spot => ({ ...onRails(u), y: RAIL_Y });
  for (const { from: a, to: b } of railBridges()) {
    const pieces = Math.ceil((b - a) / 6);
    for (let i = 0; i < pieces; i++) out.push(block(rail(a + ((b - a) * i) / pieces), rail(a + ((b - a) * (i + 1)) / pieces), -TRESTLE.half, TRESTLE.half, -TRESTLE.thick, -0.05));
    // The feet of stone on both ends, and the posts on them.
    for (const u of [a, b]) {
      out.push(block(rail(u - 1.2), rail(u + 1.2), -3.3, 3.3, -9, -1.3));
      for (const side of [-1, 1]) if (hasPost(u, side)) out.push(block(rail(u - 1.2), rail(u + 1.2), side * 2.55, side * 3.45, -1.45, 1.2));
    }
  }
  return out;
}

/** Nothing falls into the mine, onto the bridges of planks, or onto a crossing. */
export function runawayRoofs(): Roof[] {
  const mine = circles(alongWay(MINE.road).at, ...mineEnds(), MINE.out);
  const decks = runawayWays().filter((w) => w.deck).flatMap((w) => circles(along(w.points), ...w.deck!, w.half + 2));
  const rails = Object.values(crossings()).map(({ u }) => { const { x, z } = onRails(u); return { x, z, r: 12 }; });
  return [...mine, ...decks, ...rails];
}

/** Boulders, dry bushes and cactuses. They stand beside the roads and the rails, and never near them. */
export function runawayScatter({ track, r, add, slope }: Scatter): void {
  const roads = track.routes.flatMap((q) => q.samples);
  const near = nearestOf(roads.map((p) => [p.x, p.z]), roads.map((p) => p.half));
  for (let i = 0; i < 9000; i++) {
    const [x, z] = [(r() * 2 - 1) * (HALF[0] - 12), (r() * 2 - 1) * (HALF[1] - 12)];
    const [pick, size] = [r(), r()];
    const p = roads[near(x, z)];
    // Whoever leaps comes down beside the road now and then.
    const edge = Math.hypot(p.x - x, p.z - z) - p.half - (p.solid ? 0 : 8);
    const rails = Math.abs(byRails(x, z)[1]) - TRESTLE.half;
    // Nobody ever sees the ground so far away from every road.
    if (edge > 90 || slope(x, z) > 0.62) continue;
    if (pick < 0.05) {
      if (Math.min(edge, rails) > ROOM) add('cactus', x, z, 0.8 + size * 0.7);
    } else if (pick < 0.14) {
      const wide = 0.6 + size * size * 3.2;
      if (Math.min(edge, rails) > ROOM + wide * 1.3) add('rock', x, z, wide, 0.3);
    } else if (pick < 0.24 && fbm(x * 0.03, z * 0.03) > -0.1 && edge > 2 && rails > 1.5) add('bush', x, z, 0.5 + size * 0.6);
  }
}
