import { beforeAll, expect, test } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';

beforeAll(() => initPhysics());

test.each(['canyon', 'snowpark', 'cauldron', 'runaway', 'jungle', 'stormcoast', 'carnival'] as const)('on %s a bot that falls three times at the same place goes on behind it, and a person does not', (map) => {
  const race = new Race(trackOf(map), ['jeep'], 1, 3);
  for (let i = 0; i < 60 * 6; i++) race.step();
  const [me, bot] = race.racers;
  for (const r of [me, bot]) {
    const before = r.progress;
    for (let fall = 1; fall <= 3; fall++) {
      r.wait = 0;
      race.reset(r);
      if (r === bot && fall === 3) expect(r.progress).toBeGreaterThan(before + 40);
      else expect(r.progress).toBeLessThanOrEqual(before);
    }
  }
  race.dispose();
});
