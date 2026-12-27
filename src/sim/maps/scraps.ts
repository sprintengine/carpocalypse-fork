import type { PropShape } from '../props';
import type { Sample } from '../track';
import type { Scatter } from './map';

/**
 * What Scrapyard City is built out of, and where it stands. Everything is one of a few pieces, which `src/render/scrap.ts`
 * draws from the sizes here. Z runs along the road beside which a piece stands.
 */

/** A flat car: half of its length and width, and how much a pile grows with each one. */
export const CAR = { long: 2.2, wide: 0.95, high: 0.56 };
/** The one on top of a pile is not quite as flat as the others, so it is so much higher. */
const WHOLE = 0.6;
/** A container: half of its length and width, and its height. */
export const BOX = { long: 6, wide: 1.3, high: 2.7 };
/** Whatever stands on a heap reaches this far into it, so that none of it hangs in the air on the lower side. */
export const FOOT = 1.6;
/** A slanted guard in front of something solid: how far it reaches towards those who come, how far from the middle of the road its tip is, and its height. */
interface Guard { long: number; tip: number; high: number }
/** The giant washer that stands round the road in the first bend: its hole, its edge, how high its middle is, half of its thickness, and where its feet stand. */
export const WASHER = { hole: 17, edge: 22, up: 8, half: 0.9, from: 14.9, to: 20.5, guard: { long: 12, tip: 21.5, high: 4 } };
/**
 * The frames at both ends of the Crusher: from and to where their legs reach beside the middle of the road, half of their depth, and
 * how high the lowest part above the road is. The tips of the guards are farther out than the road is wide in front of them, so
 * whoever misses the way through meets a slanted side and slides along it into the Crusher. Those at the exit are for whoever comes back.
 */
export const PRESS = { from: 6.4, to: 10.6, half: 5, clear: 9.5, top: 17, guard: { long: 17, tip: 13.6, high: 3.6 } };
/** Its legs stand farther back than the walls in front of them, because the road begins to bend here and nobody should hit a corner. */
export const EXIT = { ...PRESS, from: 7.4, to: 9.8, guard: { long: 9, tip: 10.2, high: 3.6 } };
/** The water tower: how far its legs are from its middle, and how high the tank is. */
export const TANK = { legs: 3.4, up: 13, r: 4.6, high: 6.5 };

/** The gate of the evacuation zone, and the shelter behind the end of the road: half of their width, their height, and half of their depth. */
export const PORTAL = { half: 10.9, high: 9, thick: 0.6 };
export const SHELTER = { half: 17, high: 15, thick: 4.5 };

const { hypot, atan2, cos, sin, PI, round } = Math;

const block = (x: number, z: number, low: number, high: number, cx = 0, cz = 0): Float32Array =>
  new Float32Array([-x, x].flatMap((a) => [low, high].flatMap((y) => [-z, z].flatMap((c) => [cx + a, y, cz + c]))));
/**
 * The upper corners of a guard: a triangle that leads from its tip to the inner side of a leg. The tip lies in the ground and
 * the guard rises from there, because an upright edge would stop whoever hits it with the middle of the car.
 */
export const guardOf = ({ from, to, half, guard }: { from: number; to: number; half: number; guard: Guard }, side: number): [x: number, y: number, z: number][] =>
  [[side * from, guard.high, -half], [side * to, guard.high, -half], [side * guard.tip, -0.6, -half - guard.long]];
const guards = (on: Parameters<typeof guardOf>[0]): Float32Array[] =>
  [-1, 1].map((side) => new Float32Array(guardOf(on, side).flatMap(([x, y, z]) => [x, -FOOT, z, x, y, z])));
const frame = (on: typeof PRESS): Float32Array[] =>
  [...[-1, 1].map((side) => block((on.to - on.from) / 2, on.half, -FOOT, on.top, (side * (on.from + on.to)) / 2)), ...guards(on)];
