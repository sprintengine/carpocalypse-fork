/**
 * `OLD=1` in front of any of these programs races with the cars of before, and `GAMES=last,convoy` adds the realistic ones to these games.
 */
import type { Mode } from '../src/sim/arena';
import { REAL_GAMES } from '../src/sim/real';

if (process.env.OLD) REAL_GAMES.clear();
for (const mode of process.env.GAMES?.split(',') ?? []) REAL_GAMES.add(mode as Mode);
