import { SURFACES, type Hold, type SurfaceName } from '../surfaces';
import type { Arena, Block } from '../arena';
import { noise, smoothstep } from '../noise';
import type { Real } from '../real';
import { curve } from '../track';
import type { Ground, MapData, P, Patch, Puddle } from './map';

/**
 * A track for trying out how cars slide, with a row of bends on every kind of ground, and a wide place to crash on beside it. Like the test yard it is not on the menu, and the live game cannot open it.
 */
const HALF: [number, number] = [372, 370];
/** How high the road is at the start, and where the land begins to climb. */
const GROUND = 5;
const FLAT: [number, number] = [348, 346];

/** The same in the live game, before all maps had the same surfaces. Snow, mud and ice are those of Snow Park. */
export const LIVE: Record<SurfaceName, Hold> = {
  ...SURFACES,
  gravel: { grip: 0.72, peak: 0.19, keep: 0.82, drag: 0, help: 0 },
  sand: { grip: 0.71, peak: 0.19, keep: 0.81, drag: 0, help: 0 },
  snow: { grip: 0.86, peak: 0.22, keep: 0.85, drag: 0, help: 0 },
  mud: { grip: 0.66, peak: 0.34, keep: 0.95, drag: 0.7, help: 0 },
  ice: { grip: 0.46, peak: 0.14, keep: 0.76, drag: 0, help: 0 },
};

/**
 * As near to Dirt Rally as anybody outside can get, because the game hides its own table. Tarmac, gravel, snow and ice let go at the angles, and lose the hold, that
 * somebody who rebuilt its tyres after measured rally tyres gave them (Alternate Physics on overtake.gg). Gravel is 50 to 60% of tarmac there. Wet tarmac and dirt are
 * those of NGP, the physics of Richard Burns Rally: 1.105 and 0.855 against 1.3. Sand, mud, how much snow and ice hold on studs, and the drag are guesses.
 */
export const RALLY_GAME: Record<SurfaceName, Hold> = {
  tarmac: { grip: 1, peak: 0.14, keep: 0.75, drag: 0, help: 0 },
  wet: { grip: 0.85, peak: 0.14, keep: 0.72, drag: 0, help: 0 },
  gravel: { grip: 0.6, peak: 0.28, keep: 0.89, drag: 0.5, help: 0 },
  dirt: { grip: 0.66, peak: 0.28, keep: 0.89, drag: 0.3, help: 0 },
  sand: { grip: 0.5, peak: 0.3, keep: 0.9, drag: 1.2, help: 0 },
  snow: { grip: 0.45, peak: 0.27, keep: 0.9, drag: 0.6, help: 0 },
  mud: { grip: 0.48, peak: 0.24, keep: 0.75, drag: 1, help: 0 },
  ice: { grip: 0.35, peak: 0.22, keep: 0.85, drag: 0, help: 0 },
};
/**
 * A car set up the same way, whatever it weighs: the grip and the engine of a rally car. Keys give all of the gas, the brakes and the steering or none, and without the
 * help that Dirt Rally can give as well, it spins at every bend. So traction and stability control are on, and the brakes hardly lock the wheels on gravel.
 */
export const rallyGame = (r: Real, bike: boolean): Real => ({
  ...r, hp: Math.round(r.kg * 0.25), top: 200, grip: 1.45, keep: 0.85, peak: 1, launch: 0.6, traction: 0.9, brake: 6, stiff: 1, ...(bike ? {} : { front: 0.5, calm: 0.8, counter: 0.9, inertia: 1, high: 0.5 }),
});

/**
 * `grip` and `top` are those of the maps, for a car as it is in a race. `on` is for a car by its parts.
 */
