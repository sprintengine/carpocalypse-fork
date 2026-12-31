import type { Sound } from './audio';
import { ACTIONS, bind, buttonName, isKey, kept, keyNames, USUAL, type Action, type Bindings } from './bindings';
import type { Input } from './input';
import { Graphics } from './graphics';
import type { Rate } from './rate';
import { changes, chosen, custom, isCustom, LEVELS, preset, reloads, type Level, type Look } from './render/level';
import { TEXT } from './text';
import { keepVolume, type Part } from './volume';
import { keepBlood, keepHarm, keptBlood, keptHarm } from './harm';
import { HARMS } from './sim/harm';

const { settings: WORDS } = TEXT;
const { levels: LEVEL } = WORDS;
type Layout = ReadonlyMap<string, string>;

/** The settings: the name, the volume, the graphics and the controls. */
export class Settings {
  private readonly panel = document.querySelector<HTMLElement>('#settings')!;
  private readonly gear = document.querySelector<HTMLElement>('#gear')!;
  private readonly tabs = [...document.querySelectorAll<HTMLElement>('#tabs button')];
  /** The look that a gamepad has gone past or stopped at, until it stays there for a moment. */
  private waits = 0;
  private readonly rows = new Map<Action, HTMLElement>();
  /** The action that gets the next key or button. */
  private asking: Action | null = null;
  private layout: Layout | undefined;
  /** Whether the graphics that somebody picked during a race still have to come. */
  late = false;

  /** Runs when the player has changed how the picture looks. */
  onLook: (look: Look) => void = () => {};
  /** The same for what crashes do. */
  onHarm: () => void = () => {};

  /** `auto` is what the game picks by itself, and `film` is whether film.ts is loaded. */
  constructor(auto: Level, private readonly input: Input, private readonly sound: Sound, rate: Rate, film: boolean) {
    this.graphics(auto, rate, film);
    for (const slider of this.panel.querySelectorAll<HTMLInputElement>('[data-part]')) this.fader(slider, slider.dataset.part as Part);
    this.controls();
    this.steering();
    this.gas();
    this.crashes();
    for (const t of this.tabs) t.addEventListener('click', () => this.turn(t.dataset.tab!));
    this.turn('basics');
    this.gear.addEventListener('click', () => this.show(true));
    for (const b of this.panel.querySelectorAll('#close, [data-shut]')) b.addEventListener('click', () => this.show(false));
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
  }

  get open(): boolean {
    return document.body.classList.contains('settings');
  }

  /** Opens one of the pages: the name and the sound, the graphics, or the controls. */
  private turn(to: string): void {
    this.input.tell(null);
    for (const t of this.tabs) {
      const on = t.dataset.tab === to;
      t.ariaSelected = String(on);
      this.panel.querySelector(`#${t.dataset.tab}`)!.classList.toggle('open', on);
    }
    this.panel.querySelector('#groups')!.scrollTop = 0;
  }

  private show(on: boolean): void {
    this.input.tell(null);
    this.input.rest(on);
    document.body.classList.toggle('settings', on);
    this.panel.classList.remove('finer');
    // Much of the land is built for one look, so the game loads again. That would end a race, so there it waits until the
    // player is back on the landing page.
    if (!on && this.late && document.body.matches('.menu[data-screen="home"]')) return location.reload();
    // A key that is still held from the race must not press or move anything, so nothing in the panel has the focus yet.
    if (on) this.panel.focus();
    // In a race the handbrake key would press the button again.
    else if (document.body.classList.contains('race')) (document.activeElement as HTMLElement | null)?.blur();
    else this.gear.focus();
  }

  private graphics(auto: Level, rate: Rate, film: boolean): void {
    const list = this.panel.querySelector('#levels')!;
    const [about, again] = this.panel.querySelectorAll<HTMLElement>('[role="status"]');
    const CHOICES = ['auto', ...LEVELS, 'custom'] as const;
    const pick = (level: (typeof CHOICES)[number]): void => {
      if (level === 'custom') custom(chosen() ?? auto);
      else preset(level === 'auto' ? null : level);
    };
    const buttons = CHOICES.map((level) => {
      const b = document.createElement('button');
      b.textContent = LEVEL[level].name;
      if (level === 'custom') b.className = 'more';
      b.addEventListener('click', () => {
        if (b.ariaPressed !== 'true') {
          pick(level);
          changed();
        }
        if (level === 'custom') finer(true);
      });
      list.append(b);
      return [level, b] as const;
    });
    const all = new Graphics(auto, Object.fromEntries(LEVELS.map((l) => [l, LEVEL[l].name])) as Record<Level, string>, rate, () => changed());
    const began = all.look;
    const write = (): void => {
      this.late = reloads(began, all.look, film);
      const now = isCustom() ? 'custom' : chosen() ?? 'auto';
      const own = Object.keys(changes()).length;
      const from = LEVEL[chosen() ?? auto].name;
      for (const [level, b] of buttons) b.ariaPressed = String(level === now);
      const landing = document.body.matches('.menu[data-screen="home"]');
      again.textContent = this.late ? (landing ? WORDS.loadsAgain : WORDS.changesLater) : '';
      about.textContent = again.textContent || (now === 'auto' ? WORDS.autoNow(LEVEL.auto.about, LEVEL[auto].name) : now !== 'custom' ? LEVEL[now].about : own ? WORDS.changed(from, own) : WORDS.startingFrom(LEVEL.custom.about, from));
      all.write();
    };
    const changed = (): void => {
      write();
      this.onLook(all.look);
    };
    // Left and right on a gamepad. The picture only changes once they stop, because some of these take a moment to get ready.
    list.addEventListener('turn', (e) => {
      const at = buttons.findIndex(([, b]) => b.ariaPressed === 'true');
      const next = buttons[at + (e as CustomEvent<number>).detail];
      if (!next) return;
      pick(next[0]);
      write();
      clearTimeout(this.waits);
      this.waits = window.setTimeout(() => this.onLook(all.look), 400);
    });
    list.addEventListener('more', () => isCustom() && finer(true));
    const finer = (on: boolean): void => {
      this.input.tell(null);
      this.panel.classList.toggle('finer', on);
      this.panel.scrollTop = 0;
      (on ? this.panel.querySelector<HTMLElement>('#coarser') : buttons.at(-1)![1])!.focus();
    };
    const fps = this.panel.querySelector<HTMLElement>('#fps')!;
    const told = (): void => void (fps.ariaPressed = String(rate.on));
    fps.addEventListener('click', () => (rate.on = !rate.on));
    rate.told.push(told);
    told();
    this.panel.querySelector('#coarser')!.addEventListener('click', () => finer(false));
    write();
  }