/** A few pieces of a ring that stands upright across the road. */
const ring = (): Float32Array[] => Array.from({ length: 16 }, (_, i) => {
  const corners = [i, i + 1].flatMap((k) => [WASHER.hole, WASHER.edge].map((r) => [cos((k / 8) * PI) * r, WASHER.up + sin((k / 8) * PI) * r]));
  return new Float32Array(corners.flatMap(([x, y]) => [-WASHER.half, WASHER.half].flatMap((z) => [x, y, z])));
});

/** How many cars or containers lie on top of each other in each kind of pile. The walls of the Crusher are made of the last three. */
export const PILES = { 'cars-3': 3, 'cars-5': 5, 'cars-8': 8, 'wall-8': 8, 'wall-10': 10, 'wall-12': 12, 'box-1': 1, 'box-2': 2, 'box-3': 3 } as const;
export type Pile = keyof typeof PILES;
export const isPile = (kind: string): kind is Pile => kind in PILES;
const sizeOf = (kind: Pile): typeof CAR => (kind.startsWith('box') ? BOX : CAR);

/** Only what is beside a road and light flies to pieces. All that a fight between two roads can touch is light, so it stops nobody. */
export const SCRAPS: Record<string, PropShape> = {
  ...Object.fromEntries((Object.keys(PILES) as Pile[]).map((kind): [string, PropShape] => {
    const { long, wide, high } = sizeOf(kind);
    return [kind, { solid: 'hulls', parts: () => [block(wide, long, -FOOT, high * PILES[kind] + (kind.startsWith('box') ? 0 : WHOLE))] }];
  })),
  tyre: { solid: 'breaks' },
  tyres: { solid: 'breaks' },
  drums: { solid: 'breaks' },
  washer: { solid: 'hulls', parts: () => [...ring(), ...guards(WASHER)] },
  press: { solid: 'hulls', parts: () => frame(PRESS) },
  exit: { solid: 'hulls', parts: () => frame(EXIT) },
  tank: { solid: 'hulls', parts: () => [-1, 1].flatMap((x) => [-1, 1].map((z) => block(0.35, 0.35, -FOOT, TANK.up, x * TANK.legs, z * TANK.legs))) },
  portal: { solid: 'hulls', parts: () => [-1, 1].map((side) => block(PORTAL.thick, PORTAL.thick, -FOOT, PORTAL.high, side * PORTAL.half)) },
  shelter: { solid: 'hulls', parts: () => [block(SHELTER.half, SHELTER.thick, -FOOT, SHELTER.high)] },
  // The cranes are only drawn. Nobody gets near their feet, and their magnets hang above everybody.
  crane: { solid: 'no' },
};

/** What the map knows about its roads. */
export interface Roads {
  clear: (x: number, z: number) => number;
  onMain: (d: number) => { x: number; z: number; tx: number; tz: number };
  places: Record<string, number>;
  crusher: { gate: number; from: number; to: number; exit: number; half: number };
  zone: number;
}

/** Where the cranes stand: a distance along the main road, and how far to the right of it. Their arms reach across it. */
const CRANES: [d: number, side: number][] = [[262, -47], [930, 44], [1046, -46], [1118, 47], [1600, -47], [1925, 47]];

/** What stands along the road here: how often there is something, and what, with the common ones more than once. */
function mixOf(s: number, across: boolean, { places: p, crusher }: Roads): { often: number; low: Pile[]; high: Pile[] } {
  if (across) return { often: 0.75, low: ['cars-5', 'cars-3', 'box-1', 'cars-8', 'cars-5'], high: ['box-1', 'cars-8'] };
  if (s < p.rust) return { often: 0.95, low: ['box-2', 'box-1', 'box-2'], high: ['box-2', 'cars-8'] };
  if (s < p.washer) return { often: 0.92, low: ['cars-5', 'cars-8', 'cars-3', 'cars-8', 'box-1'], high: ['cars-8', 'box-1'] };
  if (s < p.cranes - 90) return { often: 0.8, low: ['box-1', 'cars-5', 'cars-8', 'box-2', 'cars-3'], high: ['box-1', 'box-2'] };
  if (s < crusher.from - 110) return { often: 0.85, low: ['box-1', 'box-2', 'cars-5'], high: ['box-2', 'box-1'] };
  if (s < p.crusher) return { often: 0.95, low: ['cars-8', 'cars-5', 'cars-8'], high: ['cars-8'] };
  if (s < p.bumper) return { often: 0.8, low: ['cars-5', 'cars-8', 'box-1', 'cars-3'], high: ['cars-8', 'box-1'] };
  // Container Row is a street between walls of containers.
  if (s < p.row) return { often: 0.98, low: ['box-3', 'box-2', 'box-3'], high: ['box-3', 'box-2'] };
  // The last straight is lower, so that the light at its end is seen from far away.
  return { often: 0.75, low: ['box-1', 'cars-5', 'cars-3'], high: ['box-1'] };
}