export const PADS: Record<string, Ground & { name: string }> = {
  tarmac: { name: 'Tarmac', grip: 1, on: 'tarmac', colour: '#55585e', dust: '#a9adb3' },
  wet: { name: 'Wet tarmac', grip: 0.78, on: 'wet', colour: '#2f343c', dust: '#8d949c' },
  gravel: { name: 'Gravel', grip: 0.61, on: 'gravel', colour: '#8f8a82', dust: '#c4bbae' },
  dirt: { name: 'Dirt', grip: 1, on: 'dirt', colour: '#9a6238', dust: '#efb986' },
  sand: { name: 'Sand', grip: 0.58, top: 0.96, on: 'sand', colour: '#dcb673', dust: '#ecca94' },
  mud: { name: 'Mud', grip: 1, on: 'mud', colour: '#4a2c1a', sound: 'mud' },
  snow: { name: 'Snow', grip: 0.5, on: 'snow', colour: '#e6edf4', dust: '#f4f8fc', sound: 'snow' },
  ice: { name: 'Ice', grip: 0.27, on: 'ice', colour: '#8fcbe6', dust: '#e6f1f8', sound: 'ice' },
};
/** What lies beside the road. */
const GRASS = { grip: 0.7, top: 0.9 };

/**
 * The way round: a long straight, and then a row of bends on each ground, with a hairpin behind every row. Rows lie `z` metres up, and go to the right and to the left by
 * turns. Each bend is a place along the row, from 0 to 1, and how many metres it swings out. Odd rows swing up, and even ones down, so that they stay apart.
 */
const ROWS: { ground: string; z: number; bends: [at: number, out: number][] }[] = [
  // Fast bends that flow into each other.
  { ground: 'tarmac', z: 300, bends: [[0.05, 0], [0.24, 24], [0.43, 0], [0.62, 26], [0.81, 2], [0.95, 0]] },
  // Two chicanes.
  { ground: 'wet', z: 250, bends: [[0.04, 0], [0.18, 0], [0.3, 22], [0.44, 22], [0.56, 0], [0.68, 0], [0.8, 22], [0.95, 4]] },
  // A quick slalom.
  { ground: 'gravel', z: 166, bends: [[0.04, 0], [0.18, 20], [0.33, 0], [0.48, 20], [0.63, 0], [0.78, 20], [0.94, 0]] },
  // Corners round a block, with a short straight between them.
  { ground: 'dirt', z: 116, bends: [[0.03, 0], [0.14, 2], [0.22, 28], [0.4, 30], [0.48, 2], [0.6, 2], [0.68, 28], [0.84, 28], [0.94, 2]] },
  // Long bends, to hold one slide for as long as possible.
  { ground: 'sand', z: 24, bends: [[0.04, 0], [0.16, 20], [0.3, 32], [0.44, 18], [0.56, 0], [0.7, 14], [0.84, 24], [0.96, 2]] },
  // A slalom that gets tighter.
  { ground: 'mud', z: -26, bends: [[0.03, 0], [0.22, 24], [0.41, 0], [0.57, 20], [0.72, 0], [0.85, 16], [0.97, 2]] },
  // Bends that open up, one after the other.
  { ground: 'snow', z: -112, bends: [[0.03, 0], [0.16, 18], [0.3, 0], [0.48, 24], [0.68, 0], [0.9, 16], [0.98, 4]] },
  // Gentle ones, which are hard enough here.
  { ground: 'ice', z: -162, bends: [[0.04, 0], [0.26, 20], [0.5, 0], [0.74, 22], [0.96, 4]] },
];
/** The left and the right end of the rows. */
const ENDS = [-20, 290];
const LAP: [x: number, z: number][] = [
  [-110, -75], [-110, 20], [-110, 120], [-110, 210], [-104, 262], [-84, 292],
  ...ROWS.flatMap(({ z, bends }, i): [number, number][] => {
    const [from, to] = i % 2 ? [ENDS[1], ENDS[0]] : ENDS;
    const [side, up] = [i % 2 ? -1 : 1, i % 2 ? -1 : 1];
    const row = bends.map(([at, out]): [number, number] => [from + (to - from) * at, z + out * up]);
    const next = ROWS[i + 1];
    if (!next) return row;
    const [mid, half] = [(z + next.z) / 2, (z - next.z) / 2];
    // The hairpin to the next row. The wide ones are half round, and the narrow ones are tight.
    return [...row, [to + side * half * 0.8, mid + half * 0.72], [to + side * half * 1.15, mid], [to + side * half * 0.8, mid - half * 0.72]];
  }),
  [-62, -172], [-96, -152], [-109, -118],
];
/** Half of the width of the road, in metres. */
export const LAP_HALF = 8;
/** The middle of the road, as a line of points about two metres apart that ends where it begins. Its hills are gentle. */
const WAY: P[] = (() => {
  const round = curve(LAP.map(([x, z]): P => [x, z, 0]), true);
  const n = round.length;
  const high = (i: number): number => GROUND + 1.6 * (1 - Math.cos((i / n) * Math.PI * 10)) + 0.8 * Math.sin((i / n) * Math.PI * 24);
  return [...round, round[0]].map(([x, z], i): P => [x, z, high(i % n)]);
})();
export const LONG = WAY.reduce((l, p, i) => (i ? l + Math.hypot(p[0] - WAY[i - 1][0], p[1] - WAY[i - 1][1]) : 0), 0);
export const LINE: { x: number; z: number }[] = WAY.slice(0, -1).map(([x, z]) => ({ x, z }));
/** How far along the way round the end of the hairpin behind each row is, in metres. */
const ROUND: [ground: string, from: number][] = ROWS.map(({ ground, z }, i) => {
  if (!i) return [ground, 0];
  const at = [ENDS[i % 2], z];
  let [far, best, where] = [0, Infinity, 0];
  WAY.forEach((p, k) => {
    if (k) far += Math.hypot(p[0] - WAY[k - 1][0], p[1] - WAY[k - 1][1]);
    const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (d < best) [best, where] = [d, far];
  });
  return [ground, where];
});
// The straight is tarmac again.
ROUND.push(['tarmac', LONG - 45]);
const patches: Patch[] = ROUND.map(([ground, from], i) => ({ ground, from, to: ROUND[i + 1]?.[1] ?? LONG, fade: 5 }));
/** Each stretch of the road with its ground, by its place in `LINE`. */
export const STRETCHES = patches.map(({ ground, from, to }) => ({ ground, from: Math.round((from / LONG) * LINE.length), to: Math.round((to / LONG) * LINE.length) }));

