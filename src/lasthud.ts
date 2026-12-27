import { $, svg, write } from './arenahud';
import type { Sound } from './audio';
import type { Playing } from './playing';
import { FUSE, type Last } from './sim/last';
import { clamp } from './sim/noise';
import { PACE } from './sim/vehicle';

/** The same bomb as on the button, with a fuse that burns. */
const BOMB = svg('<circle cx="21" cy="29" r="14" /><path d="M30 18l5-5c3-3 6-1 8 2" /><path class="lit" d="M43 5l2 7 6-3-4 6 6 4-7 1 1 7-5-5-5 4 2-7-6-2 6-3-2-6 5 3z" />');
/** How many seconds lie between two beats, for each second that is left, and the least and the most of them. */
const BEAT = { each: 0.1, least: 0.11, most: 1 };
/** How long the light of one beat lasts, in seconds. Near the end the beats come so fast that the light hardly goes down between them, and that is on purpose: a red screen that flashes many times a second makes some people ill. */
const FADES = 0.6;
/** For people who ask for less movement, the edge of the screen is simply red. */
const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How many seconds to wait for the next beat with so many left on the fuse. */
export const beatOf = (left: number): number => clamp(left * BEAT.each, BEAT.least, BEAT.most);

/** What people see and hear of the fuse in Last One Rolling. Whoever is last cannot miss it, and for the others it is a small clock. */
export class LastHud {
  /** How bright everything is that beats, from 0 to 1. The bomb on the roof does the same, whoever has it. */
  beat = 0;
  private nextIn = 0;
  private doomed = false;
  private won = false;

  constructor(private readonly game: Last, private readonly sound: Sound) {
    document.body.classList.add('last');
    $('#fuse').innerHTML = `${BOMB}<b></b>`;
  }

  dispose(): void {
    document.body.classList.remove('last', 'doomed');
  }

  /** Call this once per frame, before the vehicles are drawn. */
  tick(dt: number, { race, mine }: Pick<Playing, 'race' | 'mine'>): void {
    const { marked, fuse, over } = this.game;
    const me = marked?.id === mine;
    const left = fuse / PACE;
    if (me !== this.doomed) {
      this.doomed = me;
      document.body.classList.toggle('doomed', me);
      // They hear it at once, and not only with the next beat.
      if (me) this.nextIn = 0;
    }
    if (over && !this.won && race.racers[mine].finishedAt !== null) {
      this.won = true;
      this.sound.go();
    }
    this.beat = Math.max(0, this.beat - dt / FADES);
    if (marked && (this.nextIn -= dt) <= 0) {
      this.nextIn = beatOf(left);
      this.beat = 1;
      if (me) this.sound.beep(0.35 + 0.3 * (1 - Math.min(1, fuse / FUSE.each)));
    }
    $('#fuse').hidden = race.time < 0 || over;
    write('#fuse b', String(Math.ceil(left)));
    $('#fuse').style.setProperty('--beat', this.beat.toFixed(2));
    $('#edge').style.opacity = me ? (calm ? 0.75 : 0.3 + 0.7 * this.beat).toFixed(2) : '0';
  }

  /** What stands in the middle of the screen once this player is through, or null as long as they are not. */
  big({ race, mine }: Pick<Playing, 'race' | 'mine'>, placed: (place: number) => string): string | null {
    const me = race.racers[mine];
    if (me.finishedAt !== null) return 'You win';
    return me.outAt === null ? null : race.time - me.outAt < 2 * PACE ? placed(me.place) : '';
  }

  /** How many are left, to stand below the place. */
  get count(): string {
    return this.game.over ? '' : `of ${this.game.left}`;
  }
}
