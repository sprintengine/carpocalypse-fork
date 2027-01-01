import { SURFACES, type Hold, type SurfaceName } from '../surfaces';
import type { Arena, Block } from '../arena';
import { noise, smoothstep } from '../noise';
import type { Ground, MapData, P, Patch, Puddle } from './map';

/**
 * A track for trying out how cars slide, with another kind of bends on every kind of ground, through the woods, and a wide place to crash on beside it. Like the test yard it is not on the menu, and the live game cannot open it.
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
  grass: { ...SURFACES.grass, grip: 0.7 },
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
const GRASS = { grip: 0.7, top: 0.9, on: 'grass' as const };

/** A corner of the way round: where two straight lines would meet, and how wide the bend is that joins them, in metres. */
type Corner = [x: number, z: number, radius: number];
/**
 * The way round, which begins on the long straight. Every ground has another kind of bend: square corners, long bends that go half round, hairpins, and bends that
 * flow into each other. Neighbours are far enough apart for a row of trees.
 */
const ROUTE: { ground: string; corners: Corner[] }[] = [
  // Square corners, and a wide bend out of them.
  { ground: 'tarmac', corners: [[-110, 315, 15], [-25, 315, 14], [-25, 236, 14], [50, 236, 32], [50, 318, 32]] },
  // Half round without a break, and then left and right.
  { ground: 'wet', corners: [[325, 318, 64], [325, 190, 64], [245, 190, 32], [200, 234, 32], [150, 188, 32]] },
  // Square corners round blocks.
  { ground: 'gravel', corners: [[95, 188, 14], [95, 110, 14], [170, 110, 14], [170, 150, 14], [235, 150, 14], [235, 95, 14]] },
  // Right and left at speed, and then hairpins.
  { ground: 'dirt', corners: [[325, 95, 30], [325, 45, 20], [255, 45, 38], [210, 8, 34], [160, 45, 38], [48, 45, 19], [48, 190, 19], [10, 190, 19], [10, 62, 19], [-28, 62, 19], [-28, 190, 19], [-66, 190, 19]] },
  // Long bends, to hold one slide for as long as possible.
  { ground: 'sand', corners: [[-66, -110, 55], [46, -110, 55], [46, -5, 32], [110, -5, 32]] },
  // Square corners again, which are wider apart.
  { ground: 'mud', corners: [[110, -66, 16], [180, -66, 16], [180, -30, 16], [250, -30, 16], [250, -92, 18], [325, -92, 24]] },
  // Bends that flow into each other.
  { ground: 'snow', corners: [[325, -165, 36], [245, -148, 40], [200, -200, 38], [150, -150, 38], [100, -200, 38], [50, -160, 34], [-10, -160, 36]] },
  // Gentle bends, and a long one after them.
  { ground: 'ice', corners: [[-10, -250, 42], [80, -250, 70], [150, -284, 70], [220, -250, 70], [325, -250, 37], [325, -325, 37]] },
  // Square corners, a hairpin, one very long bend, and left and right back to the straight.
  { ground: 'tarmac', corners: [[-55, -325, 15], [-55, -215, 19.5], [-95, -215, 19.5], [-95, -325, 15], [-145, -325, 15], [-145, -255, 15], [-235, -255, 15], [-235, -325, 15], [-325, -325, 32], [-325, -150, 62], [-255, -150, 30], [-215, -194, 30], [-165, -150, 32], [-110, -150, 36]] },
];
/** Half of the width of the road, in metres. */
export const LAP_HALF = 8;
/** How far apart the points of the road are, in metres. */
const STEP = 2;
/** The bends with the straight lines between them, and where each ground begins: in the middle of the line to its first bend. */
const [PATH, BEGINS] = (() => {
  const corners = ROUTE.flatMap((r) => r.corners);
  const first = ROUTE.map((_, i) => ROUTE.slice(0, i).reduce((n, r) => n + r.corners.length, 0));
  const turns = corners.map(([x, z, radius], i) => {
    const [a, b] = [corners[(i + corners.length - 1) % corners.length], corners[(i + 1) % corners.length]];
    const [into, out] = [Math.atan2(x - a[0], z - a[1]), Math.atan2(b[0] - x, b[1] - z)];
    const turn = Math.atan2(Math.sin(out - into), Math.cos(out - into));
    return { x, z, radius, into, out, turn, cut: radius * Math.tan(Math.abs(turn) / 2) };
  });
  // Two bends that do not both fit on the line between them get a little tighter.
  turns.forEach((t, i) => {
    const next = turns[(i + 1) % turns.length];
    const fits = Math.min(1, Math.hypot(next.x - t.x, next.z - t.z) / (t.cut + next.cut));
    for (const c of [t, next]) [c.radius, c.cut] = [c.radius * fits, c.cut * fits];
  });
  const path: [x: number, z: number][] = [];
  const begins: number[] = [];
  turns.forEach((t, i) => {
    const a = turns[(i + turns.length - 1) % turns.length];
    const [x0, z0] = [a.x + Math.sin(a.out) * a.cut, a.z + Math.cos(a.out) * a.cut];
    const [x1, z1] = [t.x - Math.sin(t.into) * t.cut, t.z - Math.cos(t.into) * t.cut];
    const line = Math.hypot(x1 - x0, z1 - z0);
    const straight = Math.round(line / STEP);
    // The first ground begins where the lap does.
    if (first.includes(i)) begins.push(i ? path.length + Math.round(straight / 2) : 0);
    for (let k = 0; k < straight; k++) path.push([x0 + ((x1 - x0) * k) / straight, z0 + ((z1 - z0) * k) / straight]);
    const side = Math.sign(t.turn);
    const [cx, cz] = [x1 + Math.cos(t.into) * t.radius * side, z1 - Math.sin(t.into) * t.radius * side];
    const round = Math.max(1, Math.round((Math.abs(t.turn) * t.radius) / STEP));
    for (let k = 0; k < round; k++) {
      const way = t.into + (t.turn * k) / round;
      path.push([cx - Math.cos(way) * t.radius * side, cz + Math.sin(way) * t.radius * side]);
    }
  });
  return [path, begins];
})();
/** The middle of the road, as a line of points about two metres apart that ends where it begins. Its hills are gentle. */
const WAY: P[] = (() => {
  const n = PATH.length;
  const high = (i: number): number => GROUND + 1.6 * (1 - Math.cos((i / n) * Math.PI * 10)) + 0.8 * Math.sin((i / n) * Math.PI * 24);
  return [...PATH, PATH[0]].map(([x, z], i): P => [x, z, high(i % n)]);
})();
export const LONG = WAY.reduce((l, p, i) => (i ? l + Math.hypot(p[0] - WAY[i - 1][0], p[1] - WAY[i - 1][1]) : 0), 0);
export const LINE: { x: number; z: number }[] = WAY.slice(0, -1).map(([x, z]) => ({ x, z }));
/** How far along the way round each ground begins, in metres. */
const ROUND = ROUTE.map(({ ground }, i): [ground: string, from: number] => [ground, WAY.slice(1, BEGINS[i] + 1).reduce((l, p, k) => l + Math.hypot(p[0] - WAY[k][0], p[1] - WAY[k][1]), 0)]);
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
    const near = new Set<string>();
    const onPad = (x: number, z: number): boolean => Math.abs(x - PAD.x) < PAD.half + 5 && z > PAD.from - 5 && z < PAD.to + 5;
    const plant = (x: number, z: number, gap: number): void => {
      // One in each square of a few metres, so that they never stand in each other.
      const at = `${Math.round(x / 4.5)} ${Math.round(z / 4.5)}`;
      if (near.has(at) || Math.abs(x) > FLAT[0] || Math.abs(z) > FLAT[1] || roadDist(x, z) < gap || onPad(x, z)) return;
      near.add(at);
      add(r() < 0.55 ? 'pine' : r() < 0.8 ? 'tree' : 'bush', x, z, 0.85 + r() * 0.55, 0.1);
    };
    // Woods along both sides of the road, and some behind them.
    for (const p of LINE) for (const side of [-1, 1, -1, 1]) {
      const [a, d] = [r() * Math.PI * 2, LAP_HALF + 5 + r() * r() * 22];
      plant(p.x + Math.sin(a) * d * side, p.z + Math.cos(a) * d * side, 5);
    }
    for (let i = 0; i < 1400; i++) plant((r() * 2 - 1) * FLAT[0], (r() * 2 - 1) * FLAT[1], 7);
  },
};