/** The wide place beside the straight: how far it reaches along Z, and half of its width. */
export const PAD = { x: -180, from: -30, to: 220, half: 34 };
const wall = (x: number, z: number, yaw: number, wide: number, high: number, deep: number, look: Block['look']): Block => ({ x, y: GROUND + high - 0.3, z, yaw, size: [wide, high, deep], look });
/** What stands there to crash into: a wall, a block of concrete, and a narrow post. */
const blocks: Block[] = [
  wall(-180, 206, 0, 9, 1.6, 0.8, 'stone'), wall(-203, 130, 0.5, 1.8, 1.1, 1.8, 'stone'), wall(-161, 160, 0, 0.35, 2.4, 0.35, 'metal'),
];

/** What lies along the inside of the hairpins, from this far inside the edge of the lap to this far outside it. Two tyres in it pull the car round. */
export const SPOTS: Record<'puddle', Puddle> = { puddle: { name: 'Puddle', grip: 0.7, drag: 8, water: true } };
export const REACHES = [2, 2.2];
/** Where they lie: a stretch of `LINE`, and the side of it that the bend goes to. It is 1 for the left. */
export const INSIDE: { from: number; to: number; side: 1 | -1; what: keyof typeof SPOTS }[] = (() => {
  const n = LINE.length;
  const head = (i: number): number => Math.atan2(LINE[(i + 2) % n].x - LINE[i % n].x, LINE[(i + 2) % n].z - LINE[i % n].z);
  const bend = LINE.map((_, i) => {
    const d = head(i + 7) - head(i + n - 7);
    return Math.atan2(Math.sin(d), Math.cos(d));
  });
  const out: { from: number; to: number; side: 1 | -1; what: keyof typeof SPOTS }[] = [];
  for (let i = 0; i < n; i++) {
    const side = bend[i] > 0 ? 1 : -1;
    if (Math.abs(bend[i]) < 0.5) continue;
    const last = out.at(-1);
    if (last && last.to === i - 1 && last.side === side) last.to = i;
    else out.push({ from: i, to: i, side, what: 'puddle' });
  }
  // Only in the hairpins, so that the other bends are about the ground alone.
  return out.filter((s) => s.to - s.from > 20 && !STRETCHES.some((q) => ['snow', 'ice'].includes(q.ground) && s.to > q.from && s.from < q.to));
})();
/** The left of the way round at this point of `LINE`. */
export function leftOf(i: number): [x: number, z: number] {
  const n = LINE.length;
  const [a, b] = [LINE[(i + n - 1) % n], LINE[(i + 1) % n]];
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  return [(b.z - a.z) / l, -(b.x - a.x) / l];
}
function spot(x: number, z: number): Puddle | null {
  for (const { from, to, side, what } of INSIDE) for (let i = from; i <= to; i++) {
    const [dx, dz] = [x - LINE[i].x, z - LINE[i].z];
    if (dx * dx + dz * dz > 200) continue;
    const [lx, lz] = leftOf(i);
    const across = (dx * lx + dz * lz) * side - LAP_HALF;
    if (Math.abs(dx * lz - dz * lx) < 1.6 && across > -REACHES[0] && across < REACHES[1]) return SPOTS[what];
  }
  return null;
}

