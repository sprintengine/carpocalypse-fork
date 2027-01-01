/** Measures what one decision costs. */
import './real';
import { readFileSync } from 'node:fs';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { look, Net, SEES } from '../src/learned/driver';

await initPhysics();
const race = new Race(trackOf('canyon'), [], 1);
for (let i = 0; i < 900; i++) race.step();
const net = new Net(JSON.parse(readFileSync(process.argv[2], 'utf8')));
const see = new Float32Array(SEES);
const last = [0, 0, 0, 0, 0];
const time = (n: number, f: (i: number) => void): number => { const t = performance.now(); for (let i = 0; i < n; i++) f(i); return ((performance.now() - t) / n) * 1000; };
const bots = (race as unknown as { bots: { drive(r: unknown): void } }).bots;
for (let k = 0; k < 2; k++) {
  const [a, b, c, d] = [time(8000, (i) => look(race, race.racers[i % 20], last, see)), time(8000, () => net.run(see)), time(8000, (i) => bots.drive(race.racers[i % 20])), time(300, () => { race.events = []; race.step(); })];
  if (k) console.log(`look ${a.toFixed(1)} µs, net ${b.toFixed(1)} µs, a bot today ${c.toFixed(1)} µs a step, a whole step with 20 cars ${d.toFixed(0)} µs; 20 nets ${(((a + b) * 20) / 4).toFixed(0)} µs a step, 20 bots ${(c * 20).toFixed(0)} µs`);
}
