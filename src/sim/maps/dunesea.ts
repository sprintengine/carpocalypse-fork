import { TEXT } from '../../text';
import { fbm, noise, smoothstep } from '../noise';
import type { MapData, Patch, Scatter } from './map';
import { crowd, each, edge, sticks } from './rally/roadside';
import { stageNet, stageOf } from './rally/survey';
import survey from './rally/dunesea.json';

/**
 * The sand sea of the Rub al Khali near Shaybah, where the desert rallies of Saudi Arabia go. The big dunes are the real
 * ones, at half their size. The route over them is made up, because there are no roads here, and so are the rows of small
 * dunes and the stony ground between them. It winds round and over them in about fifty bends.
 */
const LONG = survey.road.length;
const [FIRST, LAST] = [survey.road[12], survey.road[LONG - 20]];
/** Rows of small dunes that lie across the route. Whoever takes them fast flies from one to the next. */
function rows(x: number, z: number, y: number): number {
  const low = 1 - smoothstep(29, 38, y);
  if (!low) return 0;
  const calm = smoothstep(70, 170, Math.hypot(x - FIRST[0], z - FIRST[1])) * smoothstep(70, 170, Math.hypot(x - LAST[0], z - LAST[1]));
  const way = (x * 0.92 + z * 0.39 + noise(x * 0.006, z * 0.006 + 4) * 45) / 88;
  // Some places have nearly none.
  const much = 0.35 + 0.65 * smoothstep(-0.35, 0.25, noise(x * 0.0043 + 9, z * 0.0043));
  return 2.5 * Math.sin(way * Math.PI * 2) * much * low * calm;
}
const stage = stageOf(survey, rows);
const HALF = 4.6;

/** It begins on stones and slabs of rock. Between the dunes there is deep soft sand that swallows speed, hard ground full of bumps, and more rock. */
const PATCHES: Patch[] = ([
  ['stones', 0, 380], ['rock', 380, 500], ['stones', 500, 860], ['soft', 930, 1010], ['rock', 1260, 1350], ['waves', 1440, 1530], ['soft', 1770, 1850],
  ['stones', 1950, 2160], ['rock', 2160, 2250], ['soft', 2380, 2450], ['waves', 2660, 2780], ['soft', 2960, 3040], ['stones', 3110, 3220], ['rock', 3480, 3570],
  ['soft', 3640, 3720], ['stones', 3830, 4080], ['soft', 4240, 4300], ['waves', 4490, 4560], ['rock', 4630, 4730], ['stones', 4730, 4850],
] as const).map(([ground, from, to]) => ({ ground, from, to, fade: from ? 14 : 1 }));
/** The tops of the big dunes, where everybody takes off. */
export const TOPS = [1615, 3325, 4395];
const net = stageNet(stage, { half: HALF, bank: 5, ground: 'sand', patches: PATCHES, kickers: TOPS.map((d) => ({ d, rise: 2.4, ramp: 28, land: 36 })) });

/** Where the camp with the palms is, along the stage and beside it. */
const CAMP = { d: 3790, out: 24 };

function scatter(kit: Scatter): void {
  const { track, r, roadDist, put, add, slope } = kit;
  sticks(kit, 'post-orange', 34, 0.8);
  const all = track.main.samples;
  // Camels stand around in small herds and do not care.
  each(kit, 330, (p) => {
    const side = r() < 0.5 ? -1 : 1;
    const herd = 1 + Math.floor(r() * 4);
    for (let i = 0; i < herd; i++) {
      const [x, z] = edge(p, side * (7 + r() * 22));
      if (roadDist(x, z) > 6 && slope(x + r() * 6, z) < 0.35) put('camel', x, z, r() * Math.PI * 2, 0.9 + r() * 0.25);
    }
  }, 240);
  const middle = track.sampleAt(track.main, CAMP.d);
  const [cx, cz] = edge(middle, CAMP.out);
  for (let i = 0; i < 34; i++) {
    const [a, far] = [r() * Math.PI * 2, 4 + r() * 24];
    const [x, z] = [cx + Math.cos(a) * far, cz + Math.sin(a) * far];
    if (roadDist(x, z) > 5) add('palm', x, z, 0.85 + r() * 0.5, 0.1);
  }
  for (const [a, far] of [[0.4, 5], [2.3, 9], [4.4, 8]]) put('tent', cx + Math.cos(a) * far, cz + Math.sin(a) * far, a * 1.7);
  for (let i = 0; i < 420; i++) {
    const p = all[Math.floor(r() * all.length)];
    const [x, z] = edge(p, (r() < 0.5 ? -1 : 1) * (4 + r() * 60));
    const size = r();
    if (roadDist(x, z) > 4 && track.heightAt(x, z) < 34) add(size > 0.35 ? 'scrub' : 'rock', x, z, 0.5 + size * 0.8, 0.12);
  }
  // Boulders lie close to the road where it crosses stony ground. Whoever cuts a corner finds them.
  for (const { from, to, ground } of PATCHES) {
    if (ground !== 'rock' && ground !== 'stones') continue;
    for (let d = from; d < to; d += 5) {
      const side = r() < 0.5 ? -1 : 1;
      const size = r();
      const [x, z] = edge(track.sampleAt(track.main, d), side * (1.6 + size * 1.6 + r() ** 2 * 12));
      if (roadDist(x, z) > 1.4 + size * 1.4) add('rock', x, z, 0.6 + size * 1.3, 0.3);
    }
  }
  crowd(kit, CAMP.d - 30, CAMP.d + 45, 1, 5.5, 0.6);
  crowd(kit, net.finish - 45, net.finish + 20, 1, 6);
}

export const dunesea: MapData = {
  ...TEXT.maps.dunesea,
  only: 'rally',
  look: 'sand',
  folds: true,
  half: stage.half,
  wild: { grip: 0.42, top: 0.6, on: 'sand' },
  net,
  grounds: {
    sand: { on: 'sand', grip: 0.58, top: 0.96, colour: '#d9ab6c', dust: '#ecca94' },
    stones: { grip: 0.68, colour: '#a98a68', dust: '#dcbf95', bumps: { rise: 0.1, every: 9 } },
    rock: { grip: 0.9, colour: '#8f6f55', dust: '#cda982' },
    soft: { grip: 0.45, top: 0.75, colour: '#e6bd80', dust: '#f3d8a8' },
    waves: { grip: 0.6, colour: '#c99a5e', dust: '#ecca94', bumps: { rise: 0.45, every: 14 } },
  },
  main: { points: [], half: HALF },
  branches: [],
  river: [],
  cliff: [1035, 366, -50],
  startS: 62,
  land: (x, z) => stage.land(x, z) + fbm(x * 0.022 + 3, z * 0.022, 2) * 2.2,
  ground: () => [0, 0, 0],
  surface: () => 'dirt',
  strips: [],
  scatter,
  shapes: {
    'post-orange': { solid: 'breaks' },
    camel: { solid: 'trunk', radius: 0.8, half: 1.1, lift: 1.1 },
    palm: { solid: 'trunk', radius: 0.26, half: 2.6, lift: 2.5 },
    tent: { solid: 'trunk', radius: 2.6, half: 1.2, lift: 1.2 },
  },
};
