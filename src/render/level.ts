/** How good the picture is. Players choose one of these in the settings, or leave the choice to the game. Nothing but the player picks the last one. */
export const LEVELS = ['low', 'medium', 'high', 'ultra', 'extreme'] as const;
export type Level = (typeof LEVELS)[number];

/**
 * Every single thing that a player can change about the picture, with the numbers that it can have. 0 is off or the least.
 * What the numbers mean is in the lists below, and the words for them are in graphics.ts.
 */
export const CHOICES = {
  /** How many percent of the pixels of the screen are drawn along each side. 0 leaves it to the setting. */
  scale: [0, 50, 75, 100, 125, 150, 200],
  /** Whether the picture gets softer when the machine cannot keep up. */
  adapt: [0, 1],
  /** The most pictures per second. 0 is as many as the screen can show. */
  fps: [0, 30, 60],
  /** How many times the edges of things are sampled. */
  smooth: [0, 2, 4, 8],
  textures: [0, 1, 2, 3, 4],
  /** Stones and ripples in the ground stand out, hide what is behind them, and cast small shadows. */
  relief: [0, 1],
  /** How many plants, stones and sparks there are, and how far away they stay. */
  land: [0, 1, 2, 3],
  /** How round and detailed vehicles are. */
  cars: [0, 1, 2, 3],
  shadows: [0, 1, 2, 3, 4, 5],
  /** A second picture of the shadows, for everything further away. */
  distant: [0, 1],
  /** Shadows get softer away from what casts them. */
  soft: [0, 1],
  /** How many places the shiny parts of vehicles can mirror. */
  shine: [0, 1, 2, 3],
  /** Lacquer on the paint. */
  paint: [0, 1],
  /** The mirror image in a river. */
  river: [0, 1],
  /** Wet ground mirrors what stands around it. */
  puddles: [0, 1],
  /** How finely shade, bounced light, beams and puddles are worked out: for a quarter of the pixels, for all of them, or for all with more rays. */
  fine: [0, 1, 2],
  /** Shade in corners and under things. */
  corners: [0, 1, 2],
  /** Bright ground and lava light up what is beside them. */
  bounce: [0, 1],
  glow: [0, 1],
  /** Sunlight that shows in the dust: past the edges of the picture, or measured through the shadows. */
  beams: [0, 1, 2],
  flare: [0, 1],
  /** The land streaks past at speed. */
  streaks: [0, 1],
  heat: [0, 1],
  /** What is behind a vehicle in the garage is out of focus. */
  blur: [0, 1],
  sharpen: [0, 1],
  grain: [0, 1],
} as const satisfies Record<string, readonly number[]>;
export type Knob = keyof typeof CHOICES;
export const KNOBS = Object.keys(CHOICES) as Knob[];
export type Look = Record<Knob, number>;

const LOW: Look = {
  scale: 0, adapt: 1, fps: 60, smooth: 0, textures: 0, relief: 0, land: 0, cars: 0, shadows: 1, distant: 0, soft: 0, shine: 0, paint: 0, river: 0, puddles: 0,
  fine: 0, corners: 0, bounce: 0, glow: 0, beams: 0, flare: 0, streaks: 0, heat: 0, blur: 0, sharpen: 0, grain: 0,
};
const MEDIUM: Look = { ...LOW, smooth: 4, textures: 1, cars: 1, shadows: 2, shine: 1 };
const HIGH: Look = { ...MEDIUM, textures: 2, land: 1, cars: 2, shadows: 3, shine: 2, paint: 1, river: 1, corners: 1, glow: 1 };
const ULTRA: Look = { ...HIGH, textures: 3, land: 2, cars: 3, shadows: 4, shine: 3, puddles: 1, corners: 2, beams: 1, streaks: 1, heat: 1, blur: 1, sharpen: 1, grain: 1 };
export const LOOKS: Record<Level, Look> = { low: LOW, medium: MEDIUM, high: HIGH, ultra: ULTRA, extreme: { ...ULTRA, fps: 0, smooth: 8, textures: 4, relief: 1, land: 3, shadows: 5, distant: 1, soft: 1, fine: 2, bounce: 1, beams: 2 } };

/**
 * How sharp each setting is by itself: the most pixels per point of the screen, and the most pixels to start with, because a
 * laptop has many more of them than a phone, but not a much faster graphics chip. It never goes above `most` pixels, also on a
 * machine that could, because that makes a laptop hot and hardly anybody sees it.
 */
