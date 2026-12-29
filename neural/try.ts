/** Only in the version for trying the learned bots, which `try.config.ts` builds. */
import type { Race } from '../src/sim/race';
import type { Net } from './driver';
import { learned } from './pilots';
import { unpack } from './unpack';

const files = import.meta.glob<string>('./brains/*.bin', { query: '?url', import: 'default', eager: true });
const got = new Map<string, Promise<Net>>();
const load = (map: string): Promise<Net> => {
  const file = files[`./brains/${map}.bin`] ?? files['./brains/all.bin'];
  if (!got.has(file)) got.set(file, fetch(file).then((r) => r.arrayBuffer()).then(unpack));
  return got.get(file)!;
};

/** Gives the bots of this race their nets. Until one is there, which takes less than the countdown, they drive the way they always did. */
export function teach(race: Race, map: string): void {
  let net: Net | null = null;
  void load(map).then((n) => (net = n));
  learned(race, () => net, () => localStorage.getItem('bots') !== 'easy');
}
