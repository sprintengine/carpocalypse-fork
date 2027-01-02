import { nearest, step, type Spot } from './focus';
import type { Menu } from './menu';
import type { Nameplate } from './nameplate';
import { BUTTON, type Pad } from './pad';
import { TEXT } from './text';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const all = (q: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(q)].filter((b) => b.getClientRects().length > 0 && !(b as HTMLButtonElement).disabled);
const { tips: SAYS } = TEXT;
/** The buttons that the stick goes to on each screen. The settings are a list of rows, so they are not here. */
const BUTTONS: Record<string, string> = {
  '#home': '#home nav button, #call, #gear, #mute',
  '#garage': '#picks button, #race',
  '#fit': '#fit button',
  '#rig': '#offers button, #pay',
  '#pick': '#pick button',
  '#plan': '#plan button',
  '#season': '#season button',
  // While one of its lists is open, nothing else can be reached.
  '#records': '#records:not(:has(.open)) :is(.top, .filters, .body) button, #records .open .list button',
  '#room': '#room button, #vote button, #call',
  '#results': '#vote button, #results button',
  '#badge': '#letters button, #faces button, #badge .go',
};
/** The rows of the settings that a gamepad goes through one by one. */
const ROWS = '#who, #groups label, #levels, #groups .switch, #controls button, #usual, #options button';
/** What a name can be made of with a gamepad. A code has no spaces. */
const KEYS = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM '];
/** A button of the gamepad, by the name that style.css has for it, or the way that the stick goes. After it comes what it does. */
type Tip = [sign: 'yes' | 'no' | 'swap' | 'menu' | 'turns' | 'sides' | 'look', does: string];

/** Works the screens around a race with a gamepad. It presses the same buttons that a finger or a mouse would. */
export class PadMenu {
  private where = '';
  private area = '';
  private since = 0;
  /** The button or the row that the next press is for. */
  private panel: HTMLElement | null = null;
  private told = '';

