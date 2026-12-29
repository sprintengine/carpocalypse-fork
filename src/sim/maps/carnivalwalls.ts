import { along, block, type Spot } from './along';
import { beside, hill, onLap } from './carnivalroute';
import { carnivalLand } from './carnivalland';
import { carnivalWays, CORN } from './carnivalways';

/**
 * What stands right beside the roads of Night Carnival: the walls of the ghost train, the barrel of the cannon, the posts of
 * the merry-go-round, the stalls under the striped roofs, and the popcorn machines that fell over. The picture is drawn from
 * the same numbers, so that everything is solid where it looks solid.
 */

/** The ghost train goes through a tunnel from here to there along its road. Its walls stand between `half` and `out` metres from the middle of the road, and are `high` metres high. */
export const TUNNEL = { road: 'ghost train', from: 150, to: 214, half: 6.7, out: 7.5, high: 9, piece: 8 };
/** Before it two boards lead people in who come from the side. They begin so many metres before it, and so far from the middle of the road. */
export const BOARDS = { before: 13, off: 11.5, thick: 0.5, high: 2.6 };
/** Two of every three pieces of its walls are open doors, so that whoever gets lost beside it can drive in. */
export const isDoor = (i: number, n: number): boolean => i > 0 && i < n - 1 && i % 3 !== 0;
/** The barrel of the cannon, along its road up to the leap. Its middle is `lift` above the road. */
export const BARREL = { road: 'cannon', from: 82, to: 103, r: 7.6, lift: 2.2, thick: 0.7 };
/** The posts that carry the roof over the merry-go-round, as how far along the lap from its middle and how far beside the road. */
export const POSTS = { along: 9, off: 11.3, r: 0.4, high: 10 };
/** The stalls under the striped roofs, with a lot of room between them to drive through. They are so long, and half as wide as `half`. Both ends of each are pointed for `nose` metres, so that people slide along them. */
export const BOOTHS = { road: 'tightrope', from: 70, to: 100, long: 10, every: 42, half: 2.5, high: 3, nose: 4 };
/** A popcorn machine on its side. It lies this far along its heap and to the right of the middle of the road, where there is the most room. */
export const MACHINE = { along: 0.65, off: 10.4, long: 2.5, wide: 1.5, high: 2.2 };

/** The place `d` metres along one of the roads. */
export const alongWay = (name: string): ((d: number) => Spot) => along(carnivalWays().find((w) => w.name === name)!.points);
/** Four posts round the merry-go-round. `d` is where that is on the lap. */
export const postsAt = (d: number): { x: number; z: number }[] =>
  [-1, 1].flatMap((a) => [-1, 1].map((o) => { const [x, z] = beside(d + a * POSTS.along, o * POSTS.off); return { x, z }; }));
/** The fallen popcorn machines. */
export const machines = (): Spot[] => CORN.map(([from, to]) => {
  const d = from + (to - from) * MACHINE.along;
  const { tx, tz } = onLap(d);
  const [x, z] = beside(d, MACHINE.off);
  return { x, z, y: carnivalLand(x, z), tx, tz };
});
/** The middles of the stalls under the roofs, on the ground. */
export function booths(): Spot[] {
  const at = alongWay(BOOTHS.road);
  return Array.from({ length: Math.floor((BOOTHS.to - BOOTHS.from) / BOOTHS.every) + 1 }, (_, i) => { const p = at(BOOTHS.from + i * BOOTHS.every); return { ...p, y: carnivalLand(p.x, p.z) }; });
}

/** The tower of the helter-skelter, in the middle of its spiral. */
export const TOWER = { x: 47, z: -95, r: 12, high: 27 };
/** All of these walls. `floor` is where the merry-go-round is on the lap. */
export function carnivalWalls(floor: number): Float32Array[] {
  const out: Float32Array[] = [];
  const pieces = (at: (d: number) => Spot, from: number, to: number, piece: number, half: number, thick: number, high: number, open?: (i: number, n: number) => boolean): void => {
    const n = Math.ceil((to - from) / piece);
    for (let i = 0; i < n; i++) if (!open?.(i, n)) for (const side of [-1, 1]) out.push(block(at(from + ((to - from) * i) / n), at(from + ((to - from) * (i + 1)) / n), side * half, side * (half + thick), -2, high));
  };
  pieces(alongWay(TUNNEL.road), TUNNEL.from, TUNNEL.to, TUNNEL.piece, TUNNEL.half, TUNNEL.out - TUNNEL.half, TUNNEL.high, isDoor);
  const [far, near] = [TUNNEL.from - BOARDS.before, TUNNEL.from].map(alongWay(TUNNEL.road));
  for (const side of [-1, 1]) {
    const at = (p: Spot, off: number): number[] => [-1.5, BOARDS.high].flatMap((up) => [p.x - p.tz * off * side, p.y + up, p.z + p.tx * off * side]);
    out.push(new Float32Array([...at(far, BOARDS.off), ...at(far, BOARDS.off + BOARDS.thick), ...at(near, TUNNEL.half), ...at(near, TUNNEL.half + BOARDS.thick)]));
  }
  pieces(alongWay(BARREL.road), BARREL.from, BARREL.to, 12, Math.sqrt(BARREL.r ** 2 - BARREL.lift ** 2), 1.3, 7);
  for (const p of booths()) {
    const at = (k: number): Spot => ({ ...p, x: p.x + p.tx * k, z: p.z + p.tz * k });
    const [end, tip] = [BOOTHS.long / 2, BOOTHS.long / 2 + BOOTHS.nose];
    out.push(new Float32Array([...block(at(-end), at(end), -BOOTHS.half, BOOTHS.half, -1.5, BOOTHS.high), ...block(at(-tip), at(tip), 0, 0, -1.5, BOOTHS.high)]));
  }
  for (const p of machines()) {
    const [a, b] = [-1, 1].map((k) => ({ ...p, x: p.x + p.tx * k * MACHINE.long, z: p.z + p.tz * k * MACHINE.long }));
    out.push(block(a, b, -MACHINE.wide, MACHINE.wide, -1, MACHINE.high));
  }
  const foot = carnivalLand(TOWER.x, TOWER.z);
  out.push(new Float32Array(Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2).flatMap((a) => [foot - 2, foot + TOWER.high].flatMap((y) => [TOWER.x + Math.cos(a) * TOWER.r, y, TOWER.z + Math.sin(a) * TOWER.r]))));
  for (const { x, z } of postsAt(floor)) {
    const p = { x, z, y: hill(floor), tx: 1, tz: 0 };
    out.push(block({ ...p, x: x - POSTS.r }, { ...p, x: x + POSTS.r }, -POSTS.r, POSTS.r, -2, POSTS.high));
  }
  return out;
}
