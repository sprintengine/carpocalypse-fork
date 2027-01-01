/** What the red line engine gives to somebody who runs it hot all the time: `node pump.mjs <map>`. A bot steers, alone on the road, and only the boost differs. */
import './real';
import { REDLINE } from '../src/sim/addons';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race, type Racer } from '../src/sim/race';
import type { VehicleKind } from '../src/sim/vehicle';

await initPhysics();
const map = process.argv[2] as MapId;
/** How hot the engine gets before they let go. */
const WAYS = { never: 0, half: 0.5, limit: 0.95, blown: 2 };
for (const top of (process.argv[3] ?? `${REDLINE.top}`).split(',').map(Number)) for (const kind of ['jeep', 'bike', 'truck'] as VehicleKind[]) {
  Object.assign(REDLINE, { top });
  const line: string[] = [];
  for (const [way, most] of Object.entries(WAYS)) {
    let sum = 0;
    for (const seed of [1, 2, 3]) {
      const race = new Race(trackOf(map), [kind], seed, 1, 1);
      const [r] = race.racers;
      Object.assign(race, { calamity: null, pickups: null, weather: null });
      race.equip(0, { engine: 'redline' });
      const { bots } = race as unknown as { bots: { drive(r: Racer): void } };
      r.bot = true;
      race.taught = () => {
        const { lit, heat } = r.vehicle;
        bots.drive(r);
        r.controls.boost = lit ? r.fuel > 0 || heat < most : r.fuel > 0.25 && !heat;
        r.controls.move = r.controls.bomb = false;
        return true;
      };
      while (race.time < 70) { race.events = []; race.step(); }
      sum += r.progress / 3;
      race.dispose();
    }
    line.push(`${way} ${sum.toFixed(0)} m`);
  }
  console.log(map, top, kind, line.join(' | '));
}
