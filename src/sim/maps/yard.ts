import type { Arena, Kind } from '../arena';
import { DOUBLE } from '../boosts';
import { lerp, smoothstep } from '../noise';
import { kicksAt, type Kick } from './field';
import type { Gap, Ground, MapData, P, Way } from './map';

/**
 * A place to try out how things drive. It is not on the menu, the server does not know it, and the live game cannot open
 * it. In the north is every jump that the roads of the game have, in the middle is open dirt with a slalom, then comes every
 * kind of ground, and in the south stands every ramp of the open maps.
 */
const GROUND = 6;
/** The ground is drawn in tiles, so both have to be multiples of `COARSE` in `src/render/snow.ts`. */
const HALF: [number, number] = [230, 920];
/** Where the flat ground ends in the north and in the south. */
const [NORTH, SOUTH] = [-910, 324];
/** Every road runs along X, from here to the same distance on the other side. */
export const REACH = 198;
const LONG = REACH * 2;
/** The bottom of the ford. The water stands at a height of 2. */
const FORD = 1.2;

/** The numbers are those of the maps that have this ground. Mud is slow because of `ground` below, as in the canyon. */
export const SURFACES: Record<string, Ground & { name: string }> = {
  dirt: { name: 'Dirt', grip: 1, colour: '#a9764a', dust: '#efb986' },
  mud: { name: 'Mud', grip: 1, colour: '#54321e', sound: 'mud' },
  snow: { name: 'Snow', grip: 0.86, slip: { peak: 0.26, keep: 0.92 }, colour: '#dfe8f4', dust: '#ffffff', sound: 'snow' },
  sand: { name: 'Sand', grip: 0.8, slip: { peak: 0.34, keep: 0.97 }, colour: '#e3bd78', dust: '#f0d49a' },
  humps: { name: 'Humps', grip: 1, colour: '#8a6a58', bumps: { rise: 0.45, every: 10 } },
  ice: { name: 'Ice', grip: 0.45, colour: '#7cc6e6', dust: '#e4f6ff', sound: 'ice' },
  glass: { name: 'Black glass', grip: 0.45, slip: { peak: 0.08, keep: 0.62 }, colour: '#2a2436', dust: '#8d86a0', sound: 'ice' },
  ash: { name: 'Ash', grip: 0.8, top: 0.95, colour: '#8f8782', dust: '#d8cdc6' },
  moss: { name: 'Moss', grip: 0.95, top: 0.8, colour: '#6d7a2c', dust: '#8a8a4a' },
  water: { name: 'Water', grip: 1, colour: '#4d6a70' },
};

/** The fields of ground, row by row. Each one is this long, with a strip of dirt behind it. */
const ROWS = [{ z: 44, kinds: ['mud', 'snow', 'sand', 'humps'] }, { z: 96, kinds: ['ice', 'glass', 'ash', 'moss', 'water'] }];
export const WIDE = 24;
export const FIELDS = ROWS.flatMap(({ z, kinds }) => kinds.map((ground, i) => ({ ground, z, from: (i * LONG) / kinds.length + 5, to: ((i + 1) * LONG) / kinds.length - 5 })));
const inField = (name: string, x: number, z: number): number => {
  const f = FIELDS.find((q) => q.ground === name)!;
  const d = x + REACH;
  return smoothstep(f.from - 3, f.from + 3, d) * (1 - smoothstep(f.to - 3, f.to + 3, d)) * (1 - smoothstep(WIDE - 1, WIDE + 2, Math.abs(z - f.z)));
};

/**
 * One jump on a road of its own. `path` is how high the road lies above the ground at some distances along it, without the ramp.
 * Those with a deep drop begin on a hill, and `from` is where the run-up starts on it.
 */
