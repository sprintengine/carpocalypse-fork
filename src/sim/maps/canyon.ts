import { fbm, lerp, noise, smoothstep, terrace } from '../noise';
import { WATER_Y } from '../track';
import type { MapData, P, Scatter } from './map';
import { START_ROAD } from './startroad';
import { TEXT } from '../../text';

const MAIN: P[] = [
  [-156, 195, 8], [0, 214, 8], [143, 208, 9], [260, 169, 13], [318, 96, 20],
  // The climb swings from side to side on its way up to the plateau.
  [316, 66, 23], [288, 46, 25.5], [260, 28, 28], [266, 2, 30.5], [300, -10, 33], [330, -28, 35.5], [324, -58, 38],
  [290, -72, 40.5], [264, -90, 42.5], [268, -118, 44.5], [264, -148, 46.2], [238, -174, 47], [143, -201, 47], [40, -195, 43], [-65, -195, 35], [-169, -182, 28], [-260, -130, 22],
  // Two hairpins through the forest.
  [-312, -101, 19.5], [-345, -76, 18.2], [-350, -50, 17.2], [-328, -32, 16.2], [-285, -30, 14.6], [-246, -27, 13.2], [-226, -7, 12],
  [-236, 17, 10.8], [-270, 32, 9], [-296, 66, 6], [-284, 128, 1.3], [-234, 182, 6],
];
const RIVER_JUMP: P[] = [
  [-100, 203, 8], [-40, 186, 9], [2, 140, 10], [34, 90, 9], [84, 66, 7], [130, 54, 4], [172, 52, 1.3], [226, 78, 8],
  [262, 101, 13.2], [290, 109, 16.7], [313, 104, 19],
];
const CLIFF_DROP: P[] = [
  [115, -200, 46], [45, -174, 45], [-12, -156, 44], [-70, -144, 32], [-140, -132, 27], [-200, -138, 25],
  [-250, -137, 22.6],
];

/** Up through two hairpins onto the top of the tall stone in the middle, and off its far edge. */
const PILLAR: P[] = [
  [244, -170, 47], [205, -178, 47], [160, -170, 46.5], [110, -153, 46], [72, -140, 46.5], [58, -118, 47.5], [78, -104, 48.5], [116, -108, 49.5],
  [152, -106, 51], [166, -84, 52.5], [146, -66, 54], [106, -72, 55.5], [66, -84, 57], [30, -76, 58.5], [2, -56, 59.5], [-26, -36, 60],
  [-60, -12, 42], [-94, 12, 31], [-130, 35, 20], [-172, 50, 13.5], [-222, 44, 11], [-262, 31, 9.4],
];

/** The second road from the start runs along the foot of the wall, and joins the first one behind the waves. */
const START_WAY: P[] = [
  [-150, 226, 8], [-120, 230, 8], [-80, 236.5, 8], [-40, 242.5, 8.3], [1, 242.5, 8.6], [42, 241, 8.7], [82, 241, 8.8], [122, 232, 9.7], [163, 212.5, 9.7], [200, 194, 10.8],
];

const RIVER: [number, number][] = [
  [195, -123], [213, -52], [197, 26], [143, 84], [65, 113], [-26, 110], [-117, 91], [-208, 110], [-284, 130],
  [-430, 137],
];

/** The land before the road is cut through it: canyon floor, plateau, cliff walls and mesas. */
function land(x: number, z: number, river: number): number {
  const w = fbm(x * 0.012, z * 0.012, 3) * 34;
  let y = 8 + fbm(x * 0.02, z * 0.02, 3) * 7 + noise(x * 0.09, z * 0.09) * 0.7;

  // The northern plateau. It is high in the east, and it steps down towards the forest in the west.
  const top = lerp(21, lerp(29, 47, smoothstep(-52, -22, x + w * 0.15)), smoothstep(-240, -90, x));
  const plateau = terrace((-128 - z + w * 0.35) / 22);
  y = lerp(y, top + fbm(x * 0.03, z * 0.03) * 3, plateau);

  // The wall above the cliff road.
  const east = terrace((x + w * 0.2 - 317 + smoothstep(50, 125, z) * 26) / 26);
  y = lerp(y, Math.max(y, lerp(64, 34, smoothstep(0, 220, z))), east);

  // The big mesa in the middle, with a tower on top.
  const mesa = Math.hypot(x + 20, (z + 38) * 1.25) + w * 0.7;
  y = Math.max(y, lerp(y, 34, terrace((92 - mesa) / 34)));
  y = Math.max(y, lerp(y, 58, terrace((30 - mesa) / 14)));

  // Smaller buttes.
  for (const [bx, bz, r, h] of [[-190, 20, 34, 27], [120, -70, 26, 30], [-60, 150, 13, 17], [120, 150, 28, 22], [215, 100, 20, 24]]) {
    const d = Math.hypot(x - bx, z - bz) + w * 0.35;
    y = Math.max(y, lerp(y, h, terrace((r - d) / (r * 0.5))));
  }

  // Walls around the edge of the world.
  const rim = Math.min(x + 400, 290 - z, z + 290, 400 - x) + w * 0.4;
  y = lerp(y, Math.max(y, 42 + fbm(x * 0.02, z * 0.02) * 30), terrace((44 - rim) / 32) * smoothstep(8, 26, river));
  return y;
}

