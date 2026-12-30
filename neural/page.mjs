// Puts the runs of `lap.mjs` together for the page. `node neural/page.mjs <config.json> <out.json>`
import { readFileSync, writeFileSync } from 'node:fs';
const [, , from, to] = process.argv;
const config = JSON.parse(readFileSync(from, 'utf8'));
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const runs = config.runs.map(({ file, ...look }) => {
  const { path, laps, falls } = read(file);
  const lap = laps[0] ?? null;
  const last = lap ? lap + 2.5 : config.most;
  return { ...look, lap, falls: falls.filter((f) => f.how === 'reset' && f.t < last).map((f) => f.t), path: path.filter((p) => p[0] <= last).map((p) => p.map((x, i) => +x.toFixed(i > 3 && i < 8 ? 3 : 2))) };
});
const log = readFileSync(config.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const every = Math.max(1, Math.floor(log.length / 160));
const curve = [];
for (let i = 0; i < log.length; i += every) { const part = log.slice(i, i + every); curve.push([+(part[part.length - 1].hours * 60).toFixed(2), +(part.reduce((n, r) => n + r.pace, 0) / part.length * 3.6).toFixed(1)]); }
writeFileSync(to, JSON.stringify({ words: config.words, bars: config.bars, runs, curve, land: read(config.land) }));