export interface Jump { name: string; z: number; more: Partial<Way>; gap?: Gap; path?: [d: number, y: number][]; from?: number; half?: number }
/** Strips that lie side by side across the whole road, as before the wide jumps of the maps. */
const ACROSS = [-4.4, 0, 4.4];
/** The numbers are those of the maps, and `yard.test.ts` compares them. A gap goes from the last bit of road to the next one. */
export const JUMPS: Jump[] = [
  { name: 'Cauldron hop', z: -110, more: { kickers: [{ d: 150, rise: 1.5, ramp: 14, land: 20 }] } },
  { name: 'Ember and Frost river', z: -82, more: { kickers: [{ d: 169, rise: 3.75, ramp: 0.5, land: 15 }], strips: [{ d: 111, lane: 0, top: 1.25 }] }, gap: { d: 150, length: 20, ramp: 15, rise: 3, deep: 3.5 } },
  { name: 'Cauldron big jump', z: -54, more: { strips: ACROSS.map((lane) => ({ d: 104, lane, top: DOUBLE.top })) }, gap: { d: 150, length: 40, ramp: 24, rise: 4, deep: 3.5 } },
  { name: 'Cauldron breach', z: -138, more: { strips: ACROSS.map((lane) => ({ d: 106, lane, top: DOUBLE.top })) }, gap: { d: 150, length: 44, ramp: 24, rise: 4.6, deep: 3.5 }, path: [[150, 0], [194, 1.1], [254, 1.9]] },
  { name: 'Canyon river', z: -166, more: { strips: ACROSS.map((lane) => ({ d: 116, lane, top: 1.15, heavy: true })) }, gap: { d: 150, length: 36, ramp: 26, rise: 5.2, deep: 3.5, climb: 24, sharp: true }, path: [[0, 0], [90, 0.6], [124, 0.9], [150, 0.8], [186, 0]] },
  { name: 'Canyon cliff', z: -194, more: {}, gap: { d: 230, length: 24, ramp: 14, rise: 2.4, slope: 2.5, sharp: true }, path: [[0, 0], [125, 15], [170, 15], [210, 14.3], [230, 13.3], [254, 9.2], [274, 4.7], [294, 1.4], [314, 0]], from: 130 },
  { name: 'Canyon pillar', z: -222, more: { strips: ACROSS.map((lane) => ({ d: 196, lane, top: 1.15, heavy: true })) }, gap: { d: 230, length: 42, ramp: 14, rise: 1.6, slope: 3, sharp: true }, path: [[0, 0], [125, 32.5], [170, 32.5], [210, 33.5], [230, 33.2], [272, 19], [292, 12], [312, 5.2], [332, 0]], from: 130 },
  { name: 'Jungle leap', z: -250, more: {}, gap: { d: 230, length: 48, ramp: 20, rise: 2.4, deep: 0 }, path: [[0, 0], [125, 33.2], [230, 33.2], [278, 0]], from: 130 },
  { name: 'Snowpark cut', z: -278, more: {}, gap: { d: 230, length: 16, ramp: 10, rise: 1 }, path: [[0, 0], [125, 34], [170, 28.8], [190, 25.4], [206, 22.1], [214, 20.2], [230, 16.3], [246, 12.6], [266, 7.8], [286, 3.5], [306, 0]], from: 130, half: 5.5 },
  { name: 'Snowpark steep cut', z: -306, more: {}, gap: { d: 230, length: 18, ramp: 10, rise: 1 }, path: [[0, 0], [125, 53], [170, 48.6], [190, 43.5], [206, 38.1], [214, 35], [230, 28.1], [248, 20.7], [268, 12.5], [288, 5.3], [308, 0]], from: 130, half: 5.5 },
  { name: 'Snowpark kickers', z: -334, more: { kickers: [{ d: 130, rise: 2.1, ramp: 24, land: 22 }, { d: 270, rise: 2.6, ramp: 24, land: 22 }] } },
  { name: 'Gulch high road', z: -362, more: { kickers: [{ d: 178, rise: 3.2, ramp: 0.5, land: 21 }], strips: ACROSS.map((lane) => ({ d: 120, lane, top: DOUBLE.top })) }, gap: { d: 150, length: 28, ramp: 20, rise: 2.6, deep: 3.5, sharp: true } },
  // Storm Coast jumps over two coves like this, and its two dry roads end alike.
  { name: 'Storm Coast cove', z: -390, more: { strips: [{ d: 160, lane: 0, top: 1.22 }, { d: 185, lane: 0, top: 1.22 }] }, gap: { d: 230, length: 40, ramp: 20, rise: 3.4 }, path: [[0, 0], [125, 15.5], [206, 15.5], [230, 14.6], [270, 6.8], [290, 1], [310, 0]], from: 130 },
  { name: 'Storm Coast pier', z: -418, more: {}, gap: { d: 150, length: 10, ramp: 12, rise: 1.8, deep: 3.5, sharp: true }, half: 5.5 },
  // The coaster of the fair and its cannon. Both land on a bridge again.
  { name: 'Carnival coaster', z: -446, more: { deck: [214, 262] }, gap: { d: 230, length: 18, ramp: 16, rise: 1.8, deep: 0 }, path: [[0, 0], [125, 12.4], [230, 12.4], [248, 8.4], [268, 4.4], [300, 0]], from: 130, half: 6.5 },
  { name: 'Carnival cannon', z: -474, more: { deck: [214, 258] }, gap: { d: 230, length: 13, ramp: 12, rise: 1.4, deep: 0 }, path: [[0, 0], [125, 9.4], [206, 9.4], [230, 10.2], [243, 7.9], [264, 5.2], [300, 0]], from: 130, half: 5.5 },
  // Killard Point has five or six like this over cracks in the rock.
  { name: 'Killard crack', z: -502, more: {}, gap: { d: 150, length: 12, ramp: 16, rise: 1.7, deep: 3.5 } },
  // The three high roads of Scrapyard City end alike.
  { name: 'Scrapyard high road', z: -530, more: {}, gap: { d: 230, length: 26, ramp: 16, rise: 1.6, deep: 0 }, path: [[0, 0], [125, 6.9], [230, 6.9], [256, 0.7], [276, 0]], from: 130, half: 5.5 },
  // Runaway Train. People land lower than they left on all of these, and more than 16 metres lower below the mesa.
  { name: 'Runaway Train gorge', z: -558, more: { strips: [-3.6, 0, 3.6].map((lane) => ({ d: 195, lane, top: 1.36 })) }, gap: { d: 230, length: 42, ramp: 18, rise: 3.2, deep: 3.5, sharp: true }, path: [[0, 0], [125, 7], [230, 7], [272, 4], [317, 0.5], [330, 0]], from: 130, half: 6.5 },
  { name: 'Runaway Train flyover', z: -586, more: { strips: [{ d: 197, lane: 0, top: 1.24 }] }, gap: { d: 230, length: 32, ramp: 18, rise: 2.8, deep: 0, sharp: true }, path: [[0, 0], [125, 2], [197, 2.5], [230, 6.5], [262, 2], [308, 0.3], [320, 0]], from: 130, half: 5.5 },
  { name: 'Runaway Train mesa', z: -614, more: { strips: [{ d: 182, lane: 0, top: 1.24 }] }, gap: { d: 230, length: 51, ramp: 18, rise: 1.5, deep: 0, sharp: true }, path: [[0, 0], [125, 27.8], [172, 28], [230, 29], [281, 12.6], [347, 1], [366, 0]], from: 130, half: 5.5 },
  { name: 'Storm Coast dry road', z: -642, more: {}, gap: { d: 230, length: 13, ramp: 16, rise: 1.6, deep: 0 }, path: [[0, 0], [125, 7.8], [230, 7.8], [243, 0.4], [263, 0]], from: 130, half: 5.5 },
  { name: 'Storm Coast wreck', z: -670, more: {}, gap: { d: 230, length: 23, ramp: 16, rise: 1.6, deep: 3.5, sharp: true }, path: [[0, 0], [125, 8], [230, 8], [253, 3.6], [273, 3], [320, 0]], from: 130, half: 5.5 },
  // The small ones of Runaway Train: the two steps on the way down from the mesa, and the drop in the mine.
  { name: 'Runaway Train first step', z: -698, more: {}, gap: { d: 230, length: 8, ramp: 10, rise: 0.4, slope: 1.6, sharp: true }, path: [[0, 0], [125, 28], [214, 28], [230, 26.5], [238, 22], [256, 19], [264, 14.5], [336, 0]], from: 130, half: 6.5 },
  { name: 'Runaway Train second step', z: -726, more: {}, gap: { d: 230, length: 8, ramp: 10, rise: 0.4, slope: 1.6, sharp: true }, path: [[0, 0], [125, 28], [170, 27], [206, 23.6], [214, 22], [230, 19], [238, 13.9], [310, 0]], from: 130, half: 6.5 },
  { name: 'Runaway Train mine', z: -754, more: {}, gap: { d: 230, length: 9, ramp: 10, rise: 0.8, slope: 1.6, sharp: true }, path: [[0, 0], [164, 0], [216, 7], [230, 7], [239, 2.5], [304, 1], [330, 0]], from: 130, half: 5.5 },
  // Killard Point: three cracks in the road on the cliff, five leaps down to a lower road, and the one over the roof of the white house.
  { name: 'Killard cliff road', z: -782, more: { strips: ACROSS.map((lane) => ({ d: 112, lane, top: 1.35 })) }, gap: { d: 150, length: 30, ramp: 20, rise: 3.3, deep: 30 } },
  { name: 'Killard drop', z: -810, more: {}, gap: { d: 230, length: 24, ramp: 18, rise: 2.2, deep: 9 }, path: [[0, 0], [125, 14.8], [230, 14.8], [254, 4.8], [274, 0.4], [284, 0]], from: 130 },
  { name: 'Killard roof', z: -838, more: { strips: [-3, 3].map((lane) => ({ d: 186, lane, top: 1.35 })) }, gap: { d: 230, length: 52, ramp: 22, rise: 3.6, deep: 0 }, path: [[0, 0], [125, 7], [230, 7], [280, 4], [300, 1.8], [318, 0]], from: 130 },
  // Killard Loop: over the hole with the sea in it, and from the top of the bull field down to the beach.
  { name: 'Killard hole', z: -866, more: { strips: [-2.6, 2.6].map((lane) => ({ d: 190, lane, top: 1.35 })) }, gap: { d: 230, length: 41, ramp: 20, rise: 3.4, deep: 7 }, path: [[0, 0], [125, 5.4], [230, 5.4], [271, 0.4], [300, 0]], from: 130 },
  { name: 'Killard bull field', z: -894, more: {}, gap: { d: 230, length: 50, ramp: 18, rise: 2.4, deep: 2 }, path: [[0, 0], [125, 34], [230, 34], [280, 12], [300, 4.6], [318, 0]], from: 130 },
];
/** The run-up of a jump starts here. */
export const RUN_UP = -REACH + 8;
export const runUp = (j: Jump): number => (j.from === undefined ? RUN_UP : j.from - REACH);
/** How high the road of a jump lies `d` metres along it. */
function heightOn({ path = [[0, 0]] }: Jump, d: number): number {
  const i = path.findIndex((p) => p[0] >= d);
  if (i < 1) return GROUND + path.at(i)![1];
  const [[a, y], [b, to]] = [path[i - 1], path[i]];
  return GROUND + lerp(y, to, (d - a) / (b - a));
}

