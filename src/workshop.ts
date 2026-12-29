import { berthsOf, cash, COST, type Berth, type Garage } from './garage';
import { SIGN } from './signs';
import { ADDONS_OF, againOf, SLOTS, slotOf, type Addon } from './sim/addons';
import type { Mode } from './sim/maps';
import { MOVES, OTHERS } from './sim/moves';
import { swapped } from './sim/pit';
import type { VehicleKind } from './sim/vehicle';
import { STATS, stats } from './stats';
import { TEXT } from './text';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const { rig: WORDS, addons: ABOUT, others: OTHER, vehicles: USUAL } = TEXT;

/** A small part of the page with a class and a text. */
function bit(tag: string, name = '', text = ''): HTMLElement {
  const e = document.createElement(tag);
  if (name) e.className = name;
  e.textContent = text;
  return e;
}
function sign(path: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.ariaHidden = 'true';
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', path);
  svg.append(p);
  return svg;
}
/** For a slot with nothing in it, and for a price that they have not paid yet. */
const [EMPTY, LOCK] = ['M24 10a14 14 0 1 0 .01 0zM14 34L34 14', 'M15 22h18v16H15zM18 22v-6a6 6 0 0 1 12 0v6'];
/** Nothing hangs over the road in these. */
const ARENAS: readonly Mode[] = ['flags', 'hill', 'infected'];
/** Only these have a pit lane. */
const RACES: readonly Mode[] = ['race', 'hardcore'];
const BERTHS: readonly Berth[] = [...SLOTS, 'pit'];
/** From which side the vehicle shows what is in each slot, in radians from its nose. */
const LOOK: Record<Berth, number> = { tyres: 1.15, engine: 0.5, body: 2.45, move: 0.7, pit: 1.9 };

/** The screen in the garage where people fit add-ons to one vehicle. */
export class Workshop {
  slot: Berth = 'tyres';
  /** Something else is fitted, tried on or bought, and the vehicle has to show it. */
  onChange: () => void = () => {};
  /** They have pressed one of them. It is false when it was taken off. */
  onFit: (on: boolean) => void = () => {};
  /** The pictures that have been taken of the add-ons, one after the other. */
  private readonly pictures = new Map<Addon, string>();

  constructor(private readonly garage: Garage) {
    for (const slot of BERTHS) {
      const b = bit('button') as HTMLButtonElement;
      b.dataset.slot = slot;
      b.role = 'tab';
      b.addEventListener('click', () => this.open(slot));
      $('#slots').append(b);
    }
    for (const stat of STATS) {
      const u = bit('u');
      u.dataset.stat = stat;
      u.append(bit('i'));
      $('#meters').append(bit('span', '', WORDS.meters[stat]), u);
    }
    $('#pay').addEventListener('click', () => {
      if (!garage.pay()) return;
      this.onFit(true);
      this.onChange();
    });
  }

  /** Shows what goes into another slot. Whatever they were trying on in the last one goes away. */
  open(slot: Berth): void {
    this.slot = slot;
    const tried = this.garage.testing;
    this.garage.testing = null;
    if (tried) this.onChange();
    else this.write();
  }

  /** The slot beside this one, for a gamepad. */
  turn(way: number): void {
    const all = berthsOf(this.garage.kind);
    this.open(all[(all.indexOf(this.slot) + way + all.length) % all.length]);
  }

  /** The way the vehicle should face, from the camera. */
  get way(): number {
    const { body } = this.garage.shown;
    return this.slot === 'body' && (body === 'ram' || !body) ? 0.6 : LOOK[this.slot];
  }

  /** The next add-on that has no picture yet. */
  get blank(): Addon | null {
    return SLOTS.filter((s) => s !== 'move').flatMap((s) => [...ADDONS_OF[s]] as Addon[]).find((a) => !this.pictures.has(a)) ?? null;
  }

  hang(a: Addon, url: string): void {
    this.pictures.set(a, url);
    this.write();
  }

  /** The picture of what is in a slot. */
  private face(slot: Berth, a: Addon | null, kind: VehicleKind): HTMLElement {
    const e = bit('span', 'pic');
    const url = a && this.pictures.get(a);
    if (slot === 'move') e.append(sign(SIGN[(a ? OTHERS : MOVES)[kind].move]));
    else if (url) e.style.backgroundImage = `url(${url})`;
    else if (!a) e.append(sign(EMPTY));
    e.classList.toggle('drawn', !url);
    return e;
  }

  private name(slot: Berth, a: Addon | null, kind: VehicleKind): string {
    if (slot === 'move') return (a ? OTHER : USUAL)[kind].move;
    return a ? ABOUT[a as keyof typeof ABOUT].name : WORDS.bare[slot];
  }

  /** What it does, and what it costs them on the road. */
  private does(slot: Berth, a: Addon | null, kind: VehicleKind): [string, string] {
    if (slot === 'move') {
      const { does } = (a ? OTHER : USUAL)[kind];
      const again = (a ? OTHERS : MOVES)[kind].again * againOf(this.garage.shown);
      return [`${does[0].toUpperCase()}${does.slice(1)}`, WORDS.seconds(Math.round(again))];
    }
    if (!a) return [WORDS.bareSays[slot], ''];
    const { gain, cost } = ABOUT[a as keyof typeof ABOUT];
    return [gain, cost];
  }