export const SHARP: Record<Level, { ratio: number; pixels: number; most: number }> = {
  low: { ratio: 1, pixels: 2.2e6, most: 2.2e6 }, medium: { ratio: 1.6, pixels: 2.2e6, most: 3e6 }, high: { ratio: 2, pixels: Infinity, most: 4.5e6 }, ultra: { ratio: 2, pixels: Infinity, most: 5.5e6 },
  extreme: { ratio: 2, pixels: Infinity, most: Infinity },
};
/** The side of the close-up pictures of the ground, how sharp they stay at a distance, and whether a second layer hides the repeats. */
export const TEXTURES = [
  { size: 128, sharp: 2, fine: false }, { size: 256, sharp: 4, fine: false }, { size: 512, sharp: 8, fine: true }, { size: 1024, sharp: 16, fine: true }, { size: 2048, sharp: 16, fine: true },
];
/** The side of the picture of the shadows, and how many metres they reach. */
export const SHADOWS = [{ size: 0, span: 30 }, { size: 512, span: 30 }, { size: 1024, span: 42 }, { size: 2048, span: 62 }, { size: 4096, span: 80 }, { size: 8192, span: 80 }];
/** How many pictures of the land shiny things can mirror, and in how many steps they change into each other. */
export const PROBES = [{ count: 2, steps: 6 }, { count: 6, steps: 12 }, { count: 12, steps: 60 }, { count: 20, steps: 90 }];

/** What film.ts draws over the picture. These change at once while it is loaded. */
const FILM: Knob[] = ['puddles', 'corners', 'bounce', 'glow', 'beams', 'flare', 'streaks', 'heat', 'blur', 'sharpen', 'grain'];
export const needsFilm = (look: Look): boolean => FILM.some((k) => look[k] > 0);
/** Whether a change shows at once. `film` is whether film.ts is loaded. Nearly everything else is built for one look. */
export const isLive = (k: Knob, film: boolean): boolean => k === 'scale' || k === 'adapt' || k === 'fps' || (film && (k === 'smooth' || k === 'fine' || FILM.includes(k)));
/** Whether the game has to load again to get from one look to another. */
export const reloads = (from: Look, to: Look, film: boolean): boolean =>
  (!film && needsFilm(to)) || KNOBS.some((k) => (!film && k === 'smooth' ? !from[k] !== !to[k] : from[k] !== to[k] && !isLive(k, film)));

/** What the player changed about the chosen setting. Anything that is broken or unknown is left out. */
export function changesFrom(kept: string | null): Partial<Look> {
  let all: unknown;
  try {
    all = JSON.parse(kept ?? '');
  } catch {
    return {};
  }
  if (typeof all !== 'object' || !all) return {};
  return Object.fromEntries(KNOBS.map((k) => [k, (all as Record<string, unknown>)[k]]).filter(([k, v]) => (CHOICES[k as Knob] as readonly unknown[]).includes(v)));
}
export const changes = (): Partial<Look> => changesFrom(localStorage.getItem('graphics-own'));
/** Everything about the picture, for one of the settings and what the player changed about it. */
export const lookFor = (level: Level): Look => ({ ...LOOKS[level], ...changes() });
/** Remembers one change. A change back to what the setting has anyway is forgotten. */
export function change(level: Level, knob: Knob, to: number): void {
  const all = { ...changes(), [knob]: to };
  if (to === LOOKS[level][knob]) delete all[knob];
  if (Object.keys(all).length) localStorage.setItem('graphics-own', JSON.stringify(all));
  else localStorage.removeItem('graphics-own');
}
/** Goes back to the setting as it is. */
export const unchange = (): void => localStorage.removeItem('graphics-own');

const isLevel = (s: string | null): s is Level => LEVELS.includes(s as Level);
/** The most pixels per point of the screen for a look. */
export const mostFor = (level: Level, look: Look, dpr: number): number => (look.scale ? (dpr * look.scale) / 100 : Math.min(dpr, SHARP[level].ratio));
/** The same in a window of this size. One pixel for each point of the screen is never too many. */
export const mostIn = (level: Level, look: Look, dpr: number, wide: number, high: number): number =>
  look.scale ? mostFor(level, look, dpr) : Math.min(mostFor(level, look, dpr), Math.max(1, Math.sqrt(SHARP[level].most / Math.max(1, wide * high))));

/** What the player chose, or null when the game may choose. */
export const chosen = (): Level | null => {
  const s = localStorage.getItem('graphics');
  return isLevel(s) ? s : null;
};
/** What the game picked earlier, after it saw how fast this machine is. */
const found = (): Level | null => {
  const s = localStorage.getItem('graphics-pick');
  if (isLevel(s)) return s;
  // An older version moved up to settings that kept the graphics card busy nearly all the time. Where it moved down still counts.
  const old = localStorage.getItem('graphics-auto');
  return old === 'low' || old === 'medium' ? old : null;
};
/**
 * What the game picks for this device by itself. Every device starts on medium, and the judge below moves a fast one up for
 * its next visit.
 */
export const autoFor = (): Level => found() ?? 'medium';
export const levelFor = (): Level => chosen() ?? autoFor();

