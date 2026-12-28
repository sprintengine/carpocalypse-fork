import type { Sound } from './audio';
import type { Playing } from './playing';
import { onRails } from './sim/maps/runawayroute';
import { clamp } from './sim/noise';
import type { Race } from './sim/race';
import { TRAIN } from './sim/railway';

export const WORDS = { warn: 'Train!', train: 'Hit by the train!', hop: 'Over the train!', coal: 'Coal!', loose: 'The train is out of control!' };

/** From when on people are told about a train, in seconds before they are at the rails. */
const EARLY = 5;
/** The whistle blows so many seconds before the engine is at a crossing. */
const WHISTLE = 4.2;
/** A bell strikes so many times a second, in time with its lamps. */
const STRIKES = 2.3;

/** Whether this racer drives on the main road towards a crossing with ringing bells, and would meet the train there. The bridges and the dips are safe. */
export function onTime(race: Race, id: number): boolean {
  const { railway, time } = race;
  const me = race.racers[id];
  if (!railway || me.finishedAt !== null || time <= 0 || !me.route.name.startsWith('main')) return false;
  return railway.rail.crossings.some(({ s, u }, i) => {
    const left = (s - me.s) / Math.max(12, me.vehicle.speed);
    if (left < 0.3 || left > EARLY || !railway.rings(i) || (railway.jumps !== null && time > railway.jumps)) return false;
    return railway.times.over(time + left, u, 4) || railway.times.until(time + left, u) < 2.5;
  });
}

/** Tells this player in words and with sounds where the train is and what it does. */
export class TrainSign {
  private toldAt = -99;
  private loose = false;
  private was = 0;
  private stroke = 0;

  constructor(private readonly sound: Sound, private readonly shout: (words: string, warning: boolean) => void) {}

  /** Another race begins. */
  clear(): void {
    this.toldAt = -99;
    this.loose = false;
    this.was = this.stroke = 0;
    this.sound.roll(0, 0);
  }

  tick(dt: number, { race, mine, eye, demo }: Playing): void {
    const { railway, calamity, time } = race;
    if (!railway || demo) return;
    const was = this.was;
    this.was = time;
    if (time <= 0 || time <= was) return;
    if (onTime(race, mine) && time - this.toldAt > 9) {
      this.toldAt = time;
      this.shout(WORDS.warn, true);
      this.sound.beep(0.4);
    }
    const { pos } = race.racers[eye].vehicle;
    /** How near something is, from 0 to 1. */
    const near = (p: { x: number; z: number }, far: number): number => clamp(1.05 - Math.hypot(p.x - pos.x, p.z - pos.z) / far, 0, 1);
    if (calamity && calamity.since !== null && !this.loose) {
      this.loose = true;
      // Whoever joins later sees for themselves how it goes.
      if (calamity.age < 3) {
        if (race.racers[mine].finishedAt === null) this.shout(WORDS.loose, true);
        this.sound.whistle(0.4, true);
      }
    }
    const { times, jumps, cars, rail } = railway;
    const wrecked = jumps !== null && time > jumps;
    const passed = (at: number): boolean => was < at && time >= at && time - was < 0.5;
    rail.crossings.forEach(({ u }, i) => {
      const p = onRails(u);
      const left = times.until(time, u);
      if (!wrecked && left <= WHISTLE && left + time - was > WHISTLE) this.sound.whistle(near(p, 330) ** 1.5 * 0.55);
      // It is heard from as far away as somebody has to decide which road to take.
      if (railway.rings(i) && Math.floor(time * STRIKES) !== Math.floor(was * STRIKES)) this.sound.ding(near(p, 150) ** 2 * 0.4, i);
    });
    if (jumps !== null && passed(jumps - 1.2)) this.sound.whistle(0.2 + 0.6 * near(onRails(rail.crossings[0].u), 420), true);
    // The wheels roll below all cars, and the engine chuffs, faster and faster.
    const pace = times.pace(time);
    const by = cars.reduce((m, c) => Math.max(m, Math.hypot(c.vx, c.vz) > 2 && Math.abs(c.x) < 490 ? near(c, 90) : 0), 0);
    this.sound.roll(by ** 1.6, pace / TRAIN.pace);
    const head = cars[0];
    if (!head || head.k || wrecked || Math.abs(head.x) > 500) return;
    this.stroke += dt * pace * 0.24;
    if (this.stroke < 1) return;
    this.stroke %= 1;
    this.sound.chuff(near(head, 150) ** 2 * 0.6, pace / TRAIN.pace);
  }
}
