import type { Arena } from '../arena';
import { smoothstep } from '../noise';
import type { Ground, MapData, P, Puddle } from './map';

/**
 * A wide flat place for trying out how cars slide. Like the test yard it is not on the menu, and the live game cannot open it. The
 * whole ground is one surface at a time, which `Track.everywhere` picks, so that the same bend can be tried on all of them.
 */
const HALF: [number, number] = [230, 230];
/** The ground is flat up to here, and this high. */
const FLAT = 200;
const GROUND = 6;

/** The numbers are those of the maps: dirt and mud as on the circuits, and the others as on the rally stages. */
export const PADS: Record<string, Ground & { name: string }> = {
  dirt: { name: 'Dirt', grip: 1, colour: '#a9764a', dust: '#efb986' },
  wet: { name: 'Wet tarmac', grip: 0.78, colour: '#3d4149', dust: '#8d949c' },
  gravel: { name: 'Gravel', grip: 0.61, colour: '#8d8273', dust: '#b9ad9b' },
  sand: { name: 'Sand', grip: 0.58, top: 0.96, colour: '#d9ab6c', dust: '#ecca94' },
  mud: { name: 'Mud', grip: 1, colour: '#54321e', sound: 'mud' },
  snow: { name: 'Snow', grip: 0.5, colour: '#dfe7ee', dust: '#f4f8fc', sound: 'snow' },
  ice: { name: 'Ice', grip: 0.27, colour: '#8fc4dc', dust: '#e6f1f8', sound: 'ice' },
};

/** The lap that is painted on the ground: a long straight, a sweeping bend, a hairpin, and bends that follow each other. */
const LAP: [x: number, z: number][] = [
  [-140, 128], [-40, 130], [70, 128], [148, 114], [178, 62], [150, 14], [95, 8], [62, -24], [92, -62], [150, -84], [168, -126], [120, -150],
  [52, -132], [0, -92], [-50, -128], [-100, -152], [-150, -130], [-160, -72], [-112, -40], [-64, -18], [-72, 26], [-120, 38], [-170, 60], [-180, 104],
];
/** The middle of it, as a line of points. It is smooth, and goes through the middle between every two of those above. */
export const LINE: { x: number; z: number }[] = LAP.flatMap(([bx, bz], i) => {
  const [[px, pz], [nx, nz]] = [LAP[(i + LAP.length - 1) % LAP.length], LAP[(i + 1) % LAP.length]];
  return Array.from({ length: 12 }, (_, k) => {
    const t = k / 12;
    const at = (a: number, b: number, c: number): number => ((1 - t) ** 2 * (a + b)) / 2 + 2 * t * (1 - t) * b + (t * t * (b + c)) / 2;
    return { x: at(px, bx, nx), z: at(pz, bz, nz) };
  });
});
/** Half of its width, in metres. */
export const LAP_HALF = 8;
/** What lies along the inside of the tight bends, from this far inside the edge of the lap to this far outside it. Two tyres in it pull the car round. */
export const SPOTS: Record<'puddle' | 'grass', Puddle> = { puddle: { name: 'Puddle', grip: 0.7, drag: 8 }, grass: { name: 'Grass', grip: 0.75, drag: 3 } };
export const REACHES = [2, 2.2];
/** Where they lie: a stretch of `LINE`, and the side of it that the bend goes to. It is 1 for the left. */
export const INSIDE: { from: number; to: number; side: 1 | -1; what: keyof typeof SPOTS }[] = (() => {
  const n = LINE.length;
  const head = (i: number): number => Math.atan2(LINE[(i + 1) % n].x - LINE[i % n].x, LINE[(i + 1) % n].z - LINE[i % n].z);
  const bend = LINE.map((_, i) => {
    const d = head(i + 5) - head(i + n - 5);
    return Math.atan2(Math.sin(d), Math.cos(d));
  });
  const out: { from: number; to: number; side: 1 | -1; what: keyof typeof SPOTS }[] = [];
  for (let i = 0; i < n; i++) {
    const side = bend[i] > 0 ? 1 : -1;
    if (Math.abs(bend[i]) < 0.62) continue;
    const last = out.at(-1);
    if (last && last.to === i - 1 && last.side === side) last.to = i;
    else out.push({ from: i, to: i, side, what: 'puddle' });
  }
  return out.filter((s) => s.to - s.from > 3).map((s, i) => ({ ...s, what: i % 2 ? 'grass' : 'puddle' }));
})();
/** The left of the way round at this point of `LINE`. */
export function leftOf(i: number): [x: number, z: number] {
  const n = LINE.length;
  const [a, b] = [LINE[(i + n - 1) % n], LINE[(i + 1) % n]];
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  return [(b.z - a.z) / l, -(b.x - a.x) / l];
}
function spot(x: number, z: number): Puddle | null {
  for (const { from, to, side, what } of INSIDE) for (let i = from; i <= to; i++) {
    const [dx, dz] = [x - LINE[i].x, z - LINE[i].z];
    if (dx * dx + dz * dz > 200) continue;
    const [lx, lz] = leftOf(i);
    const across = (dx * lx + dz * lz) * side - LAP_HALF;
    if (Math.abs(dx * lz - dz * lx) < 2.6 && across > -REACHES[0] && across < REACHES[1]) return SPOTS[what];
  }
  return null;
}

/** Circles to go round, by their radius. */
export const CIRCLES = { x: 5, z: 62, radii: [10, 20, 32] };
export const DRIFT_START = { x: -130, z: 128, yaw: Math.PI / 2 };

const rim = (x: number, z: number): number => Math.max(Math.abs(x), Math.abs(z)) - FLAT - 4;
const arena: Arena = {
  plays: ['test'],
  lone: true,
  look: 'yard',
  bases: [{ x: -150, z: 0, yaw: Math.PI / 2, radius: 8 }, { x: 150, z: 0, yaw: -Math.PI / 2, radius: 8 }],
  kind: (x, z) => (rim(x, z) > 3 ? 'wall' : 'open'),
  crossings: [],
  blocks: [],
  vents: [],
  ramps: [],
  floods: [],
  flood: 0,
};

export const drift: MapData = {
  name: 'Drift yard',
  line: 'Only for trying things out.',
  half: HALF,
  arena,
  net: {
    ways: [{ name: 'the open', mark: 'none', from: 'west', to: 'east', half: FLAT, bank: 4, points: Array.from({ length: FLAT + 1 }, (_, i): P => [i * 2 - FLAT, 0, GROUND]) }],
    places: { west: 0, east: FLAT * 2 },
    finish: FLAT * 2,
  },
  grounds: PADS,
  spot,
  main: { points: [], half: 10 },
  branches: [],
  river: [],
  startS: 50,
  land: (x, z) => GROUND + 18 * smoothstep(0, 16, rim(x, z)),
  ground: () => [0, 0, 0],
  surface: () => 'dirt',
  strips: [],
  scatter: () => {},
};