/** Remembers the choice. It counts from the next time that the game loads. */
export function choose(level: Level | null): void {
  if (level) localStorage.setItem('graphics', level);
  else localStorage.removeItem('graphics');
}
/** Remembers what suits this machine, for the next visit. */
export const suggest = (level: Level): void => localStorage.setItem('graphics-pick', level);

/** The softest picture that the game goes down to. */
export const SOFTEST = 0.75;
/** How many pixels per point of the screen fit in a number of pixels. */
export const ratioFor = (pixels: number, wide: number, high: number, most: number, least = SOFTEST): number =>
  Math.min(most, Math.max(least, Math.sqrt(pixels / Math.max(1, wide * high))));

/** How many pixels this machine kept up with on its latest visit, or null when it has not shown that yet. */
export function keptPixels(level: Level): number | null {
  const n = Number(localStorage.getItem(`graphics-pixels-${level}`));
  return n > 0 && Number.isFinite(n) ? n : null;
}
export const keepPixels = (level: Level, pixels: number): void => localStorage.setItem(`graphics-pixels-${level}`, String(Math.round(pixels)));

/** Learns how many pixels this machine can draw in time, also when the window changes its size. */
export class Budget {
  /** Every number of pixels that was too many, with what this believed before. The machine may still turn out to manage it. */
  private readonly doubts: { at: number; was: number }[] = [];

  constructor(public pixels: number) {}

  /** The picture had to go from one number of pixels down to another. */
  drop(from: number, to: number): void {
    // A small window that is too slow for a moment also says something about all the bigger ones.
    this.doubts.push({ at: from, was: this.pixels });
    this.pixels = Math.min(this.pixels, to);
  }

  /** The machine had time to spare, so the picture went up to this number. What looked like too much before was only a slow moment. */
  climb(to: number): void {
    this.pixels = Math.max(this.pixels, to);
    while (this.doubts.length && this.doubts[this.doubts.length - 1].at <= to * 1.001) this.pixels = Math.max(this.pixels, this.doubts.pop()!.was);
  }
}

/** How many times longer a picture takes on these than on medium, with as many pixels. */
const HARDER = { high: 2.2, ultra: 6.6 };
/** A picture may take 16 milliseconds. A graphics card that works for half of them stays cool, and has some left for a busy moment. */
const ROOM = 8;
/** The best setting for a graphics card that needs `ms` for each million pixels on medium, when the game fills a screen of this size. */
export function suits(ms: number, dpr: number, wide: number, high: number): Level {
  if (!(ms > 0)) return 'medium';
  const fits = (level: 'high' | 'ultra'): boolean => (ms * wide * high * mostIn(level, LOOKS[level], dpr, wide, high) ** 2) / 1e6 * HARDER[level] < ROOM;
  return fits('ultra') ? 'ultra' : fits('high') ? 'high' : 'medium';
}

/** Measures how long the graphics card works on a picture on medium, and moves this machine up when that is hardly anything. */
export class Judge {
  private timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private query: WebGLQuery | null = null;
  private running = false;
  private readonly times: number[] = [];
  private frame = 0;
  /** How many million pixels the measured picture has. */
  private drawn = 1;

  constructor(private readonly gl: WebGL2RenderingContext, level: Level, phone: boolean) {
    // It only judges once, and never against the choice of the player. Phones and tablets would get hot.
    // Nor does it judge a picture that the player has made harder or easier to draw.
    this.timer = level === 'medium' && !phone && !chosen() && !found() && !Object.keys(changes()).length ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  }

  /** Whether it is waiting for an answer. */
  get measuring(): boolean {
    return this.query !== null;
  }

  /** Stops for good, because this machine has trouble already. */
  end(): void {
    if (this.running) return;
    this.timer = null;
    // Nobody waits for the last answer any more.
    if (this.query) this.gl.deleteQuery(this.query);
    this.query = null;
  }

  /** Call these two around the drawing of a picture. `ratio` is how sharp it is. */
  start(): void {
    const { gl, timer } = this;
    if (!timer || this.query || ++this.frame % 20) return;
    this.query = gl.createQuery();
    gl.beginQuery(timer.TIME_ELAPSED_EXT, this.query!);
    this.running = true;
  }

  stop(ratio: number): void {
    const { gl, timer, query } = this;
    if (!timer || !query) return;
    if (this.running) {
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      this.drawn = (innerWidth * innerHeight * ratio ** 2) / 1e6;
      this.running = false;
      return;
    }
    if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) this.times.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6 / this.drawn);
    gl.deleteQuery(query);
    this.query = null;
    if (this.times.length < 40) return;
    const typical = this.times.sort((a, b) => a - b)[30];
    this.timer = null;
    // The window may be small now and fill the screen on the next visit.
    const level = suits(typical, devicePixelRatio, screen.width, screen.height);
    if (level !== 'medium') suggest(level);
  }
}
