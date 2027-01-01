/** `REAL=1` in front of any of these programs races with the realistic cars. */
import { TRIAL } from '../src/sim/real';

if (process.env.REAL) TRIAL.on = true;