  private fader(slider: HTMLInputElement, part: Part): void {
    slider.valueAsNumber = this.sound.volume[part];
    const says = slider.nextElementSibling!;
    const write = (): void => void (says.textContent = `${Math.round(slider.valueAsNumber)}%`);
    write();
    slider.addEventListener('input', () => {
      this.sound.setVolume(part, slider.valueAsNumber);
      keepVolume(part, slider.valueAsNumber);
      write();
      // Whoever moves this wants to hear it.
      if (this.sound.muted) document.querySelector<HTMLElement>('#mute')!.click();
      // Nothing else may be making a sound at the moment.
      if (part === 'sounds') this.sound.crash(12, 1);
    });
  }

  /** Tilting or swiping, which only a phone or a tablet can do. */
  private steering(): void {
    const { tilt, touch } = this.input;
    const box = this.panel.querySelector<HTMLElement>('#steering')!;
    const slider = box.querySelector('input')!;
    box.hidden = !touch;
    const buttons = ([true, false] as const).map((on) => {
      const b = document.createElement('button');
      b.textContent = WORDS.steering[on ? 'tilt' : 'swipe'].name;
      b.addEventListener('click', () => (tilt.on = on));
      box.querySelector('.levels')!.append(b);
      return [on, b] as const;
    });
    const write = (): void => {
      for (const [on, b] of buttons) b.ariaPressed = String(on === tilt.on);
      box.querySelector('p')!.textContent = !tilt.on ? WORDS.steering.swipe.about : tilt.refused ? WORDS.steering.refused : tilt.silent ? WORDS.steering.unknown : WORDS.steering.tilt.about;
      slider.closest('label')!.hidden = !tilt.on;
      slider.nextElementSibling!.textContent = `${tilt.sharp}%`;
    };
    slider.valueAsNumber = tilt.sharp;
    slider.addEventListener('input', () => {
      tilt.sharp = Math.round(slider.valueAsNumber);
      write();
    });
    this.input.onTilt = write;
    this.gear.addEventListener('click', write);
    write();
  }

  /** Only a phone has this one. */
  private gas(): void {
    const b = this.panel.querySelector<HTMLElement>('#gas')!;
    b.hidden = !this.input.touch;
    const write = (): void => void (b.ariaPressed = String(this.input.auto));
    b.addEventListener('click', () => {
      this.input.auto = !this.input.auto;
      write();
    });
    write();
  }

  /** What crashes do, and whether anybody bleeds. */
  private crashes(): void {
    const about = this.panel.querySelector('#about-harm')!;
    const buttons = HARMS.map((h) => {
      const b = document.createElement('button');
      b.textContent = WORDS.harm[h].name;
      b.addEventListener('click', () => {
        keepHarm(h);
        write();
        this.onHarm();
      });
      this.panel.querySelector('#harm')!.append(b);
      return [h, b] as const;
    });
    const blood = this.panel.querySelector<HTMLElement>('#blood')!;
    blood.addEventListener('click', () => {
      keepBlood(!keptBlood());
      write();
      this.onHarm();
    });
    const write = (): void => {
      for (const [h, b] of buttons) b.ariaPressed = String(h === keptHarm());
      about.textContent = WORDS.harm[keptHarm()].about;
      blood.ariaPressed = String(keptBlood());
    };
    write();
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
    localStorage.setItem('controls', kept(to));
    // The boost, the bomb or the special move may have moved, so the race says again which key it is.
    for (const q of ['#fuel', '#bomb', '#move']) document.querySelector(q)!.classList.remove('known');
    this.write();
  }

  /** Writes which key and which button does what, for the devices that are there. */
  private write(): void {
    const { typed, make, bindings: { keys, pad } } = this.input;
    this.panel.classList.toggle('driven', typed || !!make);
    // The gamepad of a phone has gone away, and its page with it.
    if (!typed && !make && this.tabs.some((t) => t.dataset.tab === 'keys' && t.ariaSelected === 'true')) this.turn('basics');
    for (const [action, b] of this.rows) {
      const asks = action === this.asking;
      const signs = asks ? [typed && make ? WORDS.pressEither : make ? WORDS.pressButton : WORDS.pressKey]
        : [...(typed ? keyNames(keys, action, this.layout) : []), ...(make ? [buttonName(pad[action], make)] : [])];
      b.classList.toggle('asks', asks);
      b.replaceChildren(WORDS.controls[action], ...signs.map((sign, i) => {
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
