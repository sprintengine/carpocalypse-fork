import { ends, KNOBS, moved, PARTS, rideOf, said, shown, told, tunedFrom, type Tuned } from './ridetune';
import { RIDES, type Ride, type RideName } from './sim/ride';

const KEY = 'yard-bike-2';
const NAMES: Record<Tuned['pick'], string> = { now: 'Before', grip: 'Grip', dirt: 'Dirt bike', loose: 'Loose', sharp: 'Now', carve: 'Carve', flow: 'Flow', track: 'Flat track', button: 'Drift button', heavy: 'Heavy' };
/** The ways to ride that have a button. */
export const BIKES: Partial<typeof NAMES> = Object.fromEntries((['sharp', 'carve', 'flow', 'track', 'button', 'heavy'] as const).map((n) => [n, NAMES[n]]));
/** Whether the panel is folded away. It outlasts a change of vehicle. On a phone it would cover much of the picture. */
let folded = innerHeight < 600;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), { textContent: text, className });

/** The sliders for how the bike rides. `onRide` gets the new numbers, or null for the old bike, whenever something has changed. */
export class RidePanel {
  readonly root = make('aside');
  private readonly tuned = tunedFrom(localStorage.getItem(KEY));
  private readonly title = make('button', '', 'fold');
  private readonly rows = new Map<keyof Ride, { row: HTMLElement; slider: HTMLInputElement; value: HTMLElement }>();
  private readonly back = make('button', 'Reset');
  private readonly note = make('span');
  private readonly text = make('p', '', 'copied');

  constructor(private readonly onRide: (ride: Ride | null) => void) {
    this.root.id = 'ride';
    this.title.addEventListener('click', () => {
      this.title.blur();
      folded = !folded;
      this.show();
    });
    const body = make('div', '', 'body');
    const knobs = make('div', '', 'knobs');
    for (const part of PARTS) knobs.append(this.knob(part));
    const copy = make('button', 'Copy');
    copy.addEventListener('click', () => (copy.blur(), void this.copy()));
    this.back.addEventListener('click', () => {
      this.back.blur();
      if (this.tuned.pick !== 'now') this.tuned.own[this.tuned.pick] = {};
      this.change();
    });
    const foot = make('div', '', 'foot');
    foot.append(this.back, copy, this.note);
    this.note.role = 'status';
    body.append(knobs, foot, this.text);
    this.root.append(this.title, body);
    this.show();
  }

  get pick(): Tuned['pick'] {
    return this.tuned.pick;
  }
  set pick(name: Tuned['pick']) {
    this.tuned.pick = name;
    this.change();
  }

  /** Whether the player has numbers of their own for a way to ride. */
  changed(name: Tuned['pick']): boolean {
    return name !== 'now' && Object.keys(this.tuned.own[name]).length > 0;
  }

  get ride(): Ride | null {
    const { pick, own } = this.tuned;
    return pick === 'now' ? null : rideOf(pick, own[pick]);
  }

  private knob(part: keyof Ride): HTMLElement {
    const { name, hint } = KNOBS[part];
    const row = make('label');
    const slider = make('input');
    const value = make('output');
    slider.type = 'range';
    [slider.min, slider.max] = ends(part).map(String);
    // Tab does not stop here, because the arrow keys drive.
    slider.tabIndex = -1;
    row.title = hint;
    slider.addEventListener('input', () => {
      const pick = this.tuned.pick as RideName;
      this.tuned.own[pick] = moved(pick, this.tuned.own[pick], part, slider.valueAsNumber);
      this.change();
    });
    for (const done of ['change', 'pointerup', 'pointercancel']) slider.addEventListener(done, () => slider.blur());
    row.append(make('span', name), value, slider, make('small', hint));
    this.rows.set(part, { row, slider, value });
    return row;
  }

  private change(): void {
    localStorage.setItem(KEY, JSON.stringify(this.tuned));
    // What was copied is out of date now.
    this.note.textContent = this.text.textContent = '';
    this.show();
    this.onRide(this.ride);
  }

  private show(): void {
    const { pick, own } = this.tuned;
    // The old bike has none of these numbers.
    this.root.hidden = pick === 'now';
    this.root.classList.toggle('folded', folded);
    this.title.ariaExpanded = String(!folded);
    if (pick === 'now') return;
    this.title.textContent = `Bike handling: ${NAMES[pick]}${this.changed(pick) ? ', changed' : ''}`;
    this.back.disabled = !this.changed(pick);
    this.back.title = `Back to the numbers of ${NAMES[pick]}`;
    const ride = rideOf(pick, own[pick]);
    for (const [part, { row, slider, value }] of this.rows) {
      slider.valueAsNumber = shown(part, ride[part]);
      value.textContent = slider.ariaValueText = said(part, ride[part]);
      row.classList.toggle('changed', part in own[pick]);
      row.title = `${KNOBS[part].hint}. ${NAMES[pick]} has ${said(part, RIDES[pick][part])}.`;
    }
  }

  private async copy(): Promise<void> {
    const { pick, own } = this.tuned;
    if (pick === 'now') return;
    const text = told(pick, own[pick]);
    try {
      await navigator.clipboard.writeText(text);
      this.text.textContent = '';
      this.note.textContent = 'Copied';
    } catch {
      // The browser says no, or the page came without https and has no clipboard. The player can still copy it by hand.
      this.note.textContent = 'Copy this text:';
      this.text.textContent = text;
      getSelection()?.selectAllChildren(this.text);
      this.text.scrollIntoView({ block: 'nearest' });
    }
  }
}
