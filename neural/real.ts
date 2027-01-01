/**
 * `OLD=1` in front of any of these programs races with the cars of before, and `GAMES=last,convoy` adds the realistic ones to these games.
 * `TWEAK='{"truck":{"grip":2.5}}'` tries other numbers for them.
 */
import type { Mode } from '../src/sim/arena';
import { raced, REAL_GAMES, type Real } from '../src/sim/real';
import type { VehicleKind } from '../src/sim/vehicle';

if (process.env.OLD) REAL_GAMES.clear();
for (const mode of process.env.GAMES?.split(',') ?? []) REAL_GAMES.add(mode as Mode);
for (const [kind, more] of Object.entries(JSON.parse(process.env.TWEAK ?? '{}') as Record<string, Partial<Real>>)) Object.assign(raced(kind as VehicleKind), more);
