import type { Rail } from '../railway';
import type { Roof } from '../roofs';
import type { MapData, Net } from './map';
import { beside, byRails, crossings, HALF, LAP, PLACES, START, type Place } from './runawayroute';
import { runawayLand } from './runawayland';
import { builtWalls, POLES, runawayProps } from './runawayscene';
import { COAL, MAIN, runawayWays, YARD } from './runawayways';
import { runawayRoofs, runawaySolids } from './runawayworks';
import { TEXT } from '../../text';

/**
 * Three laps of a red canyon with a railway in it. A long freight train crosses the main road twice in every lap. People race it
 * to the crossing, leap over it from the edge of a mesa, and drive below its high bridge through a gorge. In the last lap it is so fast that it jumps the rails.
 */

let net: Net | null = null;
let rail: Rail | null = null;
let roofs: Roof[] | null = null;
let solids: Float32Array[] | null = null;

/** Where a place of the main road counts in the race. A road that cuts its corners is a bit shorter than the lap line, so that is some metres away from `d`. */
function measured(d: number): number {
  const way = runawayWays().find((w) => w.name.startsWith('main') && PLACES[w.from as Place] <= d && d < (PLACES[w.to as Place] || LAP))!;
  const [from, to] = [PLACES[way.from as Place], PLACES[way.to as Place] || LAP];
  const [x, z] = beside(d, 0);
  let [long, near, at] = [0, Infinity, 0];
  way.points.forEach(([a, b], i) => {
    if (i) long += Math.hypot(a - way.points[i - 1][0], b - way.points[i - 1][1]);
    const far = Math.hypot(a - x, b - z);
    if (far < near) [near, at] = [far, long];
  });
  return from + (at / long) * (to - from);
}

export const runaway: MapData = {
  ...TEXT.maps.runaway,
  skulls: 2,
  weather: 'rain',
  also: ['hardcore', 'rally'],
  half: HALF,
  folds: true,
  look: 'runaway',
  get net() {
    return (net ??= { loop: true, ways: runawayWays(), places: { ...PLACES, [YARD]: 0 }, finish: LAP });
  },
  get rail() {
    return (rail ??= { crossings: [crossings().east, crossings().west].map(({ d, u }) => ({ s: measured(d), u })), coal: COAL });
  },
  get roofs() {
    return (roofs ??= runawayRoofs());
  },
  main: { points: [], half: MAIN },
  branches: [],
  river: [],
  cliff: [-165, 268, 30],
  startS: START,
  land: runawayLand,
  // The bed of the rails is gravel.
  ground: ({ x, z, road }) => [0, 1 - road, Math.abs(byRails(x, z)[1]) < 4.5 ? 1 : 0],
  surface: () => 'dirt',
  lies: () => ({}),
  grip: () => 1.1,
  strips: [],
  scatter: runawayProps,
  shapes: { pole: { solid: 'trunk', radius: POLES.r, half: POLES.high / 2, lift: POLES.high / 2 }, signal: { solid: 'breaks' } },
  get solids() {
    return (solids ??= [...runawaySolids(), ...builtWalls()]);
  },
};
