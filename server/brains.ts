/** What the bots of an online race have learned. The nets are part of the server, which is one file that needs nothing else beside it. */
import { school } from '../src/learned/school';

export const teach = school(import.meta.glob<string>('../src/learned/brains/*.bin', { query: '?inline', import: 'default', eager: true }));
