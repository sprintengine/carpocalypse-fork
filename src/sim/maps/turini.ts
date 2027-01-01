import { TEXT } from '../../text';
import { fbm, noise, smoothstep } from '../noise';
import type { MapData, Patch, Scatter } from './map';
import { crowd, each, edge, wood } from './rally/roadside';
import { stageNet, stageOf } from './rally/survey';
import survey from './rally/turini.json';

/**
 * The hairpins below the Col de l'Orme in the French Alps, on the road from the Col de Turini down to Lucéram, which the Monte
 * Carlo Rally has used many times. The road falls 270 metres in fourteen hairpins and about forty other bends. Everything is a third
 * bigger than it really is, because a tanker has to get round the hairpins.
 */
const stage = stageOf(survey);
/** Half of the width of the road. */
const HALF = 3.8;

/**
 * What lies on the road. It begins in the snow, and below that the road is wet from what melts. Then it is dry, but there is still
 * ice where the sun never comes, and gravel where cars have cut the corners.
 */
const PATCHES: Patch[] = [
  { ground: 'snow', from: 0, to: 440, fade: 1 }, { ground: 'ice', from: 440, to: 500, fade: 12 }, { ground: 'snow', from: 500, to: 720, fade: 12 },
  { ground: 'wet', from: 720, to: 1105 }, { ground: 'gravel', from: 1105, to: 1235, fade: 12 }, { ground: 'wet', from: 1235, to: 1500 },
  { ground: 'gravel', from: 1745, to: 1850, fade: 12 }, { ground: 'ice', from: 2075, to: 2135, fade: 12 }, { ground: 'gravel', from: 2420, to: 2550, fade: 12 },
  { ground: 'wet', from: 2850, to: 3060 }, { ground: 'ice', from: 3150, to: 3200, fade: 12 }, { ground: 'gravel', from: 3435, to: 3625, fade: 12 },
  { ground: 'wet', from: 3740, to: 3960 }, { ground: 'ice', from: 4150, to: 4205, fade: 12 },
];
const net = stageNet(stage, { half: HALF, bank: 3, ground: 'tar', patches: PATCHES });

/** How much snow lies on the land, from 0 to 1. There is more of it further up. */
export const snowAt = (x: number, z: number, y: number): number => smoothstep(-0.12, 0.18, (y - 345) / 170 + fbm(x * 0.021, z * 0.021, 3) * 0.55);

/** The low stone walls of this road stand where the land falls away beside it. */
export const WALL = { long: 1.7, high: 0.72, thick: 0.26 };

/** The mountain. It climbs steeply beside the road, but no wall stands right at its edge. */
function land(x: number, z: number): number {
  const real = stage.land(x, z) + fbm(x * 0.05 + 7, z * 0.05, 2) * 3.4;
  const { off, y } = stage.beside(x, z);
  if (off === Infinity) return real;
  const out = Math.max(0, off - HALF);
  return Math.min(real, y + 0.4 + out * 0.55 + (out / 9) ** 3);
}

function scatter(kit: Scatter): void {
  const { track, r, roadDist, put, add, slope } = kit;
  each(kit, 4, (p, i, all) => {
    const [a, b] = [all[Math.max(0, i - 4)], all[Math.min(all.length - 1, i + 4)]];
    const bend = Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz);
    for (const side of [-1, 1] as const) {
      const [x, z] = edge(p, side * 1.15);
      const [fx, fz] = edge(p, side * 9);
      const drop = p.y - track.heightAt(fx, fz);
      // There is one on the outside of every sharp bend with a drop behind it. On a straight some pieces are missing.
      const outside = bend * side < -0.12;
      if (drop < 1.6 || roadDist(x, z) < 0.8 || (!outside && noise(p.s * 0.013 + side * 9, 3) < -0.1)) continue;
      put('parapet', x, z, Math.atan2(p.tx, p.tz));
    }
  });
  wood(kit, { count: 8200, far: 3400, steep: 1.5, near: 4.5, wide: 56, thin: 0.2 }, (x, z, pick) => {
    const snow = snowAt(x, z, track.heightAt(x, z));
    return pick > 0.94 ? 'bush' : pick < 0.25 + snow * 0.7 ? 'snowpine' : 'pine';
  }, [0.95, 1.8]);
  for (let i = 0; i < 900; i++) {
    const p = track.main.samples[Math.floor(r() * track.main.samples.length)];
    const [x, z] = edge(p, (r() < 0.5 ? -1 : 1) * (3.5 + r() * 40));
    const size = r();
    if (roadDist(x, z) > 3 + size * 2 && slope(x, z) > 0.35) add('rock', x, z, 0.6 + size * size * 2, 0.35);
  }
  // Hotels where it begins and where it ends.
  const at = (d: number, out: number, turn = 0): void => {
    const p = track.sampleAt(track.main, d);
    const [x, z] = edge(p, out);
    if (roadDist(x, z) > 8) put('hotel', x, z, Math.atan2(p.x - x, p.z - z) + turn);
  };
  at(40, -14);
  at(95, -15, 0.1);
  at(net.finish + 40, 15, -0.1);
  crowd(kit, 60, 130, 1, 4.5);
  // The best places are where the cars turn round.
  for (const d of [555, 915, 1185, 1605, 2310, 2680, 3110, 3580, 4320]) for (const side of [-1, 1] as const) crowd(kit, d - 35, d + 35, side, 4.5, 0.75);
  crowd(kit, net.finish - 40, net.finish + 20, 1, 5);
}

/** A hotel is this wide, high and deep, up to its eaves. */
export const HOTEL = { wide: 7.5, high: 6.6, deep: 5 };
const box = (x: number, low: number, high: number, z: number): Float32Array => new Float32Array([-x, x].flatMap((a) => [low, high].flatMap((b) => [-z, z].flatMap((c) => [a, b, c]))));

export const turini: MapData = {
  ...TEXT.maps.turini,
  only: 'rally',
  look: 'alps',
  folds: true,
  half: stage.half,
  wild: { grip: 0.5, top: 0.7, on: 'grass' },
  net,
  grounds: {
    tar: { on: 'tarmac', grip: 1, colour: '#5b5d63', dust: '#a9abae' },
    wet: { on: 'wet', grip: 0.78, colour: '#34373e', dust: '#8d949c' },
    gravel: { on: 'gravel', grip: 0.6, colour: '#8d8273', dust: '#b9ad9b' },
    snow: { on: 'snow', grip: 0.48, top: 0.95, sound: 'snow', colour: '#dfe7ee', dust: '#f4f8fc' },
    ice: { on: 'ice', grip: 0.27, sound: 'ice', colour: '#a9c6d8', dust: '#e6f1f8' },
  },
  main: { points: [], half: HALF },
  branches: [],
  river: [],
  cliff: [649, -87, 53],
  startS: 62,
  land,
  ground: ({ x, z, y }) => [0, 0.5 + fbm(x * 0.02, z * 0.02, 2) * 0.5, snowAt(x, z, y)],
  surface: () => 'dirt',
  strips: [],
  scatter,
  shapes: {
    snowpine: { solid: 'trunk', radius: 0.36, half: 2.6, lift: 2.4 },
    parapet: { solid: 'hulls', parts: () => [box(WALL.thick, -0.7, WALL.high, WALL.long)] },
    hotel: { solid: 'hulls', parts: () => [box(HOTEL.wide, -3, HOTEL.high, HOTEL.deep)] },
  },
};
