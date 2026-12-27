import type { Mode } from '../../src/sim/maps';
import type { Check } from '../check';
import { convoy } from './convoy';
import { flags } from './flags';
import { hardcore } from './hardcore';
import { heist } from './heist';
import { hill } from './hill';
import { infected } from './infected';
import { last } from './last';
import { race } from './race';

/** What to count in each mode. A new mode does not compile until it has a file of its own here, so nobody forgets it. The test yard is no game. */
export const CHECKS: Record<Exclude<Mode, 'test'>, Check<any>> & { test?: undefined } = { race, flags, infected, hill, last, hardcore, convoy, heist };