  constructor(private readonly pad: Pad, private readonly menu: Menu, private readonly plate: Nameplate) {
    for (const row of KEYS) {
      const line = document.createElement('div');
      for (const key of row) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = key === ' ' ? SAYS.space : key;
        if (key === ' ') b.className = 'space';
        b.addEventListener('click', () => plate.type(key));
        line.append(b);
      }
      $('#letters').append(line);
    }
  }

  /** Call this once per frame, after the gamepad has been read. */
  tick(mode: 'menu' | 'race' | 'results', now: number): void {
    const { pad, menu, plate } = this;
    const where = mode === 'menu' ? menu.screen : mode;
    if (where !== this.where) Object.assign(this, { where, since: now });
    if (pad.on) document.body.dataset.pad = pad.make;
    else delete document.body.dataset.pad;
    const open = document.body.classList.contains('settings');
    const area = !pad.on ? '' : plate.open ? '#badge' : open ? '#settings' : where === 'race' ? '' : where === 'garage' && menu.fitting ? (menu.rigging ? '#rig' : '#fit') : `#${where}`;
    // The vote comes up a moment after the results, and the stick begins there.
    if (where === 'results' && !open && now - this.since < 700) this.area = '';
    this.settle(area);
    this.tell(this.tips(area));
    menu.stick = area && !open && where === 'garage' ? pad.turn : 0;
    if (!pad.on) {
      // Somebody has gone over to the keyboard.
      plate.box.readOnly = false;
      return;
    }
    // Some screens open by themselves while a button is still being pressed for something else.
    const settled = now - this.since > 700;
    const { step: { x, y } } = pad;
    const hit = (b: number): boolean => pad.hits.has(b);
    const [yes, no, start] = [hit(BUTTON.A), hit(BUTTON.B), hit(BUTTON.MENU)];
    const way = Number(hit(BUTTON.RB)) - Number(hit(BUTTON.LB));
    const move = (): void => {
      if (x || y) this.mark(this.beside(x, y));
    };
    // In a race this button is for the list of everybody, or for whatever somebody has picked it for.
    if (hit(BUTTON.VIEW) && (where !== 'race' || area)) $('#mute').click();
    if (area === '#badge') {
      $('#badge').classList.add('spelling');
      if (start) plate.done();
      else if (no) plate.close();
      else if (hit(BUTTON.X)) plate.type(null);
      else if (way) plate.turn(way);
      else if (yes) this.panel?.click();
      else move();
    } else if (area === '#settings') this.settings(x, y, way, yes, no, start);
    else if (where === 'race') {
      if (start) $('#gear').click();
    } else if (where === 'home') {
      if (start || hit(BUTTON.Y)) $('#gear').click();
      else if (yes) this.press();
      else move();
    } else if (area === '#fit' || area === '#rig') {
      if (start) $('#race').click();
      else if (way && menu.rigging) {
        menu.workshop.turn(way);
        this.mark(this.first(area));
      } else if (yes) this.press();
      else if (hit(BUTTON.X) && menu.rigging) all('#pay:not(.away)')[0]?.click();
      else if (no) $('#back').click();
      else move();
    } else if (where === 'garage') {
      const vehicle = !!this.panel?.dataset.kind;
      if (hit(BUTTON.X)) $('#shop').click();
      else if (hit(BUTTON.Y)) $('#setup').click();
      else if (start || (yes && (vehicle || this.panel?.id === 'race'))) (settled || !menu.lobby) && $('#race').click();
      else if (yes) this.press();
      else if (no) $('#back').click();
      else if (vehicle && x) {
        // Sideways goes round and round through the vehicles, and nothing else changes them.
        menu.next(x);
        this.mark(this.first(area));
      } else if (vehicle && y) this.mark($('#shop'));
      else if (x || y) {
        const before = this.panel;
        move();
        if (this.panel?.dataset.kind || (y && this.panel === before)) this.mark(this.first(area));
      }
    } else if (where === 'pick') {
      menu.pick.turn(way);
      // Otherwise the next press would pick the old map again.
      if (way && this.panel?.closest('#maps')) this.mark(all('#maps [aria-pressed="true"]')[0]);
      if (start) $('#onward').click();
      else if (yes && settled) this.choose();
      else if (no) $('#back').click();
      else move();
    } else if (where === 'plan') {
      if (start) $('#planned').click();
      else if (yes) settled && this.press();
      else if (hit(BUTTON.X)) $('#fights li:has(.at) .cut')?.click();
      else if (no) $('#back').click();
      else move();
    } else if (where === 'records') {
      const tabs = all('#records .tabs button');
      if (way) tabs[(tabs.findIndex((t) => t.ariaSelected === 'true') + way + tabs.length) % tabs.length].click();
      else if (yes) settled && this.press();
      else if (no) $('#back').click();
      else {
        const before = this.panel;
        move();
        // Below the last button there is still something to read.
        if (y && this.panel === before) for (const e of all('#records, #records .body')) e.scrollBy({ top: y * 120, behavior: 'smooth' });
      }
    } else if (where === 'season') {
      if (start) settled && $('#stage').click();
      else if (yes) settled && this.press();
      else if (no) $('#back').click();
      else move();
    } else if (where === 'room') {
      const go = $<HTMLButtonElement>('#start');
      if (start) go.hidden || go.click();
      // The button under a thumb may have changed just now.
      else if (yes) settled && this.press();
      else if (hit(BUTTON.Y)) plate.show(true);
      else if (hit(BUTTON.X)) menu.show('garage');
      else if (no) $('#back').click();
      else move();
    } else if (where === 'results' && settled) {
      if (start) $('#again').click();
      else if (hit(BUTTON.Y)) $('#gear').click();
      else if (yes) this.press();
      else if (hit(BUTTON.X)) $('#other').click();
      else if (no) $('#back').click();
      else move();
    }
  }

  /** Keeps the mark on something that is there, and finds a place for it on a new screen. */
  private settle(area: string): void {
    const fresh = area !== this.area;
    const before = this.panel;
    this.area = area;
    if (!area) return before ? this.mark(null) : undefined;
    const there = area === '#settings' ? this.rows().flat() : all(BUTTONS[area]);
    // Somebody may have picked another vehicle with a finger, or a friend has theirs in a convoy.
    const other = area === '#garage' && before?.dataset.kind && before.ariaPressed !== 'true';
    if (fresh || other || !before || !there.includes(before)) this.mark(this.first(area) ?? there[0] ?? null);
  }

  /** Presses what is marked. The name and the code are spelled with the gamepad then. */
  private press(): void {
    const b = this.panel;
    if (b?.id === 'call' || b?.id === 'who') this.plate.show(true);
    else if (b?.id === 'with') this.plate.show(true, true);
    else b?.click();
  }

  /** Picks a card, and goes on to what they pick next: the map after the game, and then the yellow button. */
  private choose(): void {
    const b = this.panel;
    b?.click();
    if (b?.closest('#modes')) this.mark(all('#maps [aria-pressed="true"]')[0] ?? $('#onward'));
    else if (b?.closest('#maps')) this.mark($('#onward'));
  }

  private settings(x: number, y: number, way: number, yes: boolean, no: boolean, start: boolean): void {
    const row = this.panel;
    const finer = $('#settings').classList.contains('finer');
    if (start) return $('#close').click();
    if (no) return $(finer ? '#coarser' : '#close').click();
    if (way && finer) return this.mark(this.section(way));
    if (way) {
      const tabs = all('#tabs button');
      tabs[(tabs.findIndex((t) => t.ariaSelected === 'true') + way + tabs.length) % tabs.length].click();
      return this.mark(this.rows()[0][0]);
    }
    const slider = row?.querySelector('input');
    if (yes) {
      if (row?.id === 'levels') row.dispatchEvent(new Event('more'));
      else if (!slider) this.press();
    } else if (y || !row) this.mark(step(this.rows(), row!, 0, y, (b) => b.ariaPressed === 'true'));
    else if (!x) return;
    else if (slider) {
      slider.valueAsNumber += x * 5;
      slider.dispatchEvent(new Event('input'));
    } else if (row.matches('.switch')) (row.ariaPressed === 'true') !== x > 0 && row.click();
    else if (row.matches('#levels, #options button')) row.dispatchEvent(new CustomEvent('turn', { detail: x }));
    else this.mark(step(this.rows(), row, x, 0));
  }

  /** What is in the settings at the moment, from the top to the bottom. */
  private rows(): HTMLElement[][] {
    return [all('#from button'), ...all(ROWS).map((b) => [b]), all('#general footer button')].filter((r) => r.length);
  }

  /** The first option of the next group of the graphics, or of the one before it. */
  private section(way: number): HTMLElement {
    const heads = all('#options h3');
    const firsts = [all('#options button')[0], ...heads.map((h) => h.nextElementSibling as HTMLElement)];
    const { panel } = this;
    // As many groups have begun above this one, or with it.
    const begun = firsts.filter((f) => f === panel || (!!panel && !!(f.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING))).length;
    return firsts[(Math.max(1, begun) - 1 + way + firsts.length) % firsts.length];
  }

  /** Shows what the next press is for. */
  private mark(b: HTMLElement | null = null): void {
    if (b === this.panel && (!b || b.classList.contains('at'))) return;
    // The keyboard may have left its own mark somewhere else, and two of them would be confusing.
    if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
    this.panel?.classList.remove('at');
    this.panel?.dispatchEvent(new Event('unmark'));
    this.panel = b;
    b?.classList.add('at');
    b?.dispatchEvent(new Event('mark'));
    b?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /** The nearest button in a direction, or the same one again at the edge. */
  private beside(x: number, y: number): HTMLElement | null {
    if (!this.panel) return null;
    const spot = (b: HTMLElement): Spot => {
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, half: r.height / 2 };
    };
    const there = all(BUTTONS[this.area]);
    return there[nearest(spot(this.panel), there.map(spot), x, y)] ?? this.panel;
  }

  /** Where the stick begins on a screen. */
  private first(area: string): HTMLElement | undefined {
    const [one] = ((): HTMLElement[] => {
      // On the results the vote comes first, because nothing is lost with a press too many there.
      const vote = all('.voting #vote:not(.over) #choices button');
      switch (area) {
        case '#settings': return all('#options button').length ? all('#options button') : this.rows()[0];
        case '#garage': return all('#picks [aria-pressed="true"]');
        case '#rig': return all('#offers [aria-pressed="true"]');
        case '#pick': return [...all('#modes [aria-pressed="true"]'), ...all('#maps [aria-pressed="true"]')];
        case '#plan': return all('#planned');
        case '#records': return [...all('#records .open [aria-pressed="true"]'), ...all('#records .tabs [aria-selected="true"]')];
        case '#season': return [...all('#service button'), ...all('#stage')];
        case '#room': return [...all('#start'), ...vote, ...all('#code')];
        case '#results': return [...vote, ...all('#again')];
        case '#badge': return all('#letters div:nth-child(2) button');
        default: return all(BUTTONS[area]);
      }
    })();
    return one;
  }

  /** What the buttons do just now. The buttons that carry a sign of their own are not here. */
  private tips(area: string): Tip[] {
    const { panel: b, menu } = this;
    const pick: Tip = ['yes', SAYS.pick];
    const back: Tip = ['no', SAYS.back];
    switch (area) {
      case '': return [];
      case '#home': return [pick, ['menu', TEXT.page.settings]];
      case '#garage': return [b?.dataset.kind ? ['sides', SAYS.vehicle] : pick, ['look', SAYS.turn], back];
      case '#fit': return [['yes', SAYS.tryOn], ['look', SAYS.turn], back];
      case '#rig': return [['turns', SAYS.slot], ['yes', SAYS.tryOn], ['look', SAYS.turn], back];
      case '#pick': return [pick, ...(menu.pick.any ? [] : [['turns', SAYS.map] as Tip]), back];
      case '#records': return [pick, ['turns', SAYS.tab], back];
      case '#plan': return [pick, ...(b?.closest('li')?.querySelector('.cut') ? [['swap', SAYS.erase] as Tip] : []), back];
      case '#badge': return [pick, ['swap', SAYS.erase], ...(this.plate.code ? [] : [['turns', SAYS.picture] as Tip]), ['menu', TEXT.page.done], back];
      case '#settings': {
        if (all('#controls .asks').length) return [['menu', SAYS.cancel]];
        const finer = $('#settings').classList.contains('finer');
        const own: Tip[] = b?.matches('#levels') ? [['sides', SAYS.change], ...(b.querySelector('.more[aria-pressed="true"]') ? [['yes', SAYS.options] as Tip] : [])]
          : b?.matches('label, .switch, #options button') ? [['sides', SAYS.change]]
          : b?.matches('#who, #controls button') ? [['yes', SAYS.change]] : [pick];
        return [...own, ['turns', finer ? SAYS.section : SAYS.tab], back];
      }
      default: return [pick, back];
    }
  }

  private tell(tips: Tip[]): void {
    const now = JSON.stringify(tips);
    if (now === this.told) return;
    this.told = now;
    $('#tips').replaceChildren(...tips.map(([sign, does]) => {
      const e = document.createElement('span');
      e.dataset.sign = sign;
      e.textContent = does;
      return e;
    }));
  }
}
