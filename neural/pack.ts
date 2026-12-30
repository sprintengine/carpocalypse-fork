/** Makes a small file of what was learned, for the browser: `node pack.mjs <brain.json> <out.bin>`. Every weight takes two bytes. */
import { readFileSync, writeFileSync } from 'node:fs';
import type { Brain } from '../src/learned/driver';

const [from, to] = process.argv.slice(2);
const { mean, std, layers }: Brain = JSON.parse(readFileSync(from, 'utf8'));
const parts: Buffer[] = [];
const whole = (l: ArrayLike<number>): void => void parts.push(Buffer.from(Float32Array.from(l).buffer));
whole([mean.length, layers.length, ...layers.map((l) => l.b.length)]);
whole(mean);
whole(std);
for (const { w, b } of layers) {
  const most = Math.max(...w.map(Math.abs));
  whole([most]);
  whole(b);
  parts.push(Buffer.from(Int16Array.from(w, (x) => Math.round((x / most) * 32767)).buffer));
}
writeFileSync(to, Buffer.concat(parts));