/** Stands everything in its place. The high roads count as roads, although the ground below them is free. */
export function scraps({ track, r, put }: Scatter, roads: Roads): void {
  const { clear, onMain, places, crusher, zone } = roads;
  const { halfX, halfZ } = track.world;
  const inside = (x: number, z: number): boolean => Math.abs(x) < halfX - 8 && Math.abs(z) < halfZ - 8;
  const taken: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number, room: number): boolean => taken.every((q) => hypot(q.x - x, q.z - z) > q.r + room);
  const take = (x: number, z: number, room: number): void => void taken.push({ x, z, r: room });

  /** Puts a pile beside a road, `away` metres from its edge to the middle of the pile, when every corner of it stays `gap` metres away from all roads. */
  const pile = (kind: Pile, p: Sample, side: number, away: number, gap: number, lean = 0, edge = clear): boolean => {
    const { long, wide } = sizeOf(kind);
    const out = side * (p.half + away);
    const [x, z] = [p.x - p.tz * out, p.z + p.tx * out];
    const yaw = atan2(p.tx, p.tz) + lean;
    const along = [-long, 0, long].map((d): [number, number] => [x + sin(yaw) * d, z + cos(yaw) * d]);
    if (!inside(x, z) || along.some(([a, b]) => edge(a, b) < gap + wide || !free(a, b, wide))) return false;
    // On a steep slope the lower side would hang in the air.
    const lowest = Math.min(...along.flatMap(([a, b]) => [-wide, wide].map((d) => track.heightAt(a + cos(yaw) * d, b - sin(yaw) * d))));
    if (lowest < track.heightAt(x, z) - FOOT + 0.15) return false;
    put(kind, x, z, yaw + (r() < 0.5 ? PI : 0));
    for (const d of [-0.75, -0.25, 0.25, 0.75]) take(x + sin(yaw) * d * long, z + cos(yaw) * d * long, wide + 0.25);
    return true;
  };

  // What people remember comes first, and everything else goes round it.
  const landmark = (kind: string, d: number, side: number, room: number): void => {
    const p = onMain(d);
    const [x, z] = [p.x - p.tz * side, p.z + p.tx * side];
    // It looks at the road, because the arm of a crane has to reach over it.
    put(kind, x, z, atan2(p.x - x, p.z - z));
    take(x, z, room);
  };
  for (const [d, side] of CRANES) landmark('crane', d, side, 4);
  /** Puts something across the road, and keeps the place of its legs and its guards free of anything else. */
  const across = (kind: string, d: number, on: typeof PRESS | typeof WASHER, back = false): void => {
    const { x, z, tx, tz } = onMain(d);
    const [fx, fz] = back ? [-tx, -tz] : [tx, tz];
    put(kind, x, z, atan2(fx, fz));
    const mid = (on.from + on.to) / 2;
    for (const side of [-1, 1]) for (let q = on.half; q > -on.half - on.guard.long; q -= 2) {
      const out = side * (q > -on.half ? mid : mid + ((on.guard.tip - mid) * (-on.half - q)) / on.guard.long);
      take(x + fx * q - fz * out, z + fz * q + fx * out, 2.4);
    }
  };
  across('washer', places.bend, WASHER);
  across('press', crusher.gate, PRESS);
  across('exit', crusher.exit, EXIT, true);
  const [goal, end] = [onMain(zone), onMain(places.end)];
  put('portal', goal.x, goal.z, atan2(goal.tx, goal.tz));
  for (const side of [-1, 1]) take(goal.x - goal.tz * side * PORTAL.half, goal.z + goal.tx * side * PORTAL.half, 1.5);
  put('shelter', end.x + end.tx * 13, end.z + end.tz * 13, atan2(end.tx, end.tz));
  for (const side of [-12, 0, 12]) take(end.x + end.tx * 13 - end.tz * side, end.z + end.tz * 13 + end.tx * side, 7);
  landmark('tank', places.crusher + 172, -48, 6);
  landmark('tank', places.washer - 40, 46, 6);

  // The walls of the Crusher stand on both sides, two rows deep, from one frame to the other. Their front lies a little behind
  // that of the frames, and there is no gap between two piles, so that whoever scrapes along them is not held by a corner.
  const count = round((crusher.to - crusher.from) / (CAR.long * 2));
  for (let i = 0; i < count; i++) for (const side of [-1, 1]) for (const row of [0, 1]) {
    const p = onMain(crusher.from + ((i + 0.5) * (crusher.to - crusher.from)) / count);
    const out = side * (PRESS.from + 0.15 + CAR.wide + row * CAR.wide * 2.05);
    const [x, z] = [p.x - p.tz * out, p.z + p.tx * out];
    put(row ? (r() < 0.5 ? 'wall-12' : 'wall-10') : r() < 0.5 ? 'wall-10' : 'wall-8', x, z, atan2(p.tx, p.tz) + (r() < 0.5 ? PI : 0));
    take(x, z, CAR.long);
  }

  // Two rows on the outside of all roads: one at the foot of the heaps, and one on their slopes. Closer to the road,
  // whoever is pushed off it gets stuck between them, and the heist gets too hard for the tanker.
  for (const w of track.routes) {
    const cut = w.name.startsWith('cut');
    for (const [away, often] of [[10, 1], [19, 0.62]] as const) for (const side of [-1, 1]) {
      for (let d = 2; d < w.samples.length * w.step;) {
        const p = w.samples[Math.min(w.samples.length - 1, round(d / w.step))];
        const mix = mixOf(p.s, cut, roads);
        const list = away < 15 ? mix.low : mix.high;
        const kind = list[Math.floor(r() * list.length)];
        const stands = r() < mix.often * often && pile(kind, p, side, away + r() * 0.8, away - 1.6 - sizeOf(kind).wide, (r() - 0.5) * (away < 15 ? 0.06 : 0.3));
        d += stands ? sizeOf(kind).long * 2 + 0.5 : 3;
      }
    }
  }

  for (const w of track.routes) {
    const main = w.name.startsWith('main');
    // Old tyres, dug in halfway, show where the edges of the main road are.
    const every = round((main ? 9 : 14) / w.step);
    w.samples.forEach((p, i) => {
      if (i % every || p.deck || !p.solid || p.s > zone + 40) return;
      for (const side of [-1, 1]) {
        const out = side * (p.half + 0.65);
        const [x, z] = [p.x - p.tz * out, p.z + p.tx * out];
        if (clear(x, z) > 0.45) put('tyre', x, z, atan2(p.tx, p.tz));
      }
    });
    // Light things lie between two roads, low enough to look over.
    if (!main) continue;
    for (let i = 4; i < w.samples.length; i += round(7 / w.step)) for (const side of [-1, 1]) {
      const p = w.samples[i];
      const out = side * (p.half + 3.2 + r() * 1.2);
      const [x, z] = [p.x - p.tz * out, p.z + p.tx * out];
      const [pick, yaw] = [r(), r() * PI * 2];
      if (pick > 0.55 || clear(x, z) < 2.4 || !free(x, z, 1.6)) continue;
      put(pick < 0.34 ? 'tyres' : 'drums', x, z, yaw, 0.9 + r() * 0.25);
      take(x, z, 1.2);
    }
  }
}
