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
  /** The most pictures per second. 0 is as many as the screen can show. -1 leaves it to the game, see cadence.ts. */
  fps: [-1, 0, 30, 60],
  /** How many times the edges of things are sampled. */
  smooth: [0, 2, 4, 8],
  /** Makes a picture that has fewer pixels than the screen larger without making it soft. */
  upscale: [0, 1],
  /** What smooths the finished picture: FXAA, SMAA, or TAA, which puts many frames together. */
  filter: [0, 1, 2, 3],
  /** How wide the camera sees, in degrees more than usual. */
  wide: [-8, 0, 8, 16, 24],
  textures: [0, 1, 2, 3, 4],
  /** How many times the ground is sampled where it is seen at a flat angle. */
  sharp: [1, 2, 4, 8, 16],
  /** Stones and ripples in the ground stand out, hide what is behind them, and cast small shadows. */
  relief: [0, 0.5, 1],
  /** How far people see: where plants, things and the fine ground end, and how clear the air is. */
  view: [0, 1, 2, 3],
  /** How many plants, stones and sparks there are. */
  land: [0, 1, 2, 3],
  /** Tyres leave tracks in the ground: for a few seconds near the camera, or for most of a minute. */
  tracks: [0, 1, 2],
  /** How round and detailed vehicles are. */
  cars: [0, 1, 2, 3],
  /** Vehicles, trees and roads with real metal, bark and tar on them. Every one of them is a download of its own. */
  real: [0, 1],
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
  corners: [0, 1, 2, 3],
  /** How dark that shade gets, and how far it reaches. 1 is the usual strength here and in everything below that has one. */
  dark: [0.5, 1, 1.5],
  around: [0.5, 1, 2],
  /** Bright ground and lava light up what is beside them. */
  bounce: [0, 0.5, 1, 2],
  /** Sunlight that shows in the dust: past the edges of the picture, or measured through the shadows. */
  beams: [0, 1, 2],
  /** Explosions and flames light up what is around them. */
  fire: [0, 0.5, 1, 2],
  /** The sun shines through leaves and grass. */
  leaves: [0, 0.5, 1, 2],
  rays: [0.5, 1, 2],
  glow: [0, 0.5, 1, 2],
  flare: [0, 0.5, 1, 2],
  /** The land streaks past at speed. */
  streaks: [0, 0.5, 1, 2],
  heat: [0, 0.5, 1, 2],
  /** What is out of focus: nothing, what is behind a vehicle in the garage, or also what is far away on the road, a little or a lot. */
  blur: [0, 1, 2, 3],
  /** Coloured edges, as from a cheap lens. */
  fringe: [0, 0.5, 1, 2],
  /** Darker corners of the picture. */
  vignette: [0, 0.5, 1, 2],
  sharpen: [0, 0.5, 1, 2],
  grain: [0, 0.5, 1, 2],
  /** How a bright light fits on the screen: the usual way, ACES, AgX or Reinhard. */
  curve: [0, 1, 2, 3],
  /** 0 is the usual in all of these. */
  bright: [-2, -1, 0, 1, 2],
  contrast: [-2, -1, 0, 1, 2],
  colours: [-2, -1, 0, 1, 2],
  /** Natural, warm, cool, as in the cinema, or black and white. */
  mood: [0, 1, 2, 3, 4],
} as const satisfies Record<string, readonly number[]>;
export type Knob = keyof typeof CHOICES;
export const KNOBS = Object.keys(CHOICES) as Knob[];
export type Look = Record<Knob, number>;

