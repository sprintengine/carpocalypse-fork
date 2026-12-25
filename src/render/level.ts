/** How good the picture is. Players choose one of these in the settings, or leave the choice to the game. */
export const LEVELS = ['low', 'medium', 'high', 'ultra'] as const;
export type Level = (typeof LEVELS)[number];

export interface Look {
  /** Fewer plants, sparks and small things on the land. */
  lean: boolean;
  /** The most pixels per point of the screen. */
  ratio: number;
  /** The most pixels to start with, because a laptop has many more of them than a phone, but not a much faster graphics chip. */
  pixels: number;
  /** The side of the close-up pictures of the ground, and how sharp they stay at a distance. */
  size: number;
  sharp: number;
  /** A second layer of the close-up pictures, which hides the repeats. */
  fine: boolean;
  /** The side of the picture of the shadows, and how many metres they reach. */
  shadow: number;
  span: number;
  /** How many pictures of the land shiny things can mirror, and in how many steps they change into each other. */
  probes: number;
  steps: number;
  /** Lacquer on the paint, a river that mirrors, glow, and shadows in corners. */
  rich: boolean;
  /** Everything in film.ts, and more things on the land. */
  grand: boolean;
}

export const LOOKS: Record<Level, Look> = {
  low: { lean: true, ratio: 1, pixels: 2.2e6, size: 128, sharp: 2, fine: false, shadow: 512, span: 30, probes: 2, steps: 6, rich: false, grand: false },
  medium: { lean: true, ratio: 1.6, pixels: 2.2e6, size: 256, sharp: 4, fine: false, shadow: 1024, span: 42, probes: 6, steps: 12, rich: false, grand: false },
  high: { lean: false, ratio: 2, pixels: Infinity, size: 512, sharp: 8, fine: true, shadow: 2048, span: 62, probes: 12, steps: 60, rich: true, grand: false },
  ultra: { lean: false, ratio: 2, pixels: Infinity, size: 1024, sharp: 16, fine: true, shadow: 4096, span: 80, probes: 20, steps: 90, rich: true, grand: true },
};

const isLevel = (s: string | null): s is Level => LEVELS.includes(s as Level);
/** What the player chose, or null when the game may choose. */
export const chosen = (): Level | null => {
  const s = localStorage.getItem('graphics');
  return isLevel(s) ? s : null;
};
/** What the game picked earlier, after it saw how fast this machine is. */
const found = (): Level | null => {
  const s = localStorage.getItem('graphics-auto');
  return isLevel(s) ? s : null;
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
export const suggest = (level: Level): void => localStorage.setItem('graphics-auto', level);

/** The softest picture that the game goes down to. */
export const SOFTEST = 0.75;
/** How many pixels per point of the screen fit in a number of pixels. */
export const ratioFor = (pixels: number, wide: number, high: number, most: number): number =>
  Math.min(most, Math.max(SOFTEST, Math.sqrt(pixels / Math.max(1, wide * high))));

/** How many pixels this machine kept up with on its latest visit, or null when it has not shown that yet. */
export function keptPixels(level: Level): number | null {
  const n = Number(localStorage.getItem(`graphics-pixels-${level}`));
  return n > 0 && Number.isFinite(n) ? n : null;
}
export const keepPixels = (level: Level, pixels: number): void => localStorage.setItem(`graphics-pixels-${level}`, String(Math.round(pixels)));

/** How many times longer a picture takes on these than on medium, with as many pixels. */
const HARDER = { high: 2.2, ultra: 6.6 };
/** A picture may take 16 milliseconds, and a busy moment in a race needs some of those. */
const ROOM = 12;
/** The best setting for a graphics card that needs `ms` for each million pixels on medium, on a screen of `full` million pixels. */
export function suits(ms: number, full: number): Level {
  if (!(ms > 0)) return 'medium';
  if (ms * full * HARDER.ultra < ROOM) return 'ultra';
  return ms * full * HARDER.high < ROOM ? 'high' : 'medium';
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
    this.timer = level === 'medium' && !phone && !chosen() && !found() ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  }

  /** Stops for good, because this machine has trouble already. */
  end(): void {
    this.timer = this.running ? this.timer : null;
  }

  /** Call these two around the drawing of a picture. `ratio` is how sharp it is, and `best` how sharp the better settings are. */
  start(): void {
    const { gl, timer } = this;
    if (!timer || this.query || ++this.frame % 20) return;
    this.query = gl.createQuery();
    gl.beginQuery(timer.TIME_ELAPSED_EXT, this.query!);
    this.running = true;
  }

  stop(ratio: number, best: number): void {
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
    const level = suits(typical, (screen.width * screen.height * best ** 2) / 1e6);
    if (level !== 'medium') suggest(level);
  }
}
