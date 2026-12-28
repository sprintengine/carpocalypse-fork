import { Alarm } from './alarm';
import { $, svg, write } from './arenahud';
import type { Sound } from './audio';
import type { Playing } from './playing';
import { FUSE, type Last } from './sim/last';
import { PACE } from './sim/vehicle';
import { TEXT } from './text';

/** The same bomb as on the button, with a fuse that burns. */
const BOMB = svg('<circle cx="21" cy="29" r="14" /><path d="M30 18l5-5c3-3 6-1 8 2" /><path class="lit" d="M43 5l2 7 6-3-4 6 6 4-7 1 1 7-5-5-5 4 2-7-6-2 6-3-2-6 5 3z" />');
/** For people who ask for less movement, the edge of the screen is simply red. */
const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What people see and hear of the fuse in Last One Rolling. Whoever is last cannot miss it, and for the others it is a small clock. */
export class LastHud {
  /** Who has the bomb, and how it beats. */
  readonly alarm: Alarm;
  private doomed = false;
  private won = false;

  constructor(private readonly game: Last, private readonly sound: Sound) {
    this.alarm = new Alarm(game);
    document.body.classList.add('last');
    $('#fuse').innerHTML = `${BOMB}<b></b>`;
  }

  dispose(): void {
    document.body.classList.remove('last', 'doomed');
  }

  /** Call this once per frame, before the vehicles are drawn. */
  tick(dt: number, { race, mine }: Pick<Playing, 'race' | 'mine'>): void {
    const { game, alarm } = this;
    const { fuse, over } = game;
    if (alarm.tick(dt, race.racers[mine])) this.sound.beep(0.35 + 0.3 * (1 - Math.min(1, fuse / FUSE.each)));
    if (alarm.mine !== this.doomed) {
      this.doomed = alarm.mine;
      document.body.classList.toggle('doomed', this.doomed);
    }
    if (over && !this.won && race.racers[mine].finishedAt !== null) {
      this.won = true;
      this.sound.go();
    }
    $('#fuse').hidden = race.time < 0 || over;
    write('#fuse b', String(Math.ceil(fuse / PACE)));
    $('#fuse').style.setProperty('--beat', alarm.beat.toFixed(2));
    $('#edge').style.opacity = (calm ? (alarm.mine ? 0.75 : 0) : alarm.edge).toFixed(2);
  }

  /** What stands in the middle of the screen once this player is through, or null as long as they are not. */
  big({ race, mine }: Pick<Playing, 'race' | 'mine'>, placed: (place: number) => string): string | null {
    const me = race.racers[mine];
    if (me.finishedAt !== null) return TEXT.race.youWin;
    return me.outAt === null ? null : race.time - me.outAt < 2 * PACE ? placed(me.place) : '';
  }

  /** How many are left, to stand below the place. */
  get count(): string {
    return this.game.over ? '' : TEXT.last.left(this.game.left);
  }
}
