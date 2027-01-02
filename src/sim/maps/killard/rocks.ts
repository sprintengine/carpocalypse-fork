import { rng } from '../../noise';
import { cover, HALF, land, offPad } from './survey';

/**
 * The bare rock along the shore. It was laid down flat on the floor of an ocean, and then tipped on its edge, so it stands in ridges that
 * all run the same way, like books on a shelf that has fallen over. Each is long and narrow, with a steep face on one side.
 */
export interface Ridge { x: number; y: number; z: number; yaw: number; long: number; wide: number; high: number; shape: number }
/** Which way the layers run, as a turn about the vertical axis. */
const STRIKE = 0.62;
export const SHAPES = 6;

/** `clear` is how far a place is from the edge of the nearest road, and negative on a road. */
export function ridges(clear: (x: number, z: number) => number): Ridge[] {
  const r = rng(77);
  const out: Ridge[] = [];
  const STEP = 8.5;
  for (let a = -HALF[0] + 20; a < HALF[0] - 20; a += STEP) for (let b = -HALF[1] + 20; b < HALF[1] - 20; b += STEP) {
    const [x, z, size, turn, shape, tall] = [a + (r() - 0.5) * STEP, b + (r() - 0.5) * STEP, r(), r(), r(), r()];
    const [, rock] = cover(x, z);
    const y = land(x, z);
    if (rock < 0.55 || y < 0.9 || offPad(x, z) < 60) continue;
    const long = 5 + size * 10;
    const room = clear(x, z) - 1.2;
    if (room < 1.2) continue;
    // Next to a road there are only short ones, so that none reaches into it.
    const fit = Math.min(1, (room * 2) / long);
    if (long * fit < 3) continue;
    out.push({ x, y, z, yaw: STRIKE + (turn - 0.5) * 0.3, long: long * fit, wide: (2.2 + size * 2.4) * Math.max(fit, 0.6), high: (0.9 + tall * tall * 2.6) * Math.max(fit, 0.6), shape: Math.floor(shape * SHAPES) });
  }
  return out;
}