/** How much a place belongs to the forest in the west. */
const forestAt = (x: number, z: number, from: number): number => smoothstep(from, -215, x) * smoothstep(-235, -190, z);

function scatter({ track, r, roadDist, slope, covered, add, put }: Scatter): void {
  for (let i = 0; i < 9000; i++) {
    const x = (r() * 2 - 1) * (track.world.halfX - 12);
    const z = (r() * 2 - 1) * (track.world.halfZ - 12);
    const y = track.heightAt(x, z);
    const edge = roadDist(x, z);
    const pick = r();
    const size = r();
    // Whoever lands after the river jump runs wide here, so there is room for it.
    if (Math.hypot(x - 64, z - 55) < 13) continue;
    if (edge < 3.5 || slope(x, z) > 0.62 || covered(x, z)) continue;
    if (y < WATER_Y + 0.4) {
      if (pick < 0.12 && edge > 6) add('rock', x, z, 0.8 + size * 1.3, 0.3);
      continue;
    }
    const green = track.maskAt(x, z, 2);
    const forest = forestAt(x, z, -130);
    if (forest > 0.35 && edge > 3.5) {
      if (pick < 0.34) add(size > 0.42 ? 'tree' : 'pine', x, z, 0.85 + r() * 0.6);
      else if (pick < 0.55) add('bush', x, z, 0.7 + size * 0.8);
      else if (pick < 0.58) add('rock', x, z, 0.7 + size * 1.2, 0.2);
    } else if (green > 0.45) {
      if (pick < 0.09 && edge > 4) add('tree', x, z, 0.65 + r() * 0.45);
      else if (pick < 0.36) add('bush', x, z, 0.6 + size * 0.9);
      else if (pick < 0.45) add('rock', x, z, 0.7 + size * 1.8, 0.3);
    } else {
      if (pick < 0.045 && edge > 3) add('cactus', x, z, 0.8 + size * 0.7);
      else if (pick < 0.12) add('rock', x, z, 0.6 + size * size * 3.2, 0.3);
      else if (pick < 0.18 && fbm(x * 0.03, z * 0.03) > 0) add('bush', x, z, 0.5 + size * 0.6);
    }
  }
  // Groups of boulders along the river, in the shallows and on the banks.
  for (let i = 0; i < 1100; i++) {
    const p = track.river[Math.floor(r() * track.river.length)];
    const x = p.x + (r() - 0.5) * 56;
    const z = p.z + (r() - 0.5) * 56;
    const over = track.heightAt(x, z) - WATER_Y;
    if (over < -0.9 || over > 0.9) continue;
    for (let j = 0; j < 4; j++) {
      const [bx, bz] = [x + (r() - 0.5) * 6 * j, z + (r() - 0.5) * 6 * j];
      const size = j ? 0.5 + r() * 0.7 : 1.1 + r() * 1.1;
      if (Math.abs(bx) > track.world.halfX - 12 || Math.abs(bz) > track.world.halfZ - 12 || Math.abs(track.heightAt(bx, bz) - WATER_Y) > 1.4) continue;
      if (Math.hypot(bx - 64, bz - 55) < 13 || roadDist(bx, bz) < 4 + size || covered(bx, bz)) continue;
      add('rock', bx, bz, size, size * 0.25);
    }
  }
  // Fence posts along the drops beside the climb and on the pillar. They break when something hits them.
  const pillar = track.branches[2];
  for (const p of [...track.main.samples.filter((q) => q.s >= 470 && q.s <= 880), ...pillar.samples]) {
    if (p.d % 4 !== 0 || !p.solid) continue;
    for (const side of [-1, 1]) {
      const px = p.x - p.tz * side * (p.half + 0.4);
      const pz = p.z + p.tx * side * (p.half + 0.4);
      const beyond = track.heightAt(p.x - p.tz * side * (p.half + 9), p.z + p.tx * side * (p.half + 9));
      if (beyond > p.y - 4 || track.routes.some((b) => b.samples.some((q) => q !== p && Math.hypot(q.x - px, q.z - pz) < q.half - 0.5))) continue;
      put('fence', px, pz, Math.atan2(p.tx, p.tz));
    }
  }
}

