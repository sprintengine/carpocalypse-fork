import { change, CHOICES, chosen, changes, LEVELS, lookFor, needsFilm, startFrom, type Knob, type Level, type Look } from './render/level';
import type { Rate } from './rate';

const SWITCH = ['Off', 'On'];
const STRENGTH = ['Off', 'Light', 'Normal', 'Strong'];
const AMOUNT = STRENGTH.slice(1);
const STEPS = ['Lowest', 'Lower', 'Normal', 'Higher', 'Highest'];
const COST = ['Costs nothing', 'Costs little', 'Costs some speed', 'Costs a lot'];
/** The words for every option: its name, its choices, how much it slows the game down, and what it does. */
const WORDS: Record<Knob, [name: string, choices: string[], cost: 0 | 1 | 2 | 3, about: string]> = {
  scale: ['Resolution', ['Auto', '50%', '75%', '100%', '125%', '150%', '200%'], 3, 'How sharp the picture is. Above 100% it is drawn larger than the screen, which smooths everything'],
  adapt: ['Lower it when slow', SWITCH, 0, 'Makes the picture softer when the game cannot keep up'],
  fps: ['Frames per second', ['No limit', '30', '60'], 3, 'The most that are drawn. Fewer keep a laptop cool and quiet, and save the battery'],
  upscale: ['Sharp upscaling', SWITCH, 1, 'Keeps edges crisp when the game draws fewer pixels than the screen has, as FSR 1 does'],
  smooth: ['Anti-aliasing (MSAA)', ['Off', '2×', '4×', '8×'], 2, 'Takes the steps out of the edges of things, and keeps them sharp'],
  filter: ['Anti-aliasing filter', ['Off', 'FXAA', 'SMAA', 'TAA'], 1, 'Smooths the finished picture. FXAA is soft and quick, and SMAA is sharper. TAA puts many frames together, which also calms ground that glitters, but fast things can leave a faint trail'],
  wide: ['Field of view', ['Narrow', 'Normal', 'Wide', 'Wider', 'Widest'], 1, 'How much the camera sees to the sides. Wider feels faster'],
  textures: ['Textures', ['Lowest', 'Low', 'Medium', 'High', 'Ultra'], 1, 'Close-up detail on ground and rock. Ultra takes longer to load'],
  sharp: ['Anisotropic filtering', ['Off', '2×', '4×', '8×', '16×'], 1, 'Keeps the road and the ground sharp further ahead'],
  relief: ['Deep ground and rock', ['Off', 'Near', 'Full'], 3, 'Stones, ripples and cracks stand out, and cast small shadows'],
  view: ['View distance', ['Near', 'Medium', 'Far', 'Farthest'], 1, 'How far away plants, buildings and the fine ground still show, and how clear the air is'],
  land: ['Plants and stones', ['Few', 'Many', 'Most', 'Lush'], 2, 'How many there are. Also dust and sparks. Lush has thick grass, and every stone casts a shadow'],
  tracks: ['Tyre tracks', ['Off', 'Short', 'Long'], 1, 'Tyres mark sand, mud, snow and grass, and leave skid marks on tar. Short fades after 10 seconds'],
  cars: ['Vehicle detail', ['Low', 'Medium', 'High', 'Ultra'], 1, 'How round the wheels are, and how far away bolts stay'],
  shadows: ['Shadows', ['Off', 'Low', 'Medium', 'High', 'Ultra', 'Extreme'], 2, 'How sharp the shadows are, and how far they reach'],
  distant: ['Far shadows', SWITCH, 2, 'Shadows out to 270 metres, and sharper ones nearby'],
  soft: ['Soft shadows', SWITCH, 3, 'Sharp where a shadow begins, and softer further away, as in real sunlight'],
  fine: ['Light quality', ['Medium', 'High', 'Extreme'], 3, 'How finely shade, bounced light, beams and puddles are worked out'],
  corners: ['Ambient occlusion', ['Off', 'Low', 'Medium', 'High'], 2, 'Shade in corners and on the ground under things'],
  dark: ['Occlusion strength', AMOUNT, 0, 'How dark that shade in corners gets'],
  around: ['Occlusion reach', ['Short', 'Normal', 'Long'], 0, 'How far that shade spreads from a corner'],
  bounce: ['Bounced light', STRENGTH, 2, 'Lava and sunny ground light up what is beside them'],
  beams: ['Light beams', ['Off', 'Simple', 'Full'], 2, 'Sunlight in dusty air. Full follows every shadow, and needs shadows'],
  rays: ['Beam strength', AMOUNT, 0, 'How bright the light beams are'],
  fire: ['Light from fire', STRENGTH, 1, 'Explosions, flames and sparks light up the ground and the vehicles around them'],
  leaves: ['Light through leaves', STRENGTH, 0, 'Leaves and grass glow when the sun is behind them (subsurface scattering)'],
  shine: ['Reflections on vehicles', ['Low', 'Medium', 'High', 'Ultra'], 1, 'How closely the land in the paint matches the place'],
  paint: ['Glossy paint', SWITCH, 1, 'A coat of clear lacquer'],
  river: ['Reflections in rivers', SWITCH, 3, 'Rivers mirror the land and the vehicles'],
  puddles: ['Reflections in puddles', SWITCH, 2, 'Wet ground mirrors what stands around it'],
  glow: ['Bloom', STRENGTH, 1, 'Light spills over from lava, flames and the sun'],
  flare: ['Lens flare', STRENGTH, 1, 'Spots of light when you look towards the sun'],
  streaks: ['Motion blur', STRENGTH, 1, 'The land streaks past at speed. Turn it off if it makes you feel sick'],
  heat: ['Hot air', STRENGTH, 0, 'The view shimmers over lava and hot sand'],
  blur: ['Depth of field', ['Off', 'Garage', 'Light', 'Strong'], 1, 'In the garage only the vehicle is in focus. Light and Strong also blur what is far away in a race'],
  fringe: ['Chromatic aberration', STRENGTH, 0, 'Coloured edges near the sides of the picture, as from a cheap lens. Turn it off for a sharper picture'],
  vignette: ['Vignette', STRENGTH, 0, 'Darker corners, which draw the eye to the middle'],
  sharpen: ['Sharpen', STRENGTH, 0, 'Brings out fine detail'],
  grain: ['Film grain', STRENGTH, 0, 'Fine noise, as on film'],
  curve: ['Tone mapping', ['Neutral', 'ACES', 'AgX', 'Reinhard'], 0, 'How very bright light fits on the screen. ACES has the contrast of film, AgX fades softly to white, and Reinhard is flat and gentle'],
  bright: ['Brightness', STEPS, 0, 'How bright the whole picture is'],
  contrast: ['Contrast', STEPS, 0, 'How far apart light and dark are'],
  colours: ['Colour strength', STEPS, 0, 'How strong the colours are'],
  mood: ['Colour style', ['Natural', 'Warm', 'Cool', 'Cinema', 'Black and white'], 0, 'Tints the whole picture. Cinema has cold shadows and warm light'],
};
const GROUPS: [name: string, knobs: Knob[]][] = [
  ['Picture', ['scale', 'upscale', 'adapt', 'fps', 'wide']],
  ['Anti-aliasing', ['smooth', 'filter']],
  ['Detail', ['view', 'textures', 'sharp', 'relief', 'land', 'tracks', 'cars']],
  ['Light and shadow', ['shadows', 'distant', 'soft', 'corners', 'dark', 'around', 'bounce', 'beams', 'rays', 'fire', 'leaves', 'fine']],
  ['Reflections', ['shine', 'paint', 'river', 'puddles']],
  ['Camera', ['glow', 'flare', 'streaks', 'blur', 'fringe', 'vignette', 'heat', 'sharpen', 'grain']],
  ['Colour', ['bright', 'contrast', 'colours', 'mood', 'curve']],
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
        this.about.textContent = `Every option is now as on ${names[level]}. Change any of them`;
        this.onChange();
      });
      from.append(b);
      this.starts.set(level, b);
    }
    const row = (name: string, about: string, press: (way: number) => void): HTMLElement => {
      const b = document.createElement('button');
      b.append(name, document.createElement('kbd'));
      for (const type of ['focus', 'mark', 'pointerenter', 'click']) b.addEventListener(type, () => (this.about.textContent = about));
      b.addEventListener('click', () => press(1));
      // Left and right on a gamepad.
      b.addEventListener('turn', (e) => press((e as CustomEvent<number>).detail));
      list.append(b);
      return b;
    };
    const speed = row('Show FPS', 'Shows the frames per second, and how many milliseconds the graphics card (GPU) needs for each. At 60 FPS it has 16', () => void (rate.on = !rate.on));
    const told = (): void => put(speed, SWITCH[Number(rate.on)]);
    rate.told.push(told);
    told();
    for (const [name, knobs] of GROUPS) {
      const head = document.createElement('h3');
      head.textContent = name;
      list.append(head);
      for (const knob of knobs) {
        const [title, , cost, about] = WORDS[knob];
        this.rows.set(knob, row(title, `${about}. ${COST[cost]}.`, (way) => this.next(knob, way)));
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
      put(b, knob === 'smooth' && !needsFilm(look) ? SWITCH[Number(look.smooth > 0)] : WORDS[knob][1][(CHOICES[knob] as readonly number[]).indexOf(look[knob])]);
      b.classList.toggle('own', knob in own);
    }
    for (const [level, b] of this.starts) b.ariaPressed = String(level === this.level && !Object.keys(own).length);
  }
}

const put = (b: HTMLElement, value: string): void => {
  b.querySelector('kbd')!.textContent = value;
};