/** Circles to go round, by their radius. */
export const CIRCLES = { x: PAD.x, z: 20, radii: [12, 20, 30] };
export const DRIFT_START = { x: -110, z: -60, yaw: 0 };

const rim = (x: number, z: number): number => Math.max(Math.abs(x) - FLAT[0], Math.abs(z) - FLAT[1]) - 4;
const arena: Arena = {
  plays: ['test'],
  lone: true,
  look: 'yard',
  bases: [{ x: -110, z: -60, yaw: 0, radius: 8 }, { x: -110, z: 60, yaw: Math.PI, radius: 8 }],
  kind: (x, z) => (rim(x, z) > 3 ? 'wall' : 'open'),
  crossings: [],
  blocks,
  vents: [],
  ramps: [],
  floods: [],
  flood: 0,
};
const mud = STRETCHES.find((p) => p.ground === 'mud')!;
const muddy = LINE.slice(mud.from, mud.to);

export const drift: MapData = {
  name: 'Drift yard',
  line: 'Only for trying things out.',
  half: HALF,
  arena,
  net: {
    ways: [
      { name: 'round', mark: 'none', from: 'start', to: 'end', half: LAP_HALF, bank: 5, points: WAY, patches },
      { name: 'pad', mark: 'none', from: 'south', to: 'north', half: PAD.half, bank: 4, ground: 'tarmac', points: Array.from({ length: (PAD.to - PAD.from) / 2 + 1 }, (_, i): P => [PAD.x, PAD.from + i * 2, GROUND]) },
    ],
    places: { start: 0, end: LONG, south: 0, north: PAD.to - PAD.from },
    finish: LONG,
  },
  grounds: PADS,
  wild: GRASS,
  spot,
  main: { points: [], half: 10 },
  branches: [],
  river: [],
  startS: 20,
  land: (x, z) => GROUND + 1.5 + noise(x / 40, z / 40) * 2.2 + 18 * smoothstep(0, 16, rim(x, z)),
  ground: ({ x, z, road }) => [road > 0 && muddy.some((p) => Math.hypot(p.x - x, p.z - z) < LAP_HALF + 1) ? 1 : 0, 0, 0],
  surface: () => 'dirt',
  strips: [],
  scatter: ({ r, roadDist, add, put }) => {
    // Some stand on the pad, to see what a crash into them does.
    [50, 90].forEach((z, i) => put(i ? 'pine' : 'tree', PAD.x - 26, z, 0));
    for (let i = 0; i < 2200; i++) {
      const [x, z] = [(r() * 2 - 1) * FLAT[0], (r() * 2 - 1) * FLAT[1]];
      const far = roadDist(x, z);
      if (far > 7 && noise(x / 30 + 9, z / 30) > -0.1) add(r() < 0.5 ? 'pine' : r() < 0.7 ? 'tree' : 'bush', x, z, 0.8 + r() * 0.5, 0.1);
    }
  },
};
