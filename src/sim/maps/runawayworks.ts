import { widthAt } from '../course';
import { nearestOf } from '../nearest';
import { fbm } from '../noise';
import type { Roof } from '../roofs';
import { along, block, circles, farOf, type Spot } from './along';
import type { Scatter, Way } from './map';
import { inGorge } from './runawaygorge';
import { byRails, crossings, HALF, onRails, RAIL_Y, railLength } from './runawayroute';
import { CUT, runawayWays } from './runawayways';

/**
 * What stands beside the roads of Runaway Train: the walls of the mine, the bridges that carry the rails over the dips, and the
 * boulders and plants of the canyon. Whoever draws them should use the same numbers, so that everything is solid where it looks solid.
 */

/** The mine goes through a tunnel of timber along its road, from here to so many metres before its end. Its walls stand between `half` and `out` metres from the middle of the road, and its roof lies `high` metres above it. */
export const MINE = { road: 'mine', from: 34, before: 74, half: CUT + 0.9, out: CUT + 1.7, high: 7.5, piece: 4 };
/** The bridges of the rails over the dips: half of their width, and how thick they are. */
export const TRESTLE = { half: 2.4, thick: 0.9 };
/** High walls of boards on the outside of bends, where a rail would not hold whoever is fast: from where to where along which road, and on which side, -1 for the left one. Every wall begins `flare` metres further out, so that nobody drives against its end. It is `solid` metres thick for whoever hits it fast. */
export const GUARD = { walls: [{ road: 'ford', from: 32, to: 76, side: -1 }, { road: 'ford', from: 82, to: 132, side: 1 }, { road: 'main 2', from: 86, to: 128, side: 1 }, { road: 'main 5', from: 241, to: 305, side: 1 }, { road: 'main 5', from: 110, to: 188, side: -1 }, { road: 'main 6', from: 128, to: 200, side: 1 }, { road: 'main 7', from: 168, to: 218, side: 1 }, { road: 'rim road', from: 118, to: 168, side: 1 }, { road: 'big drop', from: 246, to: 300, side: -1 }, { road: 'main 4', from: 206, to: 246, side: 1 }, { road: 'flyover', from: 142, to: 196, side: -1 }, { road: 'mine', from: 28, to: 50, side: 1 }, { road: 'main 3', from: 24, to: 74, side: 1 }, { road: 'main 1', from: 150, to: 188, side: -1 }, { road: 'main 8', from: 78, to: 112, side: 1 }, { road: 'trestle', from: 44, to: 84, side: -1 }, { road: 'trestle', from: 110, to: 135, side: 1 }], flare: 2.5, high: 2.6, thick: 0.4, solid: 1.4 };
/** So much ground beside every road, and beside the rails, stays free of anything solid, in metres. */
export const ROOM = 5;

const alongWay = (name: string): { at: (d: number) => Spot; long: number } => {
  const { points } = runawayWays().find((w) => w.name === name)!;
  return { at: along(points), long: farOf(points)[points.length - 1] };
};
/** Where the walls of the mine begin and end along its road. */
export const mineEnds = (): [from: number, to: number] => [MINE.from, alongWay(MINE.road).long - MINE.before];

/** Where the rails go over the gorge, in metres along the rails. */
export function railBridges(): { name: string; from: number; to: number }[] {
  const on: number[] = [];
  for (let u = 0; u < railLength(); u++) { const { x, z } = onRails(u); if (inGorge(x, z)) on.push(u); }
  return [{ name: 'gorge', from: on[0] - 1, to: on[on.length - 1] + 1 }];
}

/** Whether a post stands on the end of such a bridge, on one side of the rails. The planks of a crossing can begin right there, and then none stands in the way. */
export function hasPost(u: number, side: number): boolean {
  const p = onRails(u);
  const [x, z] = [p.x - p.tz * side * 3, p.z + p.tx * side * 3];
  return runawayWays().every((w) => w.points.every(([a, b, y]) => y < RAIL_Y - 2 || y > RAIL_Y + 3 || Math.hypot(a - x, b - z) > w.half + 3));
}

/** The walls of boards, as the places along the edge of the road where their pieces begin and end. */
export function guards(): Spot[][] {
  const wall = (w: Way, from: number, to: number, side: number): Spot[] => {
    const at = along(w.points);
    const n = Math.ceil((to - from) / 5);
    const line = Array.from({ length: n + 1 }, (_, i): Spot => {
      const d = from + ((to - from) * i) / n;
      const [p, off] = [at(d), side * (widthAt(w, d) + 0.2 + (i ? 0 : GUARD.flare))];
      // The outside of a wall is always on the right of its line.
      return { ...p, x: p.x - p.tz * off, z: p.z + p.tx * off, tx: p.tx * side, tz: p.tz * side };
    });
    return side > 0 ? line : line.reverse();
  };
  return GUARD.walls.map(({ road, from, to, side }) => wall(runawayWays().find((w) => w.name === road)!, from, to, side));
}

/** Everything solid that belongs to one place. */
export function runawaySolids(): Float32Array[] {
  const out: Float32Array[] = [];
  const { at } = alongWay(MINE.road);
  const [from, to] = mineEnds();
  const n = Math.ceil((to - from) / MINE.piece);
  const spot = (i: number): Spot => at(from + ((to - from) * i) / n);
  for (let i = 0; i < n; i++) for (const side of [-1, 1]) out.push(block(spot(i), spot(i + 1), side * MINE.half, side * MINE.out, -2, MINE.high));
  for (const line of guards()) line.slice(1).forEach((b, i) => out.push(block(line[i], b, 0, GUARD.solid, -0.9, GUARD.high)));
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