/** The ramps that stand on open ground, as length, half width and height, from the lowest to the highest. Those of the same size are here once. */
export const SIZES: [long: number, half: number, high: number][] = [
  [14, 6, 2.8], [14, 5.5, 3], [14, 6, 3], [15, 6.5, 3], [14, 5.5, 3.2], [15, 5.5, 3.2], [15, 6, 3.2], [15, 5.5, 3.4], [15, 6, 3.4],
  [16, 5.5, 3.4], [16, 6, 3.4], [12, 5.5, 3.5], [13, 5.5, 3.5], [15, 5.5, 3.6], [17, 6, 3.6], [16, 6, 3.8], [13, 6.5, 4.4], [16, 6.5, 4.6], [19, 8, 5.2], [20, 5, 6.2],
];
/** They stand in three columns, and all of them throw people towards +X. */
export const KICKS: Kick[] = SIZES.map(([long, half, high], i) => [-100 + (i % 3) * 118, 154 + Math.floor(i / 3) * 29, 0, long, half, high]);
export const START = { x: -150, z: -8, yaw: Math.PI / 2 };
/** Rings on the ground to drive round, by their radius. */
export const RINGS = { x: -60, z: -8, radii: [8, 15, 22] };

function road(name: string, z: number, half: number, more: Partial<Way> = {}, height: (d: number) => number = () => GROUND): Way {
  const points = Array.from({ length: LONG / 2 + 1 }, (_, i): P => [i * 2 - REACH, z, height(i * 2)]);
  return { name, mark: 'none', from: `${name} west`, to: `${name} east`, half, bank: 4, points, ...more };
}
const ford = FIELDS.find((f) => f.ground === 'water')!;
const ways: Way[] = [
  road('the open', -8, WIDE),
  ...JUMPS.map((j, i) => road(`jump ${i + 1}`, j.z, j.half ?? 8, { ...j.more, ...(j.gap && { gap: j.gap }) }, (d) => heightOn(j, d))),
  ...ROWS.map(({ z, kinds }, i) => road(`row ${i + 1}`, z, WIDE, {
    patches: FIELDS.filter((f) => f.z === z).map(({ ground, from, to }) => ({ ground, from, to, fade: 4 })),
  }, (d) => (kinds.includes('water') ? GROUND - (GROUND - FORD) * smoothstep(ford.from, ford.from + 18, d) * (1 - smoothstep(ford.to - 18, ford.to, d)) : GROUND))),
];

