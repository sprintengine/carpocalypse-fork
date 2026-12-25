import type { Sound } from './audio';
import { ACTIONS, bind, buttonName, isKey, keyNames, USUAL, type Action, type Bindings } from './bindings';
import type { Input } from './input';
import { choose, chosen, LEVELS, type Level } from './render/level';
import { keepVolume, type Part } from './volume';

const TEXT: Record<Level | 'auto', [name: string, about: string]> = {
  auto: ['Auto', 'Picks what suits this device'],
  low: ['Low', 'For old phones'],
  medium: ['Medium', 'For laptops, tablets and phones'],
  high: ['High', 'For desktop computers'],
  ultra: ['Ultra', 'For fast graphics cards'],
};
const DOES: Record<Action, string> = {
  go: 'Go', brake: 'Brake', left: 'Left', right: 'Right', handbrake: 'Handbrake', boost: 'Boost', bomb: 'Drop a bomb', move: 'Special move', behind: 'Look behind', reset: 'Back to the road',
};
type Layout = ReadonlyMap<string, string>;

/** The settings: the name, the volume, the graphics and the controls. */
export class Settings {
  private readonly panel = document.querySelector<HTMLElement>('#settings')!;
  private readonly gear = document.querySelector<HTMLElement>('#gear')!;
  private readonly rows = new Map<Action, HTMLElement>();
  /** The action that gets the next key or button. */
  private asking: Action | null = null;
  private layout: Layout | undefined;
  /** Whether the graphics that somebody picked during a race still have to come. */
  late = false;