const LOW: Look = {
  scale: 0, adapt: 1, fps: -1, upscale: 0, smooth: 0, filter: 0, wide: 0, textures: 0, sharp: 2, relief: 0, view: 0, land: 0, tracks: 0, cars: 0, real: 0, shadows: 1, distant: 0, soft: 0, shine: 0, paint: 0, river: 0, puddles: 0,
  fine: 0, corners: 0, dark: 1, around: 1, bounce: 0, beams: 0, rays: 1, fire: 0, leaves: 1, glow: 0, flare: 0, streaks: 0, heat: 0, blur: 0, fringe: 0, vignette: 0, sharpen: 0, grain: 0,
  curve: 0, bright: 0, contrast: 0, colours: 0, mood: 0,
};
const MEDIUM: Look = { ...LOW, smooth: 4, view: 1, textures: 1, sharp: 4, tracks: 1, cars: 1, real: 1, shadows: 2, shine: 1 };
const HIGH: Look = { ...MEDIUM, textures: 2, sharp: 8, view: 2, land: 1, tracks: 2, cars: 2, shadows: 3, shine: 2, paint: 1, river: 1, corners: 1, glow: 1, fire: 1, blur: 1, vignette: 1 };
const ULTRA: Look = { ...HIGH, upscale: 1, textures: 3, sharp: 16, relief: 0.5, view: 3, land: 2, cars: 3, shadows: 4, distant: 1, soft: 1, shine: 3, puddles: 1, fine: 1, corners: 2, bounce: 1, beams: 2, streaks: 1, heat: 1, blur: 1, sharpen: 1, grain: 1 };
export const LOOKS: Record<Level, Look> = { low: LOW, medium: MEDIUM, high: HIGH, ultra: ULTRA, extreme: { ...ULTRA, fps: 0, smooth: 8, textures: 4, relief: 1, land: 3, shadows: 5, fine: 2, corners: 3 } };

/**
 * How sharp each setting is by itself: the most pixels per point of the screen, and the most pixels to start with, because a
 * laptop has many more of them than a phone, but not a much faster graphics chip. It never goes above `most` pixels, also on a
 * machine that could, because that makes a laptop hot and hardly anybody sees it.
 */
export const SHARP: Record<Level, { ratio: number; pixels: number; most: number }> = {
  low: { ratio: 1, pixels: 2.2e6, most: 2.2e6 }, medium: { ratio: 1.6, pixels: 2.2e6, most: 3e6 }, high: { ratio: 2, pixels: Infinity, most: 4.5e6 }, ultra: { ratio: 2, pixels: Infinity, most: 5.5e6 },
  extreme: { ratio: 2, pixels: 5.5e6, most: Infinity },
};
/** The side of the close-up pictures of the ground, and whether a second layer hides the repeats. */
export const TEXTURES = [
  { size: 256, fine: false }, { size: 512, fine: false }, { size: 768, fine: true }, { size: 1024, fine: true }, { size: 2048, fine: true },
];
/** How far people see, in metres. */
export interface View {
  /** Grass and pebbles, and the bushes of the first map. */
  small: number;
  bushes: number;
  /** What grows between the trees of the jungle, and the trees themselves. */
  under: number;
  trees: number;
  /** Everything that stands on the first map, and on the long ones. */
  things: number;
  wide: number;
  /** The fine version of the ground on the long maps. */
  ground: number;
  /** How many times further away the haze is. */
  clear: number;
}
export const VIEWS: readonly View[] = [
  { small: 60, bushes: 70, under: 70, trees: 330, things: 230, wide: 330, ground: 150, clear: 1 },
  { small: 150, bushes: 130, under: 110, trees: 420, things: 330, wide: 620, ground: 190, clear: 1.25 },
  { small: 260, bushes: 420, under: 240, trees: 650, things: 1000, wide: 1100, ground: 300, clear: 1.45 },
  { small: 380, bushes: Infinity, under: 420, trees: 650, things: Infinity, wide: Infinity, ground: 480, clear: 1.75 },
];
/** The side of the picture of the shadows, and how many metres they reach. */
export const SHADOWS = [{ size: 0, span: 30 }, { size: 512, span: 30 }, { size: 1024, span: 42 }, { size: 2048, span: 62 }, { size: 4096, span: 80 }, { size: 8192, span: 80 }];
/** How many pictures of the land shiny things can mirror, and in how many steps they change into each other. */
export const PROBES = [{ count: 2, steps: 6 }, { count: 6, steps: 12 }, { count: 12, steps: 60 }, { count: 20, steps: 90 }];