/** In the bull field the road comes through below its own jump, so this much of the gap is filled there. */
const BULL = JUMPS.find((j) => j.name === 'Killard bull field')!;
const under = (x: number, z: number): number => 24 * smoothstep(222, 226, x + REACH) * (1 - smoothstep(252, 260, x + REACH)) * (1 - smoothstep(9, 13, Math.abs(z - BULL.z)));

/** How far a place is outside the flat ground. */
const rim = (x: number, z: number): number => Math.max(Math.abs(x) - REACH - 6, NORTH - z, z - SOUTH);

function kind(x: number, z: number): Kind {
  if (rim(x, z) > 3) return 'wall';
  const d = x + REACH;
  // Bots stay out of the holes, because nobody drives out of them quickly.
  if (JUMPS.some(({ z: at, gap }) => gap && Math.abs(z - at) < 12 && d > gap.d - 1 && d < gap.d + gap.length + 1)) return 'gap';
  return inField('ice', x, z) > 0.5 || inField('glass', x, z) > 0.5 ? 'ice' : 'open';
}

const arena: Arena = {
  plays: ['test'],
  lone: true,
  look: 'yard',
  bases: [{ x: -150, z: -8, yaw: Math.PI / 2, radius: 8 }, { x: 150, z: -8, yaw: -Math.PI / 2, radius: 8 }],
  kind,
  crossings: [],
  blocks: [],
  vents: [],
  ramps: KICKS.map(([x, z, yaw, long, half]) => ({ x, z, yaw, long, half })),
  floods: [],
  flood: 0,
};

export const yard: MapData = {
  name: 'Test yard',
  line: 'Only for trying things out.',
  half: HALF,
  arena,
  net: { ways, places: Object.fromEntries(ways.flatMap((w) => [[w.from, 0], [w.to, LONG]])), finish: LONG },
  grounds: SURFACES,
  main: { points: [], half: 10 },
  branches: [],
  river: [],
  startS: 50,
  land: (x, z) => GROUND + 18 * smoothstep(0, 16, rim(x, z)) + kicksAt(KICKS, x, z) + under(x, z),
  ground: ({ x, z }) => [inField('mud', x, z), 0, 0],
  surface: () => 'dirt',
  strips: [],
  scatter: ({ put }) => {
    // The posts of the slalom. They break, and come back when somebody goes back to the start.
    for (let x = 20; x <= 180; x += 20) put('fence', x, -20, 0);
  },
};
