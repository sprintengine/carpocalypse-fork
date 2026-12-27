import type { Sound } from './audio';
import type { Playing } from './playing';
import { WHEEL } from './sim/bigwheel';
import { biteAt } from './sim/fair';
import { clamp } from './sim/noise';
import type { Race } from './sim/race';

/** From when on people are told about the teeth, in seconds before they get there. */
const EARLY = 3.4;
export const WORDS = { teeth: 'Mind the teeth!', bite: 'Chomp!', bump: 'Boing!', corn: 'Popcorn!', wheel: 'The big wheel is coming loose!' };

/** Whether this racer drives towards the clown and would get there with his teeth down or about to come down. */
export function mind(race: Race, id: number): boolean {
  const { fair } = race.track.map;
  const me = race.racers[id];
  if (!fair || me.finishedAt !== null || race.time <= 0 || me.route.name !== fair.mouth.road) return false;
  const left = (fair.mouth.s - me.s) / Math.max(10, me.vehicle.speed);
  if (left < 0.15 || left > EARLY) return false;
  const { state, since } = biteAt(race.time + left);
  return state === 2 || since > -0.5;
}

/** Tells this player in words and with sounds what the rides of a fair are about to do. */
export class FairSign {
  private toldAt = -99;
  private wheel = false;
  /** Whether the teeth were rattling or down in the last frame. */
  private was = 0;
  private rattle = 0;

  constructor(private readonly sound: Sound, private readonly shout: (words: string, warning: boolean) => void) {}

  /** Another race begins. */
  clear(): void {
    this.toldAt = -99;
    this.wheel = false;
    this.was = 0;
  }

  tick(dt: number, { stage, race, mine, eye, demo, after }: Playing): void {
    const { fair } = stage.track.map;
    if (!fair || demo || race.time <= 0) return;
    const { time } = race;
    if (!after && mind(race, mine) && time - this.toldAt > 7) {
      this.toldAt = time;
      this.shout(WORDS.teeth, true);
      this.sound.beep(0.4);
    }
    const { calamity } = race;
    if (calamity?.plan.kind === 'wheel' && calamity.since !== null && !this.wheel) {
      this.wheel = true;
      // Whoever joins later sees for themselves where it is.
      if (calamity.age < WHEEL.creak + 1) {
        if (!after && race.racers[mine].finishedAt === null) this.shout(WORDS.wheel, true);
        this.sound.beep(0.4);
      }
    }
    // Whoever is near hears his teeth rattle and snap shut.
    const { pos } = race.racers[eye].vehicle;
    const near = clamp(1.1 - Math.hypot(pos.x - fair.mouth.x, pos.z - fair.mouth.z) / 75, 0, 1);
    const { state } = biteAt(time);
    if (near > 0 && state === 1 && (this.rattle -= dt) <= 0) {
      this.rattle = 0.15;
      this.sound.rattle(near);
    }
    if (near > 0 && state === 2 && this.was !== 2) this.sound.snap(near);
    this.was = state;
  }
}
