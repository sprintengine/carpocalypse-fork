import { TEXT } from '../../text';
import { fbm, noise, smoothstep } from '../noise';
import type { MapData, Patch, Scatter } from './map';
import { crowd, each, edge, sticks } from './rally/roadside';
import { stageNet, stageOf } from './rally/survey';
import survey from './rally/dunesea.json';

/**
 * The sand sea of the Rub al Khali near Shaybah, where the desert rallies of Saudi Arabia go. The big dunes are the real
 * ones, at half their size. The route over them is made up, because there are no roads here, and so are the rows of small
 * dunes on the flat ground between them.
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
const HALF = 7.5;

/** Deep soft sand that swallows speed, and hard ground full of bumps. */
const PATCHES: Patch[] = [
  { ground: 'soft', from: 1560, to: 1680 }, { ground: 'waves', from: 1960, to: 2110, fade: 30 }, { ground: 'soft', from: 2560, to: 2660 },
  { ground: 'waves', from: 3520, to: 3660, fade: 30 }, { ground: 'soft', from: 4180, to: 4270 }, { ground: 'soft', from: 5260, to: 5350 },
];
/** The tops of the big dunes, where everybody takes off. */
export const TOPS = [1285, 2925, 4355, 4990];
const net = stageNet(stage, { half: HALF, bank: 7, ground: 'sand', patches: PATCHES, kickers: TOPS.map((d) => ({ d, rise: 2.9, ramp: 32, land: 42 })) });

/** Where the camp with the palms is, along the stage and beside it. */
const CAMP = { d: 3820, out: 26 };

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
  crowd(kit, CAMP.d - 30, CAMP.d + 45, 1, 5.5, 0.6);
  crowd(kit, net.finish - 45, net.finish + 20, 1, 6);
}

export const dunesea: MapData = {
  ...TEXT.maps.dunesea,
  only: 'rally',
  look: 'sand',
  folds: true,
  half: stage.half,
  net,
  grounds: {
    sand: { grip: 0.82, top: 0.97, colour: '#d9ab6c', dust: '#ecca94' },
    soft: { grip: 0.7, top: 0.8, colour: '#e6bd80', dust: '#f3d8a8' },
    waves: { grip: 0.88, colour: '#c99a5e', dust: '#ecca94', bumps: { rise: 0.5, every: 15 } },
  },
  main: { points: [], half: HALF },
  branches: [],
  river: [],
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
