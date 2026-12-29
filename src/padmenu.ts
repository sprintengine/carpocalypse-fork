import type { Menu } from './menu';
import type { Nameplate } from './nameplate';
import { BUTTON, type Pad } from './pad';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const HOME = ['#find', '#meet', '#play', '#call'];
/** The buttons that the stick goes to on each screen. */
const BUTTONS: Record<string, string> = {
  '#settings': '#settings button, #settings input',
  '#fit': '#fit button:not([hidden])',
  '#rig': '#offers button, #pay:not([hidden])',
  '#pick': '#pick button',
  '#room': '#room button, #vote button',
  '#results': '#vote button, #results button',
};
/** What a name can be made of with a gamepad. */
const SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ';
const CODES = SIGNS.trim();

/** Works the screens around a race with a gamepad. It presses the same buttons that a finger or a mouse would. */
export class PadMenu {
  private where = '';
  private since = 0;
  private at = 0;
  /** The button of the settings, the garage or the room that the next press is for. */
  private panel: HTMLElement | null = null;

  constructor(private readonly pad: Pad, private readonly menu: Menu, private readonly plate: Nameplate) {}

  /** Call this once per frame, after the gamepad has been read. */
  tick(mode: 'menu' | 'race' | 'results', now: number): void {
    const { pad, menu } = this;
    const where = mode === 'menu' ? menu.screen : mode;
    if (where !== this.where) {
      Object.assign(this, { where, since: now, at: 0 });
    }
    if (pad.on) document.body.dataset.pad = pad.make;
    else delete document.body.dataset.pad;
    HOME.forEach((q, i) => $(q).classList.toggle('at', pad.on && where === 'home' && i === this.at));
    const hit = (...b: number[]): boolean => b.some((i) => pad.hits.has(i));
    const yes = hit(BUTTON.A, BUTTON.MENU);
    const no = hit(BUTTON.B);
    const open = pad.on && document.body.classList.contains('settings');
    const area = open ? '#settings' : pad.on && where === 'garage' && menu.fitting ? (menu.rigging ? '#rig' : '#fit') : pad.on && ['pick', 'room', 'results'].includes(where) ? `#${where}` : '';
    if (!area || !this.panel?.getClientRects().length || !this.panel.matches(BUTTONS[area]) || (this.panel as HTMLButtonElement).disabled) this.mark(area ? open ? [...document.querySelectorAll<HTMLElement>('#settings input, #options button')].find((b) => b.offsetParent) ?? null : this.first(area) : null);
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
      if (no && $('#settings').classList.contains('finer')) $('#coarser').click();
      else if (no || hit(BUTTON.MENU)) $('#close').click();
      else if (hit(BUTTON.A)) this.panel?.id === 'who' ? this.plate.show(true) : this.panel?.click();
      else if (slider && pad.step.x) {
        slider.valueAsNumber += pad.step.x * 5;
        slider.dispatchEvent(new Event('input'));
      }
      else if (pad.step.x && this.panel?.matches('#options button')) this.panel.dispatchEvent(new CustomEvent('turn', { detail: pad.step.x }));
      else if (pad.step.x || pad.step.y) this.mark(this.beside(pad.step.x, pad.step.y));
    } else if (hit(BUTTON.Y) && where === 'room') this.plate.show(true);
    else if (where === 'race' ? hit(BUTTON.MENU) : hit(BUTTON.Y) && (where === 'home' || where === 'results')) $('#gear').click();
    else if (where === 'home') {
      if (yes) this.open();
      else this.at = Math.min(HOME.length - 1, Math.max(0, this.at + (pad.step.x || pad.step.y)));
    } else if (where === 'garage' && menu.fitting) {
      const way = Number(hit(BUTTON.RB)) - Number(hit(BUTTON.LB));
      if (hit(BUTTON.MENU)) $('#race').click();
      else if (way && menu.rigging) {
        menu.workshop.turn(way);
        this.mark(this.first('#rig'));
      } else if (hit(BUTTON.A)) this.panel?.click();
      else if (hit(BUTTON.X) && menu.rigging) $('#pay').click();
      else if (no) $('#back').click();
      else if (pad.step.x || pad.step.y) this.mark(this.beside(pad.step.x, pad.step.y, area));
    } else if (where === 'garage') {
      if (hit(BUTTON.X)) $('#shop').click();
      if (hit(BUTTON.Y)) $('#setup').click();
      if (pad.step.x) menu.next(pad.step.x);
      if (yes && (settled || !menu.lobby)) $('#race').click();
      else if (no) $('#back').click();
    } else if (where === 'pick') {
      menu.pick.turn(Number(hit(BUTTON.RB)) - Number(hit(BUTTON.LB)));
      if (hit(BUTTON.MENU)) $('#onward').click();
      else if (hit(BUTTON.A) && settled) this.panel?.click();
      else if (pad.step.x || pad.step.y) this.mark(this.beside(pad.step.x, pad.step.y, '#pick'));
      else if (no) $('#back').click();
    } else if (where === 'room') {
      const start = $<HTMLButtonElement>('#start');
      if (hit(BUTTON.MENU)) start.hidden || start.click();
      // The button under a thumb may have changed just now.
      else if (hit(BUTTON.A) && settled) this.panel?.id === 'with' ? this.plate.show(true, true) : this.panel?.click();
      else if (pad.step.x || pad.step.y) this.mark(this.beside(pad.step.x, pad.step.y, '#room'));
      else if (hit(BUTTON.X)) menu.show('garage');
      else if (no) $('#back').click();
    } else if (where === 'results' && settled) {
      if (hit(BUTTON.MENU)) $('#again').click();
      else if (hit(BUTTON.A)) this.panel?.click();
      else if (pad.step.x || pad.step.y) this.mark(this.beside(pad.step.x, pad.step.y, '#results'));
      else if (hit(BUTTON.X)) $('#other').click();
      else if (no) $('#back').click();
    }
  }

  /** Shows which button the next press is for. */
  private mark(b: HTMLElement | null): void {
    this.panel?.classList.remove('at');
    this.panel = b;
    b?.classList.add('at');
    b?.dispatchEvent(new Event('mark'));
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
    for (const b of document.querySelectorAll<HTMLElement>(BUTTONS[area])) {
      const [dx, dy] = middle(b).map((v, i) => v - [x0, y0][i]);
      const on = dx * x + dy * y;
      const off = Math.abs(dx * y) + Math.abs(dy * x);
      // Going sideways stays in the row, and at the end of it goes over to the other column.
      const far = x ? on + off * 3 : on * 3 + off;
      if (!b.getClientRects().length || (b as HTMLButtonElement).disabled || on < 4 || far >= near) continue;
      [best, near] = [b, far];
    }
    return best;
  }

  /** Where the stick begins on a screen. */
  private first(area: string): HTMLElement {
    if (area === '#fit') return $('#parts button');
    if (area === '#rig') return $('#offers [aria-pressed="true"]');
    if (area === '#pick') return $('#modes [aria-pressed="true"]');
    // On the results the vote comes first, because nothing is lost with a press too many there.
    const vote = document.querySelector<HTMLElement>('.voting #vote:not(.over) #choices button');
    if (area === '#results') return vote ?? $('#again');
    return $('#start').hidden ? vote ?? $('#code') : $('#start');
  }

  private open(): void {
    if (HOME[this.at] === '#call') return this.plate.show(true);
    $(HOME[this.at]).click();
  }

  /** The name, letter by letter. */
  private sign(done: boolean, next: boolean, back: boolean): void {
    const { plate, pad } = this;
    const { box } = plate;
    const { y } = pad.step;
    const way = Number(pad.hits.has(BUTTON.RB)) - Number(pad.hits.has(BUTTON.LB));
    if (way) return plate.turn(way);
    if (done) return plate.done();
    if (back && !box.value) return plate.close();
    const signs = plate.code ? CODES : SIGNS;
    const old = box.value.toUpperCase();
    if (next && old.length < box.maxLength) box.value = `${old}A`;
    else if (back) box.value = old.slice(0, -1);
    else if (y) box.value = old ? old.slice(0, -1) + signs[(signs.indexOf(old.at(-1)!) - y + signs.length) % signs.length] : 'A';
    else return;
    box.dispatchEvent(new Event('input'));
    box.setSelectionRange(Math.max(0, box.value.length - 1), box.value.length);
  }
}