/** What film.ts draws over the picture. These change at once while it is loaded. */
const FILM: Knob[] = ['upscale', 'fire', 'filter', 'puddles', 'corners', 'bounce', 'beams', 'glow', 'flare', 'streaks', 'heat', 'blur', 'fringe', 'vignette', 'sharpen', 'grain', 'curve', 'bright', 'contrast', 'colours', 'mood'];
/** These only say how the others look, so they change nothing by themselves. */
const HOW: Knob[] = ['fine', 'dark', 'around', 'rays'];
export const needsFilm = (look: Look): boolean => FILM.some((k) => look[k] !== 0);
/** Whether a change shows at once. `film` is whether film.ts is loaded. Nearly everything else is built for one look. */
export const isLive = (k: Knob, film: boolean): boolean => k === 'scale' || k === 'adapt' || k === 'fps' || k === 'wide' || HOW.includes(k) || (film && (k === 'smooth' || FILM.includes(k)));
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
/** Whether the player picks every option. They may still have changed none of those that a setting gave them to begin with. */
export const isCustom = (): boolean => localStorage.getItem('graphics-own') !== null;
/** Remembers one change. A change back to what the setting has anyway is forgotten. */
export function change(level: Level, knob: Knob, to: number): void {
  const all = { ...changes(), [knob]: to };
  if (to === LOOKS[level][knob]) delete all[knob];
  startFrom(level, all);
}
/** Leaves the choices of the player, and keeps them for later. */
export function preset(level: Level | null): void {
  if (isCustom()) localStorage.setItem('graphics-custom', JSON.stringify({ level: levelFor(), own: changes() }));
  localStorage.removeItem('graphics-own');
  choose(level);
}
/** Goes back to those choices. The first time, they are what is on the screen: `now`, and not what the game has just picked for the next visit. */
export function custom(now: Level): void {
  let kept: { level?: unknown; own?: unknown } | null = null;
  try {
    kept = JSON.parse(localStorage.getItem('graphics-custom') ?? 'null');
  } catch {
    // Broken ones are as good as none.
  }
  const level = isLevel(kept?.level) ? kept.level : now;
  startFrom(level, changesFrom(JSON.stringify(kept?.own ?? {})));
}
/** Sets every option to what one of the settings has. */
export function startFrom(level: Level, own: Partial<Look> = {}): void {
  localStorage.setItem('graphics-own', JSON.stringify(own));
  choose(level);
}

const isLevel = (s: unknown): s is Level => LEVELS.includes(s as Level);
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
  const s = localStorage.getItem('graphics-suits');
  if (isLevel(s)) return s;
  // Ultra has become much harder since then, so a machine that was good enough for it has to show that again.
  const before = localStorage.getItem('graphics-pick');
  if (isLevel(before)) return before === 'ultra' ? 'high' : before;
  // An older version moved up to settings that kept the graphics card busy nearly all the time. Where it moved down still counts.
  const old = localStorage.getItem('graphics-auto');
  return old === 'low' || old === 'medium' ? old : null;
};
/**
 * What the game picks for this device by itself. Every device starts on medium, and the judge below moves it up or down for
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
export const suggest = (level: Level): void => localStorage.setItem('graphics-suits', level);

/** The softest picture that the game goes down to. */
export const SOFTEST = 0.75;
/**
 * How much the picture has to shrink when a frame takes `real` seconds. A little is enough for a machine that is nearly fast
 * enough, but one that shows five pictures per second would need a minute to get there in small steps.
 */
export const softer = (real: number): number => Math.min(0.85, Math.max(0.6, Math.sqrt(1 / 40 / real)));
/** How much a slow frame counts. One that takes a fifth of a second is as bad as five that take a twenty-fifth. */
export const heavy = (real: number): number => Math.max(1, Math.min(10, real * 25));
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