/** One stretch of waves, each `len` metres long. */
const wave = (s: number, a: number, b: number, amp: number, len: number): number =>
  s > a && s < b ? amp * (0.5 - 0.5 * Math.cos(((s - a) / len) * Math.PI * 2)) : 0;

/** The red canyon: a river with a waterfall, a cliff road, a forest and mud. */
export const canyon: MapData = {
  ...TEXT.maps.canyon,
  skulls: 2,
  also: ['hardcore', 'last', 'rally'],
  // Nobody is offered a heist here, because it has no side roads for the attackers. The balance check can still play one.
  haul: { start: 60, checkpoints: [400, 740, 1080, 1420, 1770, 2110], zone: { s: 2460, radius: 14 } },
  half: [400, 290],
  main: { points: MAIN, half: 10 },
  // Rolling bumps on the low road, and three jumps along the plateau and the forest.
  bumps: (s) => wave(s, 196, 292, 0.7, 24) + wave(s, 976, 1028, 2.6, 52) + wave(s, 1212, 1262, 2.3, 50) + wave(s, 1292, 1346, 0.45, 18),
  branches: [
    { name: 'river-jump', points: RIVER_JUMP, half: 8, jump: { at: [4, 136, 0], gap: 36, ramp: 26, rise: 5.2, landRise: 0, land: 34, climb: 24, slope: 8 } },
    { name: 'cliff-drop', points: CLIFF_DROP, half: 10, jump: { at: [-16, -155, 0], gap: 24, ramp: 14, rise: 2.4, landRise: 0.8, land: 36, slope: 2.5 } },
    { name: 'pillar', points: PILLAR, half: 8, jump: { at: [-26, -36, 0], gap: 42, ramp: 14, rise: 1.6, landRise: 3, land: 40, slope: 3 } },
    { name: 'start road', points: START_WAY, half: START_ROAD, start: 'right' },
  ],
  river: RIVER,
  cliff: [-45, 270, 35],
  startS: 46,
  land,
  ground: ({ x, z, y, road, river, s, branch }) => {
    const mud = road * smoothstep(1285, 1315, s) * (1 - smoothstep(1410, 1435, s)) * (branch[0] ? 0 : 1);
    const bank = (1 - smoothstep(14, 44, river)) * 0.85;
    const patches = smoothstep(0.12, 0.4, fbm(x * 0.018 + 40, z * 0.018, 3));
    return [mud, Math.max(forestAt(x, z, -120), bank, patches * 0.7), 1 - smoothstep(2.2, 4.2, y)];
  },
  lies: (x, z, track) => ({ mud: track.maskAt(x, z, 1) }),
  surface: (track, x, z) => (track.maskAt(x, z, 1) > 0.4 ? 'mud' : 'dirt'),
  strips: [
    { branch: 1, beforeJump: 34, lane: -2.5, top: 1.18 }, { s: 1182, lane: -3, top: 1.22 }, { s: 150, lane: 4, top: 1.35 },
    { s: 1835, lane: 4.5, top: 1.35 },
    // Heavy cars need a push over the river and past the pillar, also from a standstill. It is a gentle one, because the river jump
    // lands just before a bend, and it lies across the whole road, so that nobody misses it. Bots and bikes stay in the air for longer.
    // They get over both without a push, and with one they overshoot the bend behind the river.
    ...[0, 2].flatMap((branch) => [-4.4, 0, 4.4].map((lane) => ({ branch, beforeJump: 34, lane, top: 1.15, heavy: true as const }))),
  ],
  scatter,
  // The river pours over the edge here.
  stacks: (c) => Math.hypot(c.x - RIVER[0][0], c.z - RIVER[0][1] + 8) >= 20 + c.sx,
};
