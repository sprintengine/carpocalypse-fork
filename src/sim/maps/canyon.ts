import { fbm, lerp, noise, smoothstep, terrace } from '../noise';
import { WATER_Y } from '../track';
import type { MapData, P, Scatter } from './map';

const MAIN: P[] = [
  [-156, 195, 8], [0, 214, 8], [143, 208, 9], [260, 169, 13], [318, 91, 21], [325, 0, 32], [305, -91, 41],
  [247, -169, 47], [143, -201, 47], [40, -195, 43], [-65, -195, 35], [-169, -182, 28], [-260, -130, 22],
  // Two hairpins through the forest.
  [-312, -101, 19.5], [-345, -76, 18.2], [-350, -50, 17.2], [-328, -32, 16.2], [-285, -30, 14.6], [-246, -27, 13.2], [-226, -7, 12],
  [-236, 17, 10.8], [-270, 32, 9], [-296, 66, 6], [-284, 128, 1.3], [-234, 182, 6],
];
const RIVER_JUMP: P[] = [
  [-100, 203, 8], [-40, 186, 9], [2, 140, 10], [34, 90, 9], [84, 66, 7], [130, 54, 4], [172, 52, 1.3], [226, 78, 8],
  [292, 128, 17],
];
const CLIFF_DROP: P[] = [
  [115, -200, 46], [45, -174, 45], [-12, -156, 44], [-70, -144, 32], [-140, -132, 27], [-200, -138, 25],
  [-250, -137, 22.6],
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
      if (roadDist(bx, bz) < 4 + size || covered(bx, bz)) continue;
      add('rock', bx, bz, size, size * 0.25);
    }
  }
  // Fence posts along the drop beside the cliff road. They break when something hits them.
  const m = track.main;
  for (const p of m.samples) {
    if (p.s < 470 || p.s > 735 || p.s % 4 !== 0) continue;
    for (const side of [-1, 1]) {
      const px = p.x - p.tz * side * (p.half + 0.4);
      const pz = p.z + p.tx * side * (p.half + 0.4);
      const beyond = track.heightAt(p.x - p.tz * side * (p.half + 9), p.z + p.tx * side * (p.half + 9));
      if (beyond > p.y - 4 || track.branches.some((b) => b.samples.some((q) => Math.hypot(q.x - px, q.z - pz) < q.half + 1))) continue;
      put('fence', px, pz, Math.atan2(p.tx, p.tz));
    }
  }
}

/** One stretch of waves, each `len` metres long. */
const wave = (s: number, a: number, b: number, amp: number, len: number): number =>
  s > a && s < b ? amp * (0.5 - 0.5 * Math.cos(((s - a) / len) * Math.PI * 2)) : 0;

/** The red canyon: a river with a waterfall, a cliff road, a forest and mud. */
export const canyon: MapData = {
  name: 'Red Canyon',
  skulls: 2,
  line: 'Leap the river, or take the long way round.',
  half: [400, 290],
  main: { points: MAIN, half: 10 },
  // Rolling bumps on the low road, and three jumps along the plateau and the forest.
  bumps: (s) => wave(s, 230, 326, 1.15, 24) + wave(s, 884, 920, 2.6, 36) + wave(s, 1120, 1156, 2.3, 36) + wave(s, 1236, 1290, 0.9, 18),
  branches: [
    { name: 'river-jump', points: RIVER_JUMP, half: 8, jump: { at: [4, 136, 0], gap: 36, ramp: 26, rise: 5.2, landRise: 3, land: 34 } },
    { name: 'cliff-drop', points: CLIFF_DROP, half: 10, jump: { at: [-16, -155, 0], gap: 26, ramp: 14, rise: 1.2, landRise: 4, land: 36 } },
  ],
  river: RIVER,
  startS: 34,
  land,
  ground: ({ x, z, y, road, river, s, branch }) => {
    const mud = road * smoothstep(1185, 1215, s) * (1 - smoothstep(1310, 1335, s)) * (branch[0] ? 0 : 1);
    const bank = (1 - smoothstep(14, 44, river)) * 0.85;
    const patches = smoothstep(0.12, 0.4, fbm(x * 0.018 + 40, z * 0.018, 3));
    return [mud, Math.max(forestAt(x, z, -120), bank, patches * 0.7), 1 - smoothstep(2.2, 4.2, y)];
  },
  surface: (track, x, z) => (track.maskAt(x, z, 1) > 0.4 ? 'mud' : 'dirt'),
  // The river jump has no strip, because it lands just before a bend and extra speed always overshoots it.
  strips: [
    { branch: 1, beforeJump: 34, lane: -2.5, top: 1.18 }, { s: 1082, lane: -3, top: 1.22 }, { s: 150, lane: 4, top: 1.35 },
    { s: 1735, lane: 4.5, top: 1.35 },
  ],
  scatter,
  // The river pours over the edge here.
  stacks: (c) => Math.hypot(c.x - RIVER[0][0], c.z - RIVER[0][1] + 8) >= 20 + c.sx,
};