  /** Writes all of it anew. `mode` is the game that comes next, as far as anybody knows. */
  write(mode = this.mode): void {
    this.mode = mode;
    const { garage } = this;
    const { kind, shown, gear } = garage;
    const { dollars } = garage.kept;
    const all = berthsOf(kind);
    if (!all.includes(this.slot)) this.slot = 'engine';
    const { slot } = this;
    $('#rig h2 small').textContent = USUAL[kind].name;
    $('#rig .cash').textContent = cash(dollars);
    for (const b of document.querySelectorAll<HTMLButtonElement>('#slots button')) {
      const s = b.dataset.slot as Berth;
      const built = !all.includes(s);
      const a = built ? 'chained' : gear[s] ?? null;
      const words = bit('span', 'words');
      words.append(bit('small', '', WORDS.slots[s]), bit('b', '', built ? WORDS.built : this.name(s, a, kind)));
      b.replaceChildren(this.face(s, a, kind), words);
      b.disabled = built;
      b.ariaSelected = String(s === slot);
      b.classList.toggle('full', !!a);
    }
    const at = shown[slot] ?? null;
    // The buttons stay the same ones, so that a gamepad does not lose its place.
    const offers = $('#offers');
    const list: (Addon | null)[] = [null, ...(slot === 'pit' ? garage.spares : ADDONS_OF[slot])];
    const what = [slot, ...(slot === 'pit' ? list : [])].join();
    if (offers.dataset.what !== what) {
      offers.dataset.what = what;
      offers.classList.toggle('many', list.length > 6);
      offers.replaceChildren(...list.map((a) => {
        const b = bit('button', 'offer');
        b.addEventListener('click', () => {
          const before = JSON.stringify(garage.shown);
          garage.mount(slot, a);
          if (JSON.stringify(garage.shown) === before) return;
          this.onFit(!!a);
          this.onChange();
        });
        return b;
      }));
    }
    [...offers.children].forEach((b, i) => {
      const a = list[i];
      const mine = !a || garage.has(a);
      const on = (gear[slot] ?? null) === a;
      const says = on ? WORDS.fitted : mine ? (a && !COST[a] ? WORDS.free : WORDS.yours) : cash(COST[a]);
      const foot = bit('span', 'foot', says);
      if (!mine) foot.prepend(sign(LOCK));
      b.replaceChildren(this.face(slot, a, kind), bit('b', '', this.name(slot, a, kind)), foot);
      b.ariaPressed = String(at === a);
      b.ariaLabel = `${this.name(slot, a, kind)}, ${says}`;
      b.classList.toggle('locked', !mine);
      b.classList.toggle('on', on);
    });
    const [gain, cost] = this.does(slot, at, kind);
    $('#tells h3').textContent = this.name(slot, at, kind);
    $('#tells .gain').textContent = gain;
    $('#tells .cost').textContent = cost;
    $('#tells').dataset.what = !at || slot === 'move' ? 'usual' : 'addon';
    $('#tells .idle').textContent = mode === 'heist' ? WORDS.noHeist : slot === 'pit' ? (RACES.includes(mode) ? WORDS.pitHow : WORDS.noPit) : at === 'magnet' && ARENAS.includes(mode) ? WORDS.noPickups : '';
    const { testing } = garage;
    const pay = $<HTMLButtonElement>('#pay');
    const short = testing ? COST[testing] - dollars : 0;
    pay.hidden = !testing || slotOf(testing) !== slot;
    pay.disabled = short > 0;
    pay.textContent = !testing ? '' : short > 0 ? TEXT.garage.short(cash(short)) : WORDS.buy(cash(COST[testing]));
    // The bars show the vehicle without add-ons, and beside that what all of them together change.
    const [bare, now] = [stats(kind), stats(kind, slot === 'pit' ? swapped(shown) : shown)];
    for (const u of document.querySelectorAll<HTMLElement>('#meters u')) {
      const s = u.dataset.stat as keyof typeof now;
      const more = now[s] - bare[s];
      u.style.setProperty('--from', `${Math.min(bare[s], now[s]).toFixed(1)}%`);
      u.style.setProperty('--by', `${Math.abs(more).toFixed(1)}%`);
      u.dataset.way = Math.abs(more) < 0.5 ? '' : more > 0 ? 'up' : 'down';
      u.ariaLabel = Math.abs(more) < 0.5 ? '' : more > 0 ? WORDS.more : WORDS.less;
    }
    // What is on this vehicle shows in the garage too.
    $('#setup span').replaceChildren(...SLOTS.map((s) => {
      const a = all.includes(s) ? gear[s] ?? null : 'chained';
      const e = this.face(s, a, kind);
      e.classList.toggle('full', !!a);
      return e;
    }));
    $('#setup').ariaLabel = [TEXT.page.addons, ...all.filter((s) => s !== 'pit' || gear.pit).map((s) => this.name(s, gear[s] ?? null, kind))].join(', ');
  }
  private mode: Mode = 'race';
}
