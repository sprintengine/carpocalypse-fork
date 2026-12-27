import type { Last } from './sim/last';
import { clamp } from './sim/noise';
import { racing } from './sim/out';
import type { Racer } from './sim/race';
import { PACE } from './sim/vehicle';

/** How many seconds lie between two beeps, for each second that is left, and the least and the most of them. */
const BEAT = { each: 0.1, least: 0.11, most: 1 };
/** For so many seconds the signs stay on somebody who is not last any more. Two who are side by side change places many times a second. */
const STAYS = 0.35;
/** When the clock has stood at zero for so many seconds, the server is silent, and then so is the alarm. */
const SILENT = 1;
/**
 * The light of the beats. A red screen that flashes more than three times a second makes some people ill. So a beat takes
 * `fades` seconds to go down, the light never changes by more than `fastest` a second, and once the beeps come sooner than
 * every `least` seconds, it stays on.
 */
const LIGHT = { fades: 0.6, fastest: 4, least: 0.5, low: 0.3 };

/** How many seconds to wait for the next beep with so many left on the fuse. */
export const beatOf = (left: number): number => clamp(left * BEAT.each, BEAT.least, BEAT.most);

const toward = (now: number, goal: number, most: number): number => now + clamp(goal - now, -most, most);

/** Who wears the bomb on this screen, and how the alarm beats. The rules know to the step who is last, and this is what people can follow. */
export class Alarm {
  /** Who has the bomb on their roof and the ring on the map. */
  shown: Racer | null = null;
  /** Whether it is this player, and the alarm is on. */
  mine = false;
  /** How bright everything is that beats, from 0 to 1. */
  beat = 0;
  /** How bright the edge of the screen is, from 0 to 1. */
  edge = 0;
  /** For how many seconds the clock has stood at zero. */
  private stuck = 0;
  private nextIn = 0;
  /** What the light goes down from, before the limit on how fast it changes. */
  private flare = 0;
  /** How many seconds ago this player, and whoever is shown, were last. */
  private readonly ago = { mine: Infinity, shown: Infinity };

  constructor(private readonly game: Last) {}

  /** Call this once per frame. It says whether there is a beep for this player now. */
  tick(dt: number, me: Racer): boolean {
    const { marked, fuse } = this.game;
    const { ago } = this;
    ago.mine = marked === me ? 0 : ago.mine + dt;
    ago.shown = marked === this.shown ? 0 : ago.shown + dt;
    const stays = (r: Racer | null, since: number): boolean => !!marked && !!r && racing(r) && since < STAYS;
    // This player sees it on their own roof as long as the rest of the alarm is on.
    const next = stays(me, ago.mine) ? me : stays(this.shown, ago.shown) ? this.shown : marked;
    if (next !== this.shown) {
      this.shown = next;
      ago.shown = next === marked ? 0 : ago.mine;
    }
    this.stuck = marked && fuse === 0 ? this.stuck + dt : 0;
    const silent = this.stuck > SILENT;
    const on = next === me && !!me && !silent;
    // They hear it at once, and not only with the next beat.
    if (on && !this.mine) this.nextIn = 0;
    this.mine = on;

    const wait = beatOf(fuse / PACE);
    const beats = !!marked && !silent && (this.nextIn -= dt) <= 0;
    if (beats) this.nextIn = wait;
    this.flare = beats ? 1 : Math.max(0, this.flare - dt / LIGHT.fades);
    const goal = !marked || silent ? 0 : wait < LIGHT.least ? 1 : this.flare;
    this.beat = toward(this.beat, goal, dt * LIGHT.fastest);
    this.edge = toward(this.edge, on ? LIGHT.low + (1 - LIGHT.low) * goal : 0, dt * LIGHT.fastest);
    return on && beats;
  }
}
