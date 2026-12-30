import { readFileSync } from 'node:fs';
import type { Racer } from '../src/sim/race';
import { Net } from '../src/learned/driver';

/** Reads `<brain.json>`, or `<brain.json>,bike=<brain.json>`: the first one drives every vehicle that has none of its own. */
export function netsFrom(brains: string): (r: Racer) => Net {
  const nets = new Map(brains.split(',').map((x) => [x.includes('=') ? x.split('=')[0] : '', new Net(JSON.parse(readFileSync(x.split('=').at(-1)!, 'utf8')))]));
  return (r) => nets.get(r.vehicle.kind) ?? nets.get('')!;
}