/** The settings that the game picks by itself. */
const AUTO = ['low', 'medium', 'high', 'ultra'] as const;
type Auto = (typeof AUTO)[number];
/** How many milliseconds the graphics card of this machine needs for each million pixels, on the settings that it has shown. */
export type Seen = Partial<Record<Auto, number>>;
/** How long a picture takes on each of them, next to medium with as many pixels. This is only a guess, until the machine shows it. */
const HARDER: Record<Auto, number> = { low: 0.8, medium: 1, high: 2.2, ultra: 8 };
/**
 * At 60 pictures per second there are 16 milliseconds for each. A graphics card that works for less than `room` of them does
 * not get hot, and has some left for a busy moment. It stays on a setting up to `stays`, or it would go up and down all the time.
 * Most of them slow down when there is little to do, so what they need for a harder picture is less than it seems. That is why
 * the next setting gets a try as long as it could work at all.
 */
const TIME = { room: 10, stays: 12, tries: 16 };
/** Stands for a setting that was too slow, whatever the reason was. */
const NEVER = 1e4;

/** The best setting for a machine that is on `now`, when the game fills a screen of this size. */
export function suits(seen: Seen, now: Level, dpr: number, wide: number, high: number): Auto {
  const at = AUTO.indexOf(now as Auto);
  if (at < 0) return 'medium';
  /** How long a picture takes. What nobody has seen follows from the nearest setting below, or else above. */
  const takes = (i: number): number => {
    const level = AUTO[i];
    const known = [...AUTO.slice(0, i + 1).reverse(), ...AUTO.slice(i + 1)].find((l) => seen[l]);
    if (!known) return Infinity;
    return (seen[known]! * HARDER[level]) / HARDER[known] * ((wide * high * mostIn(level, LOOKS[level], dpr, wide, high) ** 2) / 1e6);
  };
  let best = 0;
  // A machine that is slow on medium draws fewer pixels there, so only real trouble moves it down to low.
  for (let i = 1; i < AUTO.length; i++) if (takes(i) < (i === at ? TIME.stays : TIME.room) || (i === 1 && at > 0 && (seen.medium ?? 0) < NEVER)) best = i;
  // Low says little about the others, because a slow processor may be what put it there.
  if (!at) best = Math.min(best, 1);
  const next = AUTO[at + 1];
  return best === at && next && !seen[next] && takes(at + 1) < TIME.tries ? next : AUTO[best];
}

type Kept = Partial<Record<Auto, { ms: number; at: number }>>;
function keptTimes(now: number): Kept {
  let all: Partial<Record<Auto, { ms?: unknown; at?: unknown } | null>>;
  try {
    const old = localStorage.getItem('graphics-times') === null;
    all = JSON.parse(localStorage.getItem(old ? 'graphics-seen' : 'graphics-times') ?? '') ?? {};
    // Ultra asks for about twice as much since then.
    if (old && typeof all.ultra?.ms === 'number') all.ultra.ms *= 2;
  } catch {
    return {};
  }
  const here = AUTO.indexOf(autoFor() as Auto);
  return Object.fromEntries(AUTO.flatMap((l, i) => {
    const { ms, at } = all[l] ?? {};
    // After two weeks, whatever was too much gets another chance.
    return typeof ms === 'number' && ms > 0 && typeof at === 'number' && (i <= here || now - at < 14 * 864e5) ? [[l, { ms, at }]] : [];
  }));
}
/** What this machine has shown so far. */
export const seenHere = (now = Date.now()): Seen => Object.fromEntries(Object.entries(keptTimes(now)).map(([l, k]) => [l, k.ms]));
/** Remembers what a machine showed on a setting, and picks what suits it for the next visit. `part` is how much of the screen the game filled. */
function learn(level: Level, ms: number, part = 1): void {
  if (!(AUTO as readonly Level[]).includes(level) || !(ms > 0)) return;
  const at = Date.now();
  const kept = keptTimes(at);
  const was = kept[level as Auto]?.ms ?? NEVER;
  // One map is harder than another, and what was too slow once may have had another reason.
  kept[level as Auto] = { ms: was < NEVER && ms < NEVER ? (was + ms) / 2 : ms, at };
  // The window may be small now and fill the screen on the next visit.
  const next = suits(Object.fromEntries(Object.entries(kept).map(([l, k]) => [l, k.ms])), level, devicePixelRatio, screen.width, screen.height);
  // Shadows cost the same in a small window, so each of its pixels seems to take longer than on the full screen. That is no reason to go down.
  if (part < 0.6 && LEVELS.indexOf(next) <= LEVELS.indexOf(level)) return;
  localStorage.setItem('graphics-times', JSON.stringify(kept));
  suggest(next);
}
/** Even a soft picture is too much for this machine, so the next visit starts one setting lower. */
export const tooMuch = (level: Level): void => learn(level, NEVER);

