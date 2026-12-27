import type { MapData } from './maps/map';
import { ember } from './maps/ember';
import { frost } from './maps/frost';
import { gulch } from './maps/gulch';
import { rng } from './noise';

/** A place that the hill goes to. */
export interface Spot { x: number; z: number }

/**
 * The places on each arena, on the side of the first team. Everything there is the same after half a turn, so each has a twin
 * that is as far from the second team. The first one lies between the two teams, as near to the middle as the ground allows,
 * because a rock or a geyser stands in the middle itself. `tests/hill.test.ts` looks whether the ground is good enough.
 */
export const HILLS = new Map<MapData, { middle: Spot; sides: Spot[] }>([
  [ember, { middle: { x: 7, z: 19 }, sides: [{ x: -16, z: 82 }, { x: -78, z: -72 }, { x: -76, z: -18 }, { x: -56, z: 62 }] }],
  [frost, { middle: { x: 0, z: -30 }, sides: [{ x: -14, z: 72 }, { x: -72, z: -66 }, { x: -74, z: 56 }, { x: -74, z: -12 }] }],
  [gulch, { middle: { x: -8, z: 44 }, sides: [{ x: -16, z: 96 }, { x: -36, z: -58 }, { x: -60, z: 76 }, { x: -64, z: -5 }] }],
]);
export const twinOf = ({ x, z }: Spot): Spot => ({ x: -x, z: -z });

/**
 * Where the hill goes in a match, one place after the other, and then from the start again. It begins and ends near the middle. In between it goes
 * to three places and their twins, and the team that was further away the first time is nearer the next time. Over the whole round neither team is nearer.
 * It follows from the seed alone, so the server has nothing to say about it.
 */
export function roundOf(map: MapData, seed: number): Spot[] {
  const { middle, sides } = HILLS.get(map)!;
  // It has random numbers of its own, so that the bots of a match stay as they are.
  const r = rng(seed ^ 0x51f15e);
  const left = [...sides];
  const three = Array.from({ length: 3 }, () => left.splice(Math.floor(r() * left.length), 1)[0]);
  const first = r() < 0.5;
  const pair = (s: Spot, own: boolean): Spot[] => (own ? [s, twinOf(s)] : [twinOf(s), s]);
  const [a, b, c] = three.map((s, i) => pair(s, first === (i % 2 === 0)));
  const [begin, end] = pair(middle, r() < 0.5);
  return [begin, ...a, ...b, ...c, end];
}
