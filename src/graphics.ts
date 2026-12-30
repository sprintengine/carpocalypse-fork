import { change, CHOICES, chosen, changes, LEVELS, lookFor, needsFilm, startFrom, type Knob, type Level, type Look } from './render/level';
import type { Rate } from './rate';
import { TEXT } from './text';

const { graphics: WORDS } = TEXT;
/** How much every option slows the game down, as a place in the list of words for it. */
const COST: Record<Knob, 0 | 1 | 2 | 3> = {
  scale: 3, adapt: 0, fps: 3, upscale: 1, smooth: 2, filter: 1, wide: 1, textures: 1, sharp: 1, relief: 3,
  view: 1, land: 2, tracks: 1, cars: 1, real: 2, shadows: 2, distant: 2, soft: 3, fine: 3, corners: 2, dark: 0,
  around: 0, bounce: 2, beams: 2, rays: 0, fire: 1, leaves: 0, shine: 1, paint: 1, river: 3, puddles: 2,
  glow: 1, flare: 1, streaks: 1, heat: 0, blur: 1, fringe: 0, vignette: 0, sharpen: 0, grain: 0, curve: 0,
  bright: 0, contrast: 0, colours: 0, mood: 0,
};
const GROUPS: [name: keyof typeof WORDS.groups, knobs: Knob[]][] = [
  ['picture', ['scale', 'upscale', 'adapt', 'fps', 'wide']],
  ['edges', ['smooth', 'filter']],
  ['detail', ['view', 'textures', 'sharp', 'relief', 'land', 'tracks', 'cars', 'real']],
  ['light', ['shadows', 'distant', 'soft', 'corners', 'dark', 'around', 'bounce', 'beams', 'rays', 'fire', 'leaves', 'fine']],
  ['mirrors', ['shine', 'paint', 'river', 'puddles']],
  ['camera', ['glow', 'flare', 'streaks', 'blur', 'fringe', 'vignette', 'heat', 'sharpen', 'grain']],
  ['colour', ['bright', 'contrast', 'colours', 'mood', 'curve']],
];

/** The page of the settings with a button for every single thing about the picture. */
export class Graphics {
  private readonly rows = new Map<Knob, HTMLElement>();
  private readonly about = document.querySelector<HTMLElement>('#about-option')!;
  private readonly starts = new Map<Level, HTMLElement>();

  /** `auto` is what the game picks by itself, `names` are the words for the presets, and `onChange` runs after every change. */
  constructor(private readonly auto: Level, names: Record<Level, string>, rate: Rate, private readonly onChange: () => void) {
    const list = document.querySelector('#options')!;
    const from = document.querySelector('#from')!;
    for (const level of LEVELS) {
      const b = document.createElement('button');
      b.textContent = names[level];
      b.addEventListener('click', () => {
        startFrom(level);
        this.about.textContent = WORDS.startedFrom(names[level]);
        this.onChange();
      });
      from.append(b);
      this.starts.set(level, b);
    }
    const row = (name: string, about: string, press: (way: number) => void): HTMLElement => {
      const b = document.createElement('button');
      b.append(name, document.createElement('kbd'));
      for (const type of ['focus', 'mark', 'pointerenter', 'click']) b.addEventListener(type, () => (this.about.textContent = about));
      // The left half of the value goes back, and everything else goes on.
      b.addEventListener('click', (e) => {
        const { left, width } = b.lastElementChild!.getBoundingClientRect();
        press(e.detail && e.clientX > left && e.clientX < left + width / 2 ? -1 : 1);
      });
      // Left and right on a gamepad.
      b.addEventListener('turn', (e) => press((e as CustomEvent<number>).detail));
      list.append(b);
      return b;
    };
    const speed = row(WORDS.showFps.name, WORDS.showFps.about, () => void (rate.on = !rate.on));
    const told = (): void => put(speed, WORDS.switch[Number(rate.on)]);
    rate.told.push(told);
    told();
    for (const [name, knobs] of GROUPS) {
      const head = document.createElement('h3');
      head.textContent = WORDS.groups[name];
      list.append(head);
      for (const knob of knobs) {
        const { name: title, about } = WORDS.options[knob];
        this.rows.set(knob, row(title, WORDS.about(about, WORDS.costs[COST[knob]]), (way) => this.next(knob, way)));
      }
    }
    this.write();
  }

  private get level(): Level {
    return chosen() ?? this.auto;
  }

  /** What the player wants to see now. */
  get look(): Look {
    return lookFor(this.level);
  }

  private next(knob: Knob, way: number): void {
    const { look } = this;
    // Without the camera effects the browser smooths the edges, and it only knows on and off.
    const all: readonly number[] = knob === 'smooth' && !needsFilm(look) ? [0, 4] : CHOICES[knob];
    change(this.level, knob, all[(all.indexOf(look[knob]) + way + all.length) % all.length]);
    this.onChange();
  }

  write(): void {
    const [look, own] = [this.look, changes()];
    for (const [knob, b] of this.rows) {
      put(b, knob === 'smooth' && !needsFilm(look) ? WORDS.switch[Number(look.smooth > 0)] : WORDS.options[knob].choices[(CHOICES[knob] as readonly number[]).indexOf(look[knob])]);
      b.classList.toggle('own', knob in own);
    }
    for (const [level, b] of this.starts) b.ariaPressed = String(level === this.level && !Object.keys(own).length);
  }
}

const put = (b: HTMLElement, value: string): void => {
  b.querySelector('kbd')!.textContent = value;
};