/** Measures how long the graphics card works on a picture, and picks the setting that suits this machine. */
export class Judge {
  private timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private query: WebGLQuery | null = null;
  private running = false;
  /** Some browsers do not tell how long the graphics card works. There, a mark at the end of a picture shows when it is done. */
  private marks = false;
  private times: number[] = [];
  private frame = 0;
  /** How many million pixels the measured picture has. */
  private drawn = 1;

  constructor(private readonly gl: WebGL2RenderingContext, private readonly level: Level, phone: boolean) {
    // It never judges against the choice of the player, nor a picture that the player has made harder or easier to draw.
    // Phones and tablets stay where they are, because they would get hot.
    if (phone || chosen() || level === 'extreme' || isCustom()) return;
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.marks = !this.timer;
    // The browser takes the graphics card away now and then, and the question goes with it.
    gl.canvas.addEventListener('webglcontextlost', () => {
      this.query = null;
      this.running = false;
      this.end();
    });
  }

  /** Whether it is waiting for an answer. */
  get measuring(): boolean {
    return this.query !== null;
  }

  /** Stops until the next visit. */
  end(): void {
    if (this.running) return;
    this.timer = null;
    this.marks = false;
    // Nobody waits for the last answer any more.
    if (this.query) this.gl.deleteQuery(this.query);
    this.query = null;
  }

  /** Call these two around the drawing of a picture. `ratio` is how sharp it is. */
  start(): void {
    const { gl, timer } = this;
    if ((!timer && !this.marks) || this.query || ++this.frame % 21) return;
    if (timer) {
      this.query = gl.createQuery();
      if (!this.query) return;
      gl.beginQuery(timer.TIME_ELAPSED_EXT, this.query);
    }
    this.running = true;
  }

  stop(ratio: number): void {
    const { gl, timer, query } = this;
    if (this.running) {
      this.running = false;
      this.drawn = (innerWidth * innerHeight * ratio ** 2) / 1e6;
      if (timer) gl.endQuery(timer.TIME_ELAPSED_EXT);
      else this.mark();
      return;
    }
    if (!timer || !query || !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    const fine = !gl.getParameter(timer.GPU_DISJOINT_EXT);
    const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
    gl.deleteQuery(query);
    this.query = null;
    if (fine) this.note(ms);
  }

  /** Looks again and again whether the graphics card has reached the end of this picture. */
  private mark(): void {
    const { gl } = this;
    // Until now mostly the processor has been busy with it, and that is about the same on every setting.
    const began = performance.now();
    const end = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!end) return;
    gl.flush();
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      const ms = performance.now() - began;
      if (this.marks && ms < 60 && gl.getSyncParameter(end, gl.SYNC_STATUS) !== gl.SIGNALED) return port2.postMessage(0);
      gl.deleteSync(end);
      port1.close();
      // A fast one is done at once, and some clocks only count whole milliseconds.
      if (this.marks) this.note(Math.max(0.5, ms));
    };
    port2.postMessage(0);
  }

  private note(ms: number): void {
    this.times.push(ms / this.drawn);
    if (this.times.length < 40) return;
    const typical = this.times.sort((a, b) => a - b)[30];
    this.end();
    learn(this.level, typical, (outerWidth * outerHeight) / (screen.width * screen.height));
  }
}
