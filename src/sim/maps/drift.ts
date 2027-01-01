import { SURFACES, type Hold, type SurfaceName } from '../surfaces';
import type { Arena, Block } from '../arena';
import { noise, smoothstep } from '../noise';
import { curve } from '../track';
import type { Ground, MapData, P, Patch, Puddle } from './map';

/**
 * A little track for trying out how cars slide, with every kind of ground on the way round, and a wide place to crash on beside it. It has the
 * shape of the test of the crashes. Like the test yard it is not on the menu, and the live game cannot open it.
 */
const HALF: [number, number] = [250, 340];
/** How high the road is at the start, and where the land begins to climb. */
const GROUND = 5;
const FLAT: [number, number] = [226, 316];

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

/** The way round: a long straight, a wide bend, a hairpin, and bends that follow each other. */
const LAP: [x: number, z: number][] = [
  [-110, -150], [-110, -50], [-110, 30], [-110, 130], [-108, 210], [-88, 270], [-40, 296], [30, 294], [96, 286], [128, 250], [104, 216], [50, 202], [0, 182], [-20, 146], [10, 116], [70, 120],
  [130, 134], [182, 110], [196, 56], [166, 16], [110, 20], [50, 40], [-10, 28], [-36, -14], [-4, -50], [60, -46], [120, -44], [160, -76], [146, -126], [104, -172], [50, -210], [0, -250], [-46, -286], [-92, -286], [-110, -240],
];
/** Half of the width of the road, in metres. */
export const LAP_HALF = 8;
/** Where each ground begins on the way round, in metres. The first straight is long enough to get fast on. */
const ROUND: [ground: string, from: number][] = [['tarmac', 0], ['wet', 398], ['gravel', 626], ['dirt', 883], ['sand', 1130], ['mud', 1330], ['snow', 1491], ['ice', 1681], ['tarmac', 1850]];
/** The middle of the road, as a line of points about two metres apart that ends where it begins. Its hills are gentle. */
const WAY: P[] = (() => {
  const round = curve(LAP.map(([x, z]): P => [x, z, 0]), true);
  const n = round.length;
  const high = (i: number): number => GROUND + 1.6 * (1 - Math.cos((i / n) * Math.PI * 6)) + 0.8 * Math.sin((i / n) * Math.PI * 14);
  return [...round, round[0]].map(([x, z], i): P => [x, z, high(i % n)]);
})();
export const LONG = WAY.reduce((l, p, i) => (i ? l + Math.hypot(p[0] - WAY[i - 1][0], p[1] - WAY[i - 1][1]) : 0), 0);
export const LINE: { x: number; z: number }[] = WAY.slice(0, -1).map(([x, z]) => ({ x, z }));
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

/** What lies along the inside of the tight bends, from this far inside the edge of the lap to this far outside it. Two tyres in it pull the car round. */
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
  return out.filter((s) => s.to - s.from > 4 && !STRETCHES.some((q) => ['snow', 'ice'].includes(q.ground) && s.to > q.from && s.from < q.to));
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
export const DRIFT_START = { x: -110, z: -220, yaw: 0 };

const rim = (x: number, z: number): number => Math.max(Math.abs(x) - FLAT[0], Math.abs(z) - FLAT[1]) - 4;
const arena: Arena = {
  plays: ['test'],
  lone: true,
  look: 'yard',
  bases: [{ x: -110, z: -220, yaw: 0, radius: 8 }, { x: -110, z: 60, yaw: Math.PI, radius: 8 }],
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
  startS: 50,
  land: (x, z) => GROUND + 1.5 + noise(x / 40, z / 40) * 2.2 + 18 * smoothstep(0, 16, rim(x, z)),
  ground: ({ x, z, road }) => [road > 0 && muddy.some((p) => Math.hypot(p.x - x, p.z - z) < LAP_HALF + 1) ? 1 : 0, 0, 0],
  surface: () => 'dirt',
  strips: [],
  scatter: ({ r, roadDist, add, put }) => {
    // Some stand on the pad, to see what a crash into them does.
    [50, 90].forEach((z, i) => put(i ? 'pine' : 'tree', PAD.x - 26, z, 0));
    for (let i = 0; i < 1200; i++) {
      const [x, z] = [(r() * 2 - 1) * FLAT[0], (r() * 2 - 1) * FLAT[1]];
      const far = roadDist(x, z);
      if (far > 7 && noise(x / 30 + 9, z / 30) > -0.1) add(r() < 0.5 ? 'pine' : r() < 0.7 ? 'tree' : 'bush', x, z, 0.8 + r() * 0.5, 0.1);
    }
  },
};
