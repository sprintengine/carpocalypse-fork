/** What the bots of a page have learned. `neural/README.md` says how they learn. */
import { school } from './school';

/** One small file for each map and vehicle, which only loads when it is needed. */
export const teach = school(import.meta.glob<string>('./brains/*.bin', { query: '?url&no-inline', import: 'default', eager: true }));