  /** `auto` is what the game picks by itself. */
  constructor(auto: Level, private readonly input: Input, private readonly sound: Sound) {
    this.graphics(auto);
    for (const slider of this.panel.querySelectorAll<HTMLInputElement>('[data-part]')) this.fader(slider, slider.dataset.part as Part);
    this.controls();
    this.gear.addEventListener('click', () => this.show(true));
    this.panel.querySelector('#close')!.addEventListener('click', () => this.show(false));
    // Somebody who drags a slider may let go of it outside, which must not close anything.
    let down: EventTarget | null = null;
    this.panel.addEventListener('pointerdown', (e) => (down = e.target));
    this.panel.addEventListener('click', (e) => {
      if (e.target === this.panel && down === this.panel) this.show(false);
    });
    addEventListener('keydown', (e) => {
      // Somebody who types a name or a code only wants to stop typing.
      if (e.code !== 'Escape' || e.repeat || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return;
      if (this.open) this.show(false);
      else if (this.gear.getClientRects().length && !document.body.classList.contains('naming')) this.show(true);
    });
    if (sessionStorage.getItem('settings')) this.show(true);
    sessionStorage.removeItem('settings');
  }

  get open(): boolean {
    return document.body.classList.contains('settings');
  }

  private show(on: boolean): void {
    this.input.tell(null);
    this.input.rest(on);
    document.body.classList.toggle('settings', on);
    // A key that is still held from the race must not press or move anything, so nothing in the panel has the focus yet.
    if (on) this.panel.focus();
    // In a race the handbrake key would press the button again.
    else if (document.body.classList.contains('race')) (document.activeElement as HTMLElement | null)?.blur();
    else this.gear.focus();
  }

  private graphics(auto: Level): void {
    const list = this.panel.querySelector('.levels')!;
    const about = this.panel.querySelector('p')!;
    const began = chosen() ?? 'auto';
    const buttons = (['auto', ...LEVELS] as const).map((level) => {
      const b = document.createElement('button');
      b.textContent = TEXT[level][0];
      b.addEventListener('click', () => {
        if (b.ariaPressed === 'true') return;
        choose(level === 'auto' ? null : level);
        // Nearly everything is built for one setting, so the game starts again, with this panel open.
        // That would end a race, so there it waits until the player is back on the landing page.
        if (document.body.matches('.menu[data-screen="home"]')) {
          sessionStorage.setItem('settings', 'open');
          location.reload();
        }
        write(level);
      });
      list.append(b);
      return [level, b] as const;
    });
    const write = (now: Level | 'auto'): void => {
      this.late = now !== began;
      for (const [level, b] of buttons) b.ariaPressed = String(level === now);
      about.textContent = this.late ? 'Changes when you leave the race' : now === 'auto' ? `${TEXT.auto[1]}: ${TEXT[auto][0].toLowerCase()}` : TEXT[now][1];
    };
    write(began);
  }

  private fader(slider: HTMLInputElement, part: Part): void {
    slider.valueAsNumber = this.sound.volume[part];
    slider.addEventListener('input', () => {
      this.sound.setVolume(part, slider.valueAsNumber);
      keepVolume(part, slider.valueAsNumber);
      // Whoever moves this wants to hear it.
      if (this.sound.muted) document.querySelector<HTMLElement>('#mute')!.click();
      // Nothing else may be making a sound at the moment.
      if (part === 'sounds') this.sound.crash(12, 1);
    });
  }

  private controls(): void {
    const { input } = this;
    const usual = this.panel.querySelector<HTMLElement>('#usual')!;
    for (const action of ACTIONS) {
      const b = document.createElement('button');
      b.addEventListener('click', () => this.ask(action));
      this.rows.set(action, b);
      this.panel.querySelector('#controls')!.append(b);
    }
    usual.addEventListener('click', () => this.change(USUAL));
    // Pressing anything else means that the player has thought better of it.
    this.panel.addEventListener('pointerdown', () => input.tell(null));
    input.onDevice = () => this.write();
    // Only some browsers know this, and only on secure pages.
    void (navigator as { keyboard?: { getLayoutMap(): Promise<Layout> } }).keyboard?.getLayoutMap?.().then((layout) => {
      this.layout = layout;
      this.write();
    }).catch(() => {});
    this.write();
  }

  private ask(action: Action): void {
    const { input } = this;
    input.ask((to) => {
      this.asking = null;
      if (to === null) return this.write();
      const { keys, pad } = input.bindings;
      this.change(isKey(to) ? { keys: bind(keys, action, to as string), pad } : { keys, pad: bind(pad, action, to as number) });
    });
    this.asking = action;
    this.write();
  }

  private change(to: Bindings): void {
    this.input.bindings = to;
    localStorage.setItem('controls', JSON.stringify(to));
    // The boost, the bomb or the special move may have moved, so the race says again which key it is.
    for (const q of ['#fuel', '#bomb', '#move']) document.querySelector(q)!.classList.remove('known');
    this.write();
  }

  /** Writes which key and which button does what, for the devices that are there. */
  private write(): void {
    const { typed, make, bindings: { keys, pad } } = this.input;
    this.panel.classList.toggle('driven', typed || !!make);
    for (const [action, b] of this.rows) {
      const asks = action === this.asking;
      const signs = asks ? [`Press a ${typed && make ? 'key or button' : make ? 'button' : 'key'}`]
        : [...(typed ? keyNames(keys, action, this.layout) : []), ...(make ? [buttonName(pad[action], make)] : [])];
      b.classList.toggle('asks', asks);
      b.replaceChildren(DOES[action], ...signs.map((sign, i) => {
        const e = document.createElement('kbd');
        e.textContent = sign;
        // The gamepad has round buttons.
        if (make && !asks && i === signs.length - 1) e.className = 'round';
        return e;
      }));
    }
    const same = (['keys', 'pad'] as const).every((set) => ACTIONS.every((a) => this.input.bindings[set][a] === USUAL[set][a]));
    this.panel.querySelector<HTMLElement>('#usual')!.hidden = same;
    const hint = document.querySelector<HTMLElement>('#fuel b')!;
    hint.dataset.key = keyNames(keys, 'boost', this.layout)[0];
    hint.dataset.button = buttonName(pad.boost, make ?? 'xbox');
    for (const action of ['bomb', 'move'] as const) {
      const { dataset } = document.querySelector<HTMLElement>(`#${action} b`)!;
      dataset.key = keyNames(keys, action, this.layout)[0];
      dataset.button = buttonName(pad[action], make ?? 'xbox');
    }
  }
}
