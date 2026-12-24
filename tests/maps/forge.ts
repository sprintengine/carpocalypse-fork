import { fbm, smoothstep } from '../../src/sim/noise';
import { curve } from '../../src/sim/track';
import type { MapData, P, Way } from '../../src/sim/maps/map';

/**
 * A small lap over lava that uses every part a map can be made of. The tests drive on it, and it is also the shortest
 * example of a map file. People never see it in the game.
 *
 * The roads start at `start`, split at `fork`, meet at `top`, split again at `back` and meet at `start`. In the first half
 * they cross on a bridge, and a shortcut jumps through the middle. In the second half they cross on the level.
 */
const ROAD = 14;
const LAVA = 6;
const OVER = 8;

const long = (p: P[]): number => p.reduce((n, q, i) => (i ? n + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
const road = (...pts: [x: number, z: number, up?: number][]): P[] => curve(pts.map(([x, z, up = 0]): P => [x, z, ROAD + up]));

const outer = road([110, 140], [190, 140], [255, 112], [284, 55], [262, 0], [238, -50], [222, -105], [180, -136], [110, -140]);
const inner = road([110, 140], [172, 132], [216, 100], [238, 50, OVER], [262, 0, OVER], [284, -50, OVER], [255, -112], [190, -140], [110, -140]);
const middle = road([110, 140], [134, 132], [148, 100], [150, 50], [150, 0], [150, -50], [148, -100], [134, -132], [110, -140]);
const left = road([-100, -140], [-170, -138], [-228, -108], [-236, -56], [-190, 0], [-150, 50], [-138, 108], [-90, 140]);
const right = road([-100, -140], [-142, -108], [-150, -50], [-190, 0], [-236, 56], [-222, 112], [-165, 140], [-90, 140]);

const ways: Way[] = [
  { name: 'start', mark: 'none', from: 'start', to: 'fork', half: 10, points: road([-90, 140], [10, 140], [110, 140]) },
  {
    name: 'bone one', mark: 'red', colour: '#efe3cf', from: 'fork', to: 'top', half: 8, points: outer, bank: 3,
    patches: [{ ground: 'ash', from: 70, to: 150 }], strips: [{ d: 60, lane: 3, top: 1.25 }],
  },
  {
    name: 'violet one', mark: 'black', colour: '#9a4dff', from: 'fork', to: 'top', half: 8, points: inner, bank: 3,
    deck: [112, 266], patches: [{ ground: 'glass', from: 150, to: 200, fade: 24 }],
  },
  {
    // A narrow bridge without rails, with a hole in it.
    name: 'the crack', mark: 'cut', colour: '#ff6a1a', from: 'fork', to: 'top', half: 6, widths: [[30, 6], [60, 4.5], [230, 4.5], [260, 6]], points: middle,
    decks: [[70, 220]], rails: false, gaps: [{ d: 128, length: 20, ramp: 18, rise: 2.6 }], strips: [{ d: 84, lane: 0, top: 1.15 }], pull: 0.7,
  },
  { name: 'back', mark: 'none', from: 'top', to: 'back', half: 10, points: road([110, -140], [0, -140], [-100, -140]), patches: [{ ground: 'humps', from: 60, to: 150 }] },
  { name: 'bone two', mark: 'red', colour: '#efe3cf', from: 'back', to: 'start', half: 8, points: left, ledges: [{ from: 60, to: 130, side: 'left' }], kickers: [{ d: 250, rise: 1.4, ramp: 14, land: 20 }] },
  { name: 'violet two', mark: 'black', colour: '#9a4dff', from: 'back', to: 'start', half: 8, points: right, ground: 'ash', bank: 3 },
];

const half = (long(outer) + long(inner)) / 2;
const places = { start: 0, fork: 200, top: 200 + half, back: 410 + half };

export const forge: MapData = {
  name: 'Forge',
  line: 'Only for tests.',
  half: [330, 200],
  net: { loop: true, ways, places, finish: places.back + (long(left) + long(right)) / 2 },
  grounds: {
    rock: { grip: 1.1, colour: '#8d8078' },
    ash: { grip: 0.8, top: 0.92, colour: '#b9aaa0', dust: '#d8cdc6' },
    glass: { grip: 0.5, colour: '#241c33', sound: 'ice' },
    humps: { grip: 1, colour: '#a8674a', bumps: { rise: 0.5, every: 10 } },
  },
  lava: () => LAVA,
  main: { points: [], half: 10 },
  branches: [],
  river: [],
  startS: 60,
  land: (x, z) => 1 + fbm(x * 0.03, z * 0.03) * 2 + 26 * (1 - smoothstep(4, 34, Math.min(330 - Math.abs(x), 200 - Math.abs(z)))),
  ground: () => [0, 0, 0],
  surface: () => 'dirt',
  strips: [],
  scatter: () => {},
};
