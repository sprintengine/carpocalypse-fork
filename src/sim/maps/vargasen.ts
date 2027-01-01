import { TEXT } from '../../text';
import { fbm, noise, smoothstep } from '../noise';
import type { MapData, Patch, Scatter } from './map';
import { crowd, each, edge, sticks, wood } from './rally/roadside';
import { stageNet, stageOf } from './rally/survey';
import survey from './rally/vargasen.json';

/**
 * The forest road over Vargåsen in Värmland, where Rally Sweden goes. The road is the real one at three quarters of its size, and
 * its bends are sharper than they really are: they lead three times as far away from its course. The big jump is after Colin's Crest, the most
 * famous one of all rallies, which is on another road of the same hill.
 */
const stage = stageOf(survey);
const HALF = 3.9;
/** The big jump. It is where the car leaves the ground, in metres along the stage. */
export const CREST = 2262;

/** Blue ice, where many tyres have polished the snow, deep snow that the plough has missed, and frozen gravel that comes through. */
const PATCHES: Patch[] = ([
  ['ice', 345, 420], ['gravel', 590, 700], ['deep', 840, 930], ['ice', 1100, 1170], ['gravel', 1440, 1530], ['ice', 1700, 1770], ['deep', 1900, 1985],
  ['ice', 2350, 2420], ['gravel', 2530, 2690], ['ice', 2870, 2930], ['deep', 3100, 3170], ['gravel', 3380, 3500], ['ice', 3590, 3670], ['ice', 3990, 4050],
  ['deep', 4290, 4390], ['gravel', 4530, 4640], ['ice', 4800, 4870],
] as const).map(([ground, from, to]) => ({ ground, from, to, fade: 14 }));
const net = stageNet(stage, {
  half: HALF, bank: 3, ground: 'snow', patches: PATCHES,
  kickers: [{ d: CREST, rise: 4, ramp: 34, land: 40 }, { d: 4225, rise: 1.3, ramp: 22, land: 28 }, { d: 3000, rise: 1.1, ramp: 20, land: 26 }],
});

/**
 * The land with what the ploughs have done to it. They have pushed the snow into banks along both edges, and drivers lean on
 * them in the bends. No wall of rock stands right beside the road.
 */
function land(x: number, z: number): number {
  const real = stage.land(x, z) + fbm(x * 0.035 + 7, z * 0.035, 2) * 2.4;
  const { off, y } = stage.beside(x, z);
  if (off === Infinity) return real;
  const out = Math.max(0, off - HALF);
  const bank = (1.25 + noise(x * 0.13, z * 0.13) * 0.3) * smoothstep(0.6, 3.6, out) * (1 - smoothstep(4.5, 12, out));
  return Math.min(real, y + 1 + out * 0.3 + (out / 13) ** 3) + bank;
}

function scatter(kit: Scatter): void {
  const { track, r, roadDist, put, add } = kit;
  sticks(kit, 'post-orange', 24, 1);
  wood(kit, { count: 9800, far: 4200, near: 6, wide: 58, thin: 0.22 }, (_, __, pick) => (pick > 0.975 ? null : 'snowpine'), [0.9, 1.75]);
  for (let i = 0; i < 260; i++) {
    const p = track.main.samples[Math.floor(r() * track.main.samples.length)];
    const [x, z] = edge(p, (r() < 0.5 ? -1 : 1) * (7 + r() * 40));
    const size = r();
    if (roadDist(x, z) > 7) add('rock', x, z, 0.7 + size * size * 1.8, 0.4);
  }
  // Somebody has built snowmen on the banks.
  each(kit, 260, (p) => {
    const [x, z] = edge(p, (r() < 0.5 ? -1 : 1) * 3.4);
    if (roadDist(x, z) > 3) put('snowman', x, z, Math.atan2(p.x - x, p.z - z), 0.95 + r() * 0.35);
  }, 400);
  for (const side of [-1, 1] as const) crowd(kit, CREST - 40, CREST + 75, side, 6, 0.9);
  for (const [d, side] of [[1575, -1], [3205, 1], [3325, 1], [4040, -1], [4860, 1]] as const) crowd(kit, d - 30, d + 30, side, 6, 0.7);
  crowd(kit, net.finish - 45, net.finish + 20, 1, 6.5);
}

export const vargasen: MapData = {
  ...TEXT.maps.vargasen,
  only: 'rally',
  look: 'forest',
  folds: true,
  half: stage.half,
  wild: { grip: 0.4, top: 0.55, on: 'snow' },
  net,
  grounds: {
    snow: { on: 'snow', grip: 0.5, sound: 'snow', colour: '#dfe7ee', dust: '#f4f8fc' },
    deep: { grip: 0.42, top: 0.85, sound: 'snow', colour: '#f3f7fb', dust: '#ffffff' },
    gravel: { on: 'gravel', grip: 0.62, colour: '#8a8177', dust: '#cfd2d4' },
    ice: { on: 'ice', grip: 0.27, sound: 'ice', colour: '#a9c6d8', dust: '#e6f1f8' },
  },
  main: { points: [], half: HALF },
  branches: [],
  river: [],
  cliff: [1734, 57, 95],
  startS: 62,
  land,
  ground: () => [0, 0, 1],
  surface: () => 'snow',
  strips: [],
  scatter,
  shapes: {
    snowpine: { solid: 'trunk', radius: 0.36, half: 2.6, lift: 2.4 },
    snowman: { solid: 'breaks' },
    'post-orange': { solid: 'breaks' },
  },
};
