import type { Arena, Kind } from '../arena';
import { smoothstep } from '../noise';
import type { Gap, Ground, MapData, P, Way } from './map';

/**
 * A place to try out how things drive. It is not on the menu, the server does not know it, and the live game cannot open
 * it. In the north are three jumps, in the middle is open dirt with a slalom, and in the south lies every kind of ground.
 */
const GROUND = 6;
const HALF: [number, number] = [230, 150];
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
  ice: { name: 'Ice', grip: 0.34, colour: '#7cc6e6', dust: '#e4f6ff', sound: 'ice' },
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

/** The jumps from north to south: the small one of the Cauldron, the one of the Ember Pit, and the big one with a boost strip before it. */
export const JUMPS: { z: number; more: Partial<Way>; gap?: Gap }[] = [
  { z: -110, more: { kickers: [{ d: 150, rise: 1.5, ramp: 14, land: 20 }] } },
  { z: -82, more: {}, gap: { d: 150, length: 18, ramp: 15, rise: 3, deep: 3.5 } },
  { z: -54, more: { strips: [{ d: 110, lane: 0, top: 1.35 }] }, gap: { d: 150, length: 38, ramp: 24, rise: 4, deep: 3.5 } },
];
/** Whoever goes back to the start of a jump stands here, and everybody starts in the open part. */
export const RUN_UP = -REACH + 8;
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
  ...JUMPS.map(({ z, more, gap }, i) => road(`jump ${i + 1}`, z, 8, { ...more, ...(gap && { gap }) })),
  ...ROWS.map(({ z, kinds }, i) => road(`row ${i + 1}`, z, WIDE, {
    patches: FIELDS.filter((f) => f.z === z).map(({ ground, from, to }) => ({ ground, from, to, fade: 4 })),
  }, (d) => (kinds.includes('water') ? GROUND - (GROUND - FORD) * smoothstep(ford.from, ford.from + 18, d) * (1 - smoothstep(ford.to - 18, ford.to, d)) : GROUND))),
];

/** How far a place is outside the flat ground. */
const rim = (x: number, z: number): number => Math.max(Math.abs(x) - REACH - 6, -124 - z, z - 122);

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
  ramps: [],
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
  land: (x, z) => GROUND + 18 * smoothstep(0, 16, rim(x, z)),
  ground: ({ x, z }) => [inField('mud', x, z), 0, 0],
  surface: () => 'dirt',
  strips: [],
  scatter: ({ put }) => {
    // The posts of the slalom. They break, and come back when somebody goes back to the start.
    for (let x = 20; x <= 180; x += 20) put('fence', x, -20, 0);
  },
};
