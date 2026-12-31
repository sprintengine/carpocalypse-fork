import { clamp } from '../../noise';
import { nearestOf } from '../../nearest';
import { curve } from '../../track';
import type { Net, P, Way } from '../map';

/**
 * What was measured of a real place: its road, and how high the land is around it. The roads come from OpenStreetMap, by way
 * of Overture Maps, and the heights from the open terrain tiles on AWS. The road has been turned so that it runs along X.
 */
export interface Survey {
  half: number[];
  /** The land is given for every so many metres, in rows along Z that hold so many numbers each. */
  cell: number;
  rows: number;
  /** The middle of the road, for every five metres. */
  road: number[][];
  /** The heights in tenths of a metre. Only the first one is a height. Each of the others is how much more it is than the one before it. */
  land: number[];
}

/** A place that far beside the road counts as far away. */
const NEAR = 46;
/** The size of the squares that say whether the road is anywhere near, in metres. */
const BLOCK = 10;

/** One stage of a rally, before it gets its ground and its scenery. */
export interface Stage {
  half: [number, number];
  points: P[];
  /** The height of the real land. */
  land: (x: number, z: number) => number;
  /** How far the middle of the road is, which is Infinity further than `NEAR` metres away, how far along the road that is, and how high the road is there. */
  beside: (x: number, z: number) => { off: number; d: number; y: number };
  length: number;
}

const FAR = { off: Infinity, d: 0, y: 0 };

/** Prepares a survey for a map. `lift` is what the map adds to the real heights, on the road and beside it. */
export function stageOf({ half, cell, rows, road, land: steps }: Survey, lift: (x: number, z: number, y: number) => number = () => 0): Stage {
  const [halfX, halfZ] = half;
  const heights = new Float32Array(steps.length);
  let sum = 0;
  steps.forEach((s, i) => (heights[i] = (sum += s) / 10));
  const cols = steps.length / rows;
  const points = curve(road.map(([x, z, y]): P => [x, z, y + lift(x, z, y)]));
  const along = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));

  const wide = Math.ceil((halfZ * 2) / BLOCK) + 1;
  const close = new Uint8Array((Math.ceil((halfX * 2) / BLOCK) + 1) * wide);
  const reach = Math.ceil(NEAR / BLOCK) + 1;
  for (const [x, z] of points) {
    const [i, j] = [Math.floor((x + halfX) / BLOCK), Math.floor((z + halfZ) / BLOCK)];
    for (let a = Math.max(0, i - reach); a <= i + reach; a++) for (let b = Math.max(0, j - reach); b <= Math.min(wide - 1, j + reach); b++) close[a * wide + b] = 1;
  }
  const near = nearestOf(points);

  /** How much each of four neighbours counts for a place between the middle two. Their mix has no edges. */
  const [across, up] = [new Float64Array(4), new Float64Array(4)];
  /** The heights along one line across the land. */
  const row = new Float64Array(rows);
  let lastX = NaN;
  const weigh = (out: Float64Array, t: number): void => {
    out[0] = (1 - t) ** 3 / 6;
    out[1] = (3 * t ** 3 - 6 * t * t + 4) / 6;
    out[2] = (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6;
    out[3] = t ** 3 / 6;
  };
  return {
    half: [halfX, halfZ],
    points,
    length: along[along.length - 1],
    land: (x, z) => {
      const v = clamp((z + halfZ) / cell, 0, rows - 1.001);
      // The land is asked for row by row, so most places have the same X as the last one.
      if (x !== lastX) {
        const u = clamp((x + halfX) / cell, 0, cols - 1.001);
        const i = Math.floor(u);
        weigh(across, u - i);
        for (let b = 0; b < rows; b++) {
          row[b] = 0;
          for (let a = 0; a < 4; a++) row[b] += across[a] * heights[clamp(i + a - 1, 0, cols - 1) * rows + b];
        }
        lastX = x;
      }
      const j = Math.floor(v);
      weigh(up, v - j);
      const y = up[0] * row[Math.max(0, j - 1)] + up[1] * row[j] + up[2] * row[j + 1] + up[3] * row[Math.min(rows - 1, j + 2)];
      return y + lift(x, z, y);
    },
    beside: (x, z) => {
      const block = Math.floor((x + halfX) / BLOCK) * wide + Math.floor((z + halfZ) / BLOCK);
      if (!close[block]) return FAR;
      const i = near(x, z);
      return { off: Math.hypot(points[i][0] - x, points[i][1] - z), d: along[i], y: points[i][2] };
    },
  };
}

/** The road goes on so many metres behind the finish. */
const BEHIND = 130;
/** The one road of a stage, and the piece behind its finish. */
export function stageNet({ points, length }: Stage, way: Omit<Way, 'name' | 'mark' | 'from' | 'to' | 'points'>): Net {
  const finish = Math.round(length - BEHIND);
  let [cut, d] = [0, 0];
  while (d < finish) d += Math.hypot(points[cut + 1][0] - points[cut][0], points[++cut][1] - points[cut - 1][1]);
  const last: Omit<Way, 'name' | 'mark' | 'from' | 'to' | 'points'> = { half: way.half, bank: way.bank, ground: way.patches?.find((p) => p.to >= finish)?.ground ?? way.ground };
  return {
    places: { start: 0, line: d, end: length },
    finish: d,
    ways: [
      { ...way, name: 'stage', mark: 'none', from: 'start', to: 'line', points: points.slice(0, cut + 1) },
      { ...last, name: 'finish', mark: 'none', from: 'line', to: 'end', points: points.slice(cut) },
    ],
  };
}
