import type { Menu } from './menu';
import { LETTERS } from './net/wire';
import { BUTTON, type Pad } from './pad';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const HOME = ['#play', '#meet', '#join'];

/** Works the screens around a race with a gamepad. It presses the same buttons that a finger or a mouse would. */
export class PadMenu {
  private where = '';
  private since = 0;
  private at = 0;
  /** The code of a friend's game, letter by letter. The last letter is the one that changes. */
  private code: string[] = [];

  constructor(private readonly pad: Pad, private readonly menu: Menu, private readonly say: (text: string) => void, private readonly join: (code: string) => void) {}

  /** Call this once per frame, after the gamepad has been read. */
  tick(mode: 'menu' | 'race' | 'results', now: number): void {
    const { pad, menu } = this;
    const where = mode === 'menu' ? menu.screen : mode;
    if (where !== this.where) {
      this.stop();
      Object.assign(this, { where, since: now, at: 0 });
    }
    if (pad.on) document.body.dataset.pad = pad.make;
    else {
      delete document.body.dataset.pad;
      this.stop();
    }
    HOME.forEach((q, i) => $(q).classList.toggle('at', pad.on && where === 'home' && i === this.at));
    if (!pad.on) return;
    const hit = (...b: number[]): boolean => b.some((i) => pad.hits.has(i));
    const yes = hit(BUTTON.A, BUTTON.MENU);
    const no = hit(BUTTON.B);
    // Some screens open by themselves while a button is still being pressed for something else.
    const settled = now - this.since > 700;
    if (hit(BUTTON.VIEW)) $('#mute').click();
    if (where === 'home') {
      if (this.code.length) this.spell(hit(BUTTON.A) || pad.step.x > 0, no || pad.step.x < 0);
      else if (yes) this.open();
      else this.at = Math.min(HOME.length - 1, Math.max(0, this.at + (pad.step.x || pad.step.y)));
    } else if (where === 'garage') {
      if (pad.step.x) menu.next(pad.step.x);
      this.map();
      if (yes && (settled || !menu.lobby)) $('#race').click();
      else if (no) $('#back').click();
    } else if (where === 'room') {
      this.map();
      const start = $<HTMLButtonElement>('#start');
      if (yes && !start.hidden) start.click();
      else if (hit(BUTTON.X)) menu.show('garage');
      else if (no) $('#back').click();
    } else if (where === 'results' && settled) {
      if (yes) $('#again').click();
      else if (no) $('#back').click();
    }
  }

  private map(): void {
    const way = Number(this.pad.hits.has(BUTTON.RB)) - Number(this.pad.hits.has(BUTTON.LB));
    if (!way) return;
    const all = [...document.querySelectorAll<HTMLElement>('#maps button')];
    all[(all.findIndex((b) => b.ariaPressed === 'true') + way + all.length) % all.length].click();
  }

  private open(): void {
    if (HOME[this.at] !== '#join') return $(HOME[this.at]).click();
    this.code = [LETTERS[0]];
    this.say('Up and down change the letter');
    this.write();
  }

  private spell(next: boolean, back: boolean): void {
    const { code } = this;
    const { y } = this.pad.step;
    if (next && code.length === 6) {
      this.stop();
      return this.join(code.join(''));
    }
    if (next) code.push(LETTERS[0]);
    else if (back) code.pop();
    else if (y) code.push(LETTERS[(LETTERS.indexOf(code.pop()!) - y + LETTERS.length) % LETTERS.length]);
    else return;
    if (code.length) this.write();
    else this.stop();
  }

  private write(): void {
    const box = $<HTMLInputElement>('#join');
    // This keeps the keyboard of a phone away.
    box.readOnly = true;
    box.value = this.code.join('');
    box.focus({ preventScroll: true });
    box.setSelectionRange(this.code.length - 1, this.code.length);
  }

  private stop(): void {
    const box = $<HTMLInputElement>('#join');
    if (!box.readOnly) return;
    this.code = [];
    box.readOnly = false;
    box.value = '';
    box.blur();
    this.say('');
  }
}
