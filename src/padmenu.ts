import type { Menu } from './menu';
import type { Nameplate } from './nameplate';
import { CODE, LONGEST } from './net/wire';
import { BUTTON, type Pad } from './pad';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const HOME = ['#play', '#meet', '#join', '#call'];
/** What a name can be made of with a gamepad. */
const SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ';
const CODES = SIGNS.trim();

/** Works the screens around a race with a gamepad. It presses the same buttons that a finger or a mouse would. */
export class PadMenu {
  private where = '';
  private since = 0;
  private at = 0;
  /** The code of a friend's game, letter by letter. The last letter is the one that changes. */
  private code: string[] = [];
  /** The button of the settings or of the garage that the next press is for. */
  private panel: HTMLElement | null = null;

  constructor(private readonly pad: Pad, private readonly menu: Menu, private readonly plate: Nameplate, private readonly say: (text: string) => void, private readonly join: (code: string) => void) {}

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
    const hit = (...b: number[]): boolean => b.some((i) => pad.hits.has(i));
    const yes = hit(BUTTON.A, BUTTON.MENU);
    const no = hit(BUTTON.B);
    const open = pad.on && document.body.classList.contains('settings');
    const area = open ? '#settings' : pad.on && where === 'garage' && menu.fitting ? '#fit' : '';
    if (!area || !this.panel?.getClientRects().length || !this.panel.closest(area)) this.mark(area ? $(open ? '#settings input' : '#parts button') : null);
    if (!pad.on) {
      // Somebody has gone over to the keyboard.
      this.plate.box.readOnly = false;
      return;
    }
    // Some screens open by themselves while a button is still being pressed for something else.
    const settled = now - this.since > 700;
    if (hit(BUTTON.VIEW)) $('#mute').click();
    if (this.plate.open) this.sign(yes, pad.step.x > 0, no || pad.step.x < 0);
    else if (open) {
      const slider = this.panel instanceof HTMLInputElement ? this.panel : null;
      if (no || hit(BUTTON.MENU)) $('#close').click();
      else if (hit(BUTTON.A)) this.panel?.id === 'who' ? this.plate.show(true) : this.panel?.click();
      else if (slider && pad.step.x) {
        slider.valueAsNumber += pad.step.x * 5;
        slider.dispatchEvent(new Event('input'));
      }
      else if (pad.step.x || pad.step.y) this.mark(this.beside(pad.step.x, pad.step.y));
    } else if (hit(BUTTON.Y) && where === 'room') this.plate.show(true);
    else if (where === 'race' ? hit(BUTTON.MENU) : hit(BUTTON.Y) && (where === 'home' || where === 'results')) $('#gear').click();
    else if (where === 'home') {
      if (this.code.length && hit(BUTTON.MENU)) this.finish();
      else if (this.code.length) this.spell(hit(BUTTON.A) || pad.step.x > 0, no || pad.step.x < 0);
      else if (yes) this.open();
      else this.at = Math.min(HOME.length - 1, Math.max(0, this.at + (pad.step.x || pad.step.y)));
    } else if (where === 'garage' && menu.fitting) {
      if (hit(BUTTON.MENU)) $('#race').click();
      else if (hit(BUTTON.A)) this.panel?.click();
      else if (no) $('#back').click();
      else if (pad.step.x || pad.step.y) this.mark(this.beside(pad.step.x, pad.step.y, '#fit'));
    } else if (where === 'garage') {
      if (hit(BUTTON.X)) $('#shop').click();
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
      else if (hit(BUTTON.X)) $('#other').click();
      else if (no) $('#back').click();
    }
  }

  /** Shows which button the next press is for. */
  private mark(b: HTMLElement | null): void {
    this.panel?.classList.remove('at');
    this.panel = b;
    b?.classList.add('at');
    b?.scrollIntoView({ block: 'nearest' });
  }

  /** The nearest button or slider in a direction, or the same one again at the edge. */
  private beside(x: number, y: number, area = '#settings'): HTMLElement | null {
    const middle = (b: HTMLElement): [number, number] => {
      const r = b.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    };
    if (!this.panel) return null;
    const [x0, y0] = middle(this.panel);
    let best = this.panel;
    let near = Infinity;
    for (const b of document.querySelectorAll<HTMLElement>(`${area} button, ${area} input`)) {
      const [dx, dy] = middle(b).map((v, i) => v - [x0, y0][i]);
      const on = dx * x + dy * y;
      const off = Math.abs(dx * y) + Math.abs(dy * x);
      // Going sideways stays in the row, and at the end of it goes over to the other column.
      const far = x ? on + off * 3 : on * 3 + off;
      if (!b.offsetParent || on < 4 || far >= near) continue;
      [best, near] = [b, far];
    }
    return best;
  }

  private map(): void {
    const way = Number(this.pad.hits.has(BUTTON.RB)) - Number(this.pad.hits.has(BUTTON.LB));
    if (!way) return;
    const all = [...document.querySelectorAll<HTMLElement>('#maps button')];
    all[(all.findIndex((b) => b.ariaPressed === 'true') + way + all.length) % all.length].click();
  }

  private open(): void {
    if (HOME[this.at] === '#call') return this.plate.show(true);
    if (HOME[this.at] !== '#join') return $(HOME[this.at]).click();
    this.code = [CODES[0]];
    this.say('Up and down change the letter. Start joins');
    this.write();
  }

  private finish(): void {
    const code = this.code.join('');
    if (!CODE.test(code)) return this.say('A code has 3 to 12 letters or numbers');
    this.stop();
    this.join(code);
  }

  private spell(next: boolean, back: boolean): void {
    const { code } = this;
    const { y } = this.pad.step;
    if (next && code.length === 12) return this.finish();
    if (next) code.push(CODES[0]);
    else if (back) code.pop();
    else if (y) code.push(CODES[(CODES.indexOf(code.pop()!) - y + CODES.length) % CODES.length]);
    else return;
    if (code.length) this.write();
    else this.stop();
  }

  /** The name, letter by letter. */
  private sign(done: boolean, next: boolean, back: boolean): void {
    const { plate, pad } = this;
    const { box } = plate;
    const { y } = pad.step;
    if (done || (back && !box.value)) return plate.close();
    const old = box.value.toUpperCase();
    if (next && old.length < LONGEST) box.value = `${old}A`;
    else if (back) box.value = old.slice(0, -1);
    else if (y) box.value = old ? old.slice(0, -1) + SIGNS[(SIGNS.indexOf(old.at(-1)!) - y + SIGNS.length) % SIGNS.length] : 'A';
    else return;
    box.setSelectionRange(Math.max(0, box.value.length - 1), box.value.length);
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
