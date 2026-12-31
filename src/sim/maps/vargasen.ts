import { TEXT } from '../../text';
import { fbm, noise, smoothstep } from '../noise';
import type { MapData, Patch, Scatter } from './map';
import { crowd, each, edge, sticks, wood } from './rally/roadside';
import { stageNet, stageOf } from './rally/survey';
import survey from './rally/vargasen.json';

/**
 * The Vargåsen stage of Rally Sweden, in the woods of Värmland: the forest road over the hill, and then the straight with Colin's
 * Crest, the most famous jump of all rallies. It is in its real size. Where exactly the crest lies on the straight is
 * known to within some metres only, and its shape is made up for this game.
 */
const stage = stageOf(survey);
const HALF = 5.6;
/** Colin's Crest. It is where the car leaves the ground, in metres along the stage. */
export const CREST = 3600;

/** Sheets of blue ice, where many tyres have polished the snow. */
const PATCHES: Patch[] = [[300, 380], [650, 720], [1230, 1310], [1540, 1600], [2060, 2130], [2480, 2560], [2880, 2950], [5380, 5440]].map(([from, to]) => ({ ground: 'ice', from, to, fade: 24 }));
const net = stageNet(stage, {
  half: HALF, bank: 3.6, ground: 'snow', patches: PATCHES,
  kickers: [{ d: CREST, rise: 4.4, ramp: 36, land: 40 }, { d: 4180, rise: 1.5, ramp: 26, land: 34 }, { d: 1420, rise: 1.2, ramp: 24, land: 32 }],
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
  return Math.min(real, y + 1 + out * 0.22 + (out / 13) ** 3) + bank;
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
  for (const side of [-1, 1] as const) crowd(kit, CREST - 40, CREST + 75, side, 6.5, 0.9);
  crowd(kit, 2500, 2560, -1, 7, 0.6);
  crowd(kit, net.finish - 45, net.finish + 20, 1, 6.5);
}

export const vargasen: MapData = {
  ...TEXT.maps.vargasen,
  only: 'rally',
  look: 'forest',
  folds: true,
  half: stage.half,
  net,
  grounds: {
    snow: { grip: 0.8, sound: 'snow', colour: '#dfe7ee', dust: '#f4f8fc' },
    ice: { grip: 0.62, sound: 'ice', colour: '#a9c6d8', dust: '#e6f1f8' },
  },
  main: { points: [], half: HALF },
  branches: [],
  river: [],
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
