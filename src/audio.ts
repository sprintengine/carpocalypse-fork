import { Music } from './music';
import type { Move } from './sim/moves';
import type { RallyCar } from './sim/rallycars';
import type { VehicleKind } from './sim/vehicle';
import { bell, chuff, whistle } from './steam';
import { gainOf, keptVolume, type Part } from './volume';

const files = import.meta.glob<string>('./sounds/*.mp3', { eager: true, query: '?url', import: 'default' });
const url = (name: string): string => files[`./sounds/${name}.mp3`];

export type Surface = 'dirt' | 'mud' | 'snow' | 'ice' | 'water';

/** What the player's vehicle is doing in this frame. */
export interface Driving {
  kind: VehicleKind;
  /** Only in a rally. */
  car?: RallyCar;
  speed: number;
  throttle: number;
  brake: number;
  /** How much the wheels slide sideways, from 0 to 1. */
  sliding: number;
  grounded: boolean;
  surface: Surface;
  /** How far the fire has eaten into the tyres, from 0 to 1, and whether they have popped. */
  burnt: number;
  flat: boolean;
}

/** Each of these has a few versions, so that nothing sounds the same twice in a row. */
const SHOTS = { crash: 4, knock: 5, fence: 3, yell: 4, thump: 1, blast: 1, boom: 1, splash: 1, burn: 1, boost: 1, beep: 1, go: 1 };
type Shot = keyof typeof SHOTS;
const versions = (s: Shot): string[] => (SHOTS[s] === 1 ? [s] : Array.from({ length: SHOTS[s] }, (_, i) => `${s}-${i + 1}`));

/**
 * Every engine has two recordings, one at low revs and one that pulls hard. They blend into each other as the revs climb, because
 * one recording that only plays faster and faster gets thin. `pitch` is how fast both play, and `vol` is how loud they are.
 */
const ENGINES: Record<VehicleKind, { pitch: number; vol: number }> = {
  jeep: { pitch: 0.95, vol: 0.76 },
  bike: { pitch: 1, vol: 0.72 },
  buggy: { pitch: 1.12, vol: 0.76 },
  truck: { pitch: 1, vol: 0.78 },
  tanker: { pitch: 0.8, vol: 0.82 },
};

/** The cars of a rally have the recordings of others, at another pitch: a deep flat engine, five cylinders, a high V6 and a small one that revs. */
const RALLY_ENGINES: Record<RallyCar, { of: VehicleKind; pitch: number; vol: number }> = {
  tempest: { of: 'jeep', pitch: 1.12, vol: 0.76 },
  valkyrie: { of: 'buggy', pitch: 1.3, vol: 0.78 },
  stiletto: { of: 'bike', pitch: 0.84, vol: 0.74 },
  basilisk: { of: 'buggy', pitch: 1.48, vol: 0.72 },
};
/** Fuel that burns in the exhaust when the foot comes off the gas: so many bangs, within so many seconds. */
const POPS = { least: 2, most: 5, within: 0.55, from: 0.5 };
/** One of these bangs: a dry crack with a little of the pipe behind it. */
function pop(rate: number): Float32Array {
  const wave = new Float32Array(rate * 0.16);
  let low = 0;
  for (let i = 0; i < wave.length; i++) {
    const t = i / rate;
    const noise = Math.random() * 2 - 1;
    low += (noise - low) * 0.16;
    wave[i] = Math.tanh((noise * Math.exp(-t * 210) * 1.4 + low * Math.exp(-t * 55) * 3 + Math.sin(t * 6.283 * 145) * Math.exp(-t * 48) * 0.9) * 1.3) * 0.9;
  }
  return wave;
}

interface Loop { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode }

/** How long a recording that did not arrive is left alone, in milliseconds. It gets longer every time. */
const AGAIN = 10_000;

/** A windscreen that breaks: a short crack, and then many small pieces that ring as they fall. */
function shards(rate: number): Float32Array {
  const wave = new Float32Array(rate);
  for (let i = 0; i < rate * 0.05; i++) wave[i] += (Math.random() * 2 - 1) * Math.exp(-i / (rate * 0.012)) * 0.7;
  for (let k = 0; k < 34; k++) {
    const [at, tone, loud] = [Math.floor(rate * 0.5 * Math.random() ** 1.6), 2600 + Math.random() * 5200, 0.05 + Math.random() * 0.12];
    for (let i = 0; at + i < wave.length && i < rate * 0.16; i++) wave[at + i] += Math.sin((i / rate) * tone * Math.PI * 2) * loud * Math.exp(-i / (rate * 0.03));
  }
  return wave;
}

/** Metal that is pulled straight again: low creaks, and the clicks of a ratchet. */
function mending(rate: number, seconds: number): Float32Array {
  const wave = new Float32Array(Math.ceil(rate * seconds));
  let low = 0;
  for (let i = 0; i < wave.length; i++) {
    const t = i / rate;
    const creak = Math.max(0, Math.sin(t * 5.1) * Math.sin(t * 2.3 + 1));
    low += (Math.random() * 2 - 1 - low) * 0.06;
    wave[i] = Math.sin(t * (150 + 70 * Math.sin(t * 3.1)) * 6.283 + low * 9) * creak * 0.13 * Math.min(1, (seconds - t) * 4);
  }
  for (let t = 0.05; t < seconds - 0.05; t += 0.16 - 0.09 * (t / seconds)) {
    const at = Math.floor(t * rate);
    for (let i = 0; i < rate * 0.03 && at + i < wave.length; i++) wave[at + i] += (Math.sin((i / rate) * 1900 * 6.283) * 0.5 + Math.random() - 0.5) * Math.exp(-i / (rate * 0.004)) * 0.4;
  }
  // It ends with everything snapping into place.
  const end = Math.max(0, wave.length - Math.floor(rate * 0.12));
  for (let i = end; i < wave.length; i++) wave[i] += (Math.sin(((i - end) / rate) * 320 * 6.283) + Math.random() - 0.5) * Math.exp(-(i - end) / (rate * 0.025)) * 0.5;
  return wave;
}

/** A tyre that bursts: a hard crack like a shot, a deep thud behind it, and the air that rushes out. */
function bang(rate: number): Float32Array {
  const wave = new Float32Array(rate * 0.9);
  let [low, soft] = [0, 0];
  for (let i = 0; i < wave.length; i++) {
    const t = i / rate;
    const noise = Math.random() * 2 - 1;
    low += (noise - low) * 0.08;
    soft += (noise - soft) * 0.45;
    const thud = Math.sin(6.283 * (52 * t + 3.2 * (1 - Math.exp(-t * 22)))) * Math.exp(-t * 13);
    wave[i] = Math.tanh(noise * Math.exp(-t * 95) * 2.6 + low * Math.exp(-t * 20) * 5 + thud * 1.5) * 0.95 + (noise - soft) * Math.exp(-t * 4.5) * Math.min(1, t * 30) * 0.32;
  }
  return wave;
}

/** A cow that is cut short: a throat that buzzes, and a mouth that opens. */
function moo(rate: number): Float32Array {
  const wave = new Float32Array(rate * 0.62);
  const say = [[0, 0], [0, 0], [0, 0]];
  let turn = 0;
  for (let i = 0; i < wave.length; i++) {
    const t = i / rate;
    const open = Math.min(1, t / 0.28);
    turn += (118 + 75 * open + Math.sin(t * 46) * 5) / rate;
    const throat = (1 - 2 * (turn % 1)) * 0.7 + (Math.random() - 0.5) * 0.25;
    let sum = 0;
    [[270 + 430 * open, 75, 1], [720 + 480 * open, 110, 0.55], [2350, 190, 0.16]].forEach(([at, wide, loud], k) => {
      const q = Math.exp((-Math.PI * wide) / rate);
      const now = throat * (1 - q) * 2 + 2 * q * Math.cos((6.283 * at) / rate) * say[k][0] - q * q * say[k][1];
      say[k] = [now, say[k][0]];
      sum += now * loud;
    });
    wave[i] = Math.tanh(sum * 0.9) * Math.min(1, t * 26) * Math.min(1, (0.62 - t) * 30) * 0.8;
  }
  return wave;
}

/** Rubber on fire: a low roar with sharp crackles in it. */
function crackle(rate: number): Float32Array {
  const wave = new Float32Array(rate * 3);
  let [low, snap] = [0, 0];
  for (let i = 0; i < wave.length; i++) {
    const noise = Math.random() * 2 - 1;
    low += (noise - low) * 0.05;
    snap = Math.random() < 0.0007 ? 0.4 + Math.random() * 0.6 : snap * 0.985;
    wave[i] = low * 1.3 + noise * snap * 0.8;
  }
  return wave;
}

/** Bare rims on the road: steel that grinds, and a loose strip of rubber that slaps with every turn. */
function rims(rate: number): Float32Array {
  const wave = new Float32Array(rate * 2);
  let [low, high] = [0, 0];
  for (let i = 0; i < wave.length; i++) {
    const t = i / rate;
    const noise = Math.random() * 2 - 1;
    low += (noise - low) * 0.12;
    high += (noise - high) * 0.5;
    // Eleven slaps in two seconds, so that the end fits the start.
    const slap = Math.exp(-((t * 5.5) % 1) * 9);
    const steel = Math.sin(t * 6.283 * 610 + low * 7) * 0.12 + Math.sin(t * 6.283 * 1370 + low * 11) * 0.07;
    wave[i] = low * slap * 2.4 + (high - low) * 0.22 + steel * (0.5 + 0.5 * slap);
  }
  return wave;
}

/** One clap of thunder, as a sound wave of five seconds. */
function thunder(rate: number, close: boolean): Float32Array {
  const wave = new Float32Array(rate * 5);
  const rolls = Array.from({ length: 6 }, (_, i) => ({ at: i * 0.55 + Math.random() * 0.4, loud: (1 - i * 0.13) * (0.5 + Math.random() * 0.5) }));
  let [low, deep, mid, roll, crack] = [0, 0, 0, 0, 0];
  for (let i = 0; i < wave.length; i++) {
    const t = i / rate;
    // How loud it is changes slowly, so it is enough to look at that now and then.
    if (i % 64 === 0) {
      roll = 0;
      for (const { at, loud } of rolls) if (t > at) roll += loud * Math.min(1, (t - at) * 9) * Math.exp(-(t - at) * 1.9);
      crack = close ? Math.exp(-t * 9) * 0.9 : 0;
    }
    const noise = Math.random() * 2 - 1;
    low += (noise - low) * 0.02;
    deep += (low - deep) * 0.02;
    mid += (noise - mid) * 0.25;
    wave[i] = Math.tanh((low * 2.2 + deep * 9) * roll + mid * crack) * Math.min(1, (5 - t) * 2);
  }
  return wave;
}

/** A horn that rises and falls twice. It warns of a crane. */
function siren(rate: number): Float32Array {
  const wave = new Float32Array(Math.ceil(rate * 2.4));
  let turn = 0;
  for (let i = 0; i < wave.length; i++) {
    const t = i / rate;
    const beat = (t % 1.2) / 1.2;
    turn += (390 + 170 * Math.sin(Math.PI * Math.min(1, beat * 1.25))) / rate;
    const body = Math.tanh(2.4 * Math.sin(turn * 6.283) + 1.1 * Math.sin(turn * 12.566 + 0.4));
    wave[i] = body * 0.3 * Math.min(1, beat * 18, Math.max(0, (0.86 - beat) * 9));
  }
  return wave;
}
/** The motors of a crane: they start with a jerk, hum higher and higher, and the ropes groan. */
function motors(rate: number): Float32Array {
  const long = 6.6;
  const wave = new Float32Array(Math.ceil(rate * long));
  let [turn, low] = [0, 0];
  for (let i = 0; i < wave.length; i++) {
    const t = i / rate;
    // Up, across, and down again, as in cranes.ts.
    const tone = t < 1.9 ? 70 + 75 * Math.min(1, t) : t < 4.6 ? 118 : 118 - 34 * Math.min(1, t - 4.6);
    turn += tone / rate;
    low += (Math.random() * 2 - 1 - low) * 0.05;
    const hum = Math.sin(turn * 6.283) * 0.5 + Math.sin(turn * 18.85 + 0.6) * 0.28 + Math.sin(turn * 75.4) * 0.07;
    const groan = Math.sin(t * 6.283 * (210 + 40 * Math.sin(t * 2.1)) + low * 8) * Math.max(0, Math.sin(t * 3.7) * Math.sin(t * 1.3)) * 0.12;
    wave[i] = (hum * 0.3 + low * 0.5 + groan) * Math.min(1, t * 7, (long - t) * 3);
  }
  return wave;
}

/** What goes round without a recording. */
const OWN: Record<string, (rate: number) => Float32Array> = { crackle, rims };

/** Plays the recordings. They are fetched after the first picture, so they do not hold up the game. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Everything goes through this, and it is closed while the sound is off. */
  private out!: GainNode;
  readonly music = new Music();
  /** Where the two sliders in the settings stand. */
  readonly volume: Record<Part, number> = { music: keptVolume('music'), sounds: keptVolume('sounds') };
  private faders: Record<Part, GainNode> | null = null;
  private readonly raw = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly ready = new Map<string, AudioBuffer>();
  private readonly asked = new Set<string>();
  private readonly loops = new Map<string, Loop>();
  private readonly lastOf = new Map<Shot, string>();
  private rev = 0;
  private playing = 0;
  muted = false;

  constructor() {
    // A hidden tab draws no frames, so the engine note would hang on for ever.
    document.addEventListener('visibilitychange', () => void (document.hidden ? this.ctx?.suspend() : this.ctx?.resume()));
  }

  /** Fetches what every race needs. Browsers allow this before the first tap. */
  preload(): void {
    for (const s of Object.keys(SHOTS) as Shot[]) for (const v of versions(s)) void this.fetch(v);
    for (const n of ['ground-dirt', 'ground-mud', 'squelch', 'skid', 'wind']) void this.fetch(n);
    for (const kind of Object.keys(ENGINES)) for (const revs of ['low', 'high']) void this.fetch(`engine-${kind}-${revs}`);
  }

  private fetch(name: string): Promise<ArrayBuffer | null> {
    let p = this.raw.get(name);
    if (!p) {
      p = fetch(url(name)).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
      this.raw.set(name, p);
    }
    return p;
  }

  /** The recording, or nothing while it is still on its way. */
  private buffer(name: string, again = AGAIN): AudioBuffer | null {
    const b = this.ready.get(name);
    if (b || !this.ctx || this.asked.has(name)) return b ?? null;
    this.asked.add(name);
    const { ctx } = this;
    void this.fetch(name).then(async (data) => {
      if (data) this.ready.set(name, await ctx.decodeAudioData(data));
      // The connection was gone for a moment, so it tries again a while later.
      else {
        setTimeout(() => {
          this.asked.delete(name);
          this.buffer(name, again * 2);
        }, again);
      }
      this.raw.delete(name);
    }).catch(() => {});
    return null;
  }

  /** Browsers only allow sound after a tap or a key press. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    // Many things can crash at once, and this keeps them from distorting.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 6;
    this.master = ctx.createGain();
    this.master.gain.value = 0.62;
    this.out = ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 1;
    const fader = (part: Part): GainNode => {
      const g = ctx.createGain();
      g.gain.value = gainOf(this.volume[part]);
      g.connect(this.out);
      return g;
    };
    this.faders = { music: fader('music'), sounds: fader('sounds') };
    // The limiter also makes everything that goes through it about 5 dB louder, so it comes before the slider.
    this.master.connect(limit).connect(this.faders.sounds);
    this.out.connect(ctx.destination);
    // The music goes around the limiter, or every crash would make it dip.
    this.music.start(this.faders.music);
    for (const s of Object.keys(SHOTS) as Shot[]) for (const v of versions(s)) this.buffer(v);
  }

  /** Moves a slider. It is heard at once. */
  setVolume(part: Part, to: number): void {
    this.volume[part] = to;
    if (this.ctx) this.faders![part].gain.setTargetAtTime(gainOf(to), this.ctx.currentTime, 0.02);
  }

  mute(on: boolean): void {
    this.muted = on;
    if (this.ctx) this.out.gain.value = on ? 0 : 1;
  }

  /** Blends the end of a recording into its start, so that it can go round without a click. */
  private seamless(b: AudioBuffer): AudioBuffer {
    const all = b.getChannelData(0);
    // The file format leaves a little silence at both ends.
    const edge = Math.floor(b.sampleRate * 0.06);
    const cut = all.subarray(edge, all.length - edge);
    const n = Math.min(cut.length >> 2, Math.floor(b.sampleRate * 0.4));
    // An engine has to go round in step with its own beat, or the note drops out at the join. So it looks for the length that fits best.
    let long = cut.length - n;
    let fit = 0;
    for (let l = long; l > cut.length - n - edge; l--) {
      let [both, one, two] = [0, 0, 0];
      for (let i = 0; i < n; i += 16) {
        both += cut[i] * cut[l + i];
        one += cut[i] ** 2;
        two += cut[l + i] ** 2;
      }
      const f = both / Math.sqrt(one * two || 1);
      if (f > fit) [fit, long] = [f, l];
    }
    const out = this.ctx!.createBuffer(1, long, b.sampleRate);
    const d = out.getChannelData(0);
    d.set(cut.subarray(0, long));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      // The better the two ends fit, the more they add up, and this keeps the join as loud as the rest.
      d[i] = (cut[i] * Math.sqrt(t) + cut[long + i] * Math.sqrt(1 - t)) / Math.sqrt(1 + 2 * fit * Math.sqrt(t * (1 - t)));
    }
    return out;
  }

  /** Sets how loud, how fast and how bright a recording that goes round is. It starts by itself when it is first heard. */
  private loop(name: string, vol: number, rate: number, bright = 20000, quick = 0.08): void {
    const { ctx } = this;
    if (!ctx) return;
    let l = this.loops.get(name);
    if (!l) {
      if (vol < 0.001) return;
      // The same recording can go round twice, with a second name behind the #.
      const b = name === 'rain' ? this.shower : name in OWN ? this.keep(name, OWN[name]) : this.buffer(name.split('#')[0]);
      if (!b) return;
      const src = ctx.createBufferSource();
      src.buffer = this.seamless(b);
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.master);
      src.start();
      this.loops.set(name, (l = { src, gain, filter }));
    }
    const t = ctx.currentTime;
    l.gain.gain.setTargetAtTime(vol, t, quick);
    l.src.playbackRate.setTargetAtTime(rate, t, 0.05);
    l.filter.frequency.setTargetAtTime(Math.min(bright, ctx.sampleRate / 2), t, 0.06);
  }

  /** Where the foot was on the gas a moment ago, and in how many seconds each bang of the exhaust comes. */
  private gas = 0;
  private pops: number[] = [];

  /** The engine, the tyres, the brakes and the wind. Without `d`, all of them fade out. */
  drive(d: Driving | null, dt = 0): void {
    if (!this.ctx) return;
    const own = d?.car && RALLY_ENGINES[d.car];
    const from = own?.of ?? d?.kind;
    for (const kind of Object.keys(ENGINES)) if (kind !== from) for (const revs of ['low', 'high']) this.loop(`engine-${kind}-${revs}`, 0, 1);
    const speed = Math.abs(d?.speed ?? 0);
    const fast = Math.min(1, speed / 34);
    if (d) {
      const e = own ?? ENGINES[d.kind];
      // Five gears, so that the note climbs and drops. The wheels spin freely in the air.
      const v = speed / 7.5;
      const gear = Math.min(4, Math.floor(v));
      const pull = d.grounded ? 0.12 + (v - gear) * 0.55 + gear * 0.075 : 0.55 + d.throttle * 0.45;
      const want = Math.min(1, speed < 1 ? d.throttle * 0.7 : pull * (0.65 + d.throttle * 0.35));
      this.rev += (want - this.rev) * Math.min(1, dt * (want > this.rev ? 9 : 6));
      const vol = e.vol * (0.55 + d.throttle * 0.45);
      const bright = 900 + this.rev * 3000 + d.throttle * 5000;
      const high = Math.min(1, Math.max(0, (this.rev - 0.18) / 0.4));
      this.loop(`engine-${from}-low`, vol * Math.sqrt(1 - high), (0.88 + this.rev * 0.75) * e.pitch, bright);
      this.loop(`engine-${from}-high`, vol * Math.sqrt(high), (0.62 + this.rev * 0.55) * e.pitch, bright);
    }
    if (own && d.throttle < 0.2 && this.gas > 0.6 && this.rev > POPS.from) this.pops = Array.from({ length: POPS.least + Math.floor(Math.random() * (POPS.most - POPS.least + 1)) }, () => 0.04 + Math.random() * POPS.within);
    this.gas = d?.throttle ?? 0;
    this.pops = this.pops.map((t) => t - dt).filter((t) => {
      if (t <= 0 && own) this.made('pop', 0.34, 0.8 + Math.random() * 0.5, pop);
      return t > 0;
    });
    const on = d?.grounded ? d.surface : null;
    const wet = on === 'mud' || on === 'water';
    this.loop('ground-dirt', on === 'dirt' ? fast * 0.55 : 0, 0.75 + fast * 0.6);
    this.loop('ground-mud', on === 'mud' ? Math.min(1, speed / 9) * 0.75 : 0, 0.8 + fast * 0.35, 1800 + fast * 6000);
    // Water has no recording of its own while driving. Squelching that is played faster is close to it.
    this.loop('squelch', on === 'water' ? Math.min(1, speed / 9) * 0.7 : 0, 1.7);
    this.loop('ground-snow', on === 'snow' ? Math.min(1, speed / 14) * 0.6 : 0, 0.85 + fast * 0.6);
    this.loop('ground-ice', on === 'ice' ? Math.min(1, speed / 14) * 0.45 : 0, 0.8 + fast * 0.5);
    const skid = d?.grounded && !wet && on !== 'ice' ? Math.min(1, Math.max(d.sliding, d.speed > 4 ? d.brake : 0) * (speed / 12)) : 0;
    this.loop('skid', skid > 0.15 ? skid * 0.4 : 0, 0.85 + fast * 0.3, 20000, 0.05);
    this.loop('crackle', d?.burnt ? 0.35 + d.burnt * 0.45 : 0, 0.85 + (d?.burnt ?? 0) * 0.5);
    this.loop('rims', d?.flat && d.grounded ? Math.min(1, speed / 9) * 0.6 : 0, 0.6 + fast * 0.9, 20000, 0.04);
    this.loop('wind', d ? (d.grounded ? fast ** 3 * 0.12 : 0.1 + fast * 0.4) : 0, 0.9 + fast * 0.5, 20000, 0.18);
  }

  /** Plays a sound once, and never the same version twice in a row. */
  private shot(s: Shot, vol: number, rate = 0.93 + Math.random() * 0.14): void {
    const { ctx } = this;
    // Until the browser lets the sound start, everything would wait and then go off at the same moment.
    if (ctx?.state !== 'running' || vol < 0.02 || this.playing > 18) return;
    const known = versions(s).filter((v) => this.ready.has(v));
    const fresh = known.filter((v) => v !== this.lastOf.get(s));
    const list = fresh.length ? fresh : known;
    const name = list[Math.floor(Math.random() * list.length)];
    if (!name) return;
    this.lastOf.set(s, name);
    this.once(this.ready.get(name)!, vol, rate);
  }

  /** What no recording has is worked out when it is first heard. */
  private made(name: string, vol: number, rate: number, make: (rate: number) => Float32Array): void {
    const { ctx } = this;
    if (ctx?.state !== 'running' || vol < 0.02 || this.playing > 18) return;
    this.once(this.keep(name, make)!, vol, rate);
  }

  /** The recording that `make` works out, which happens only once. */
  private keep(name: string, make: (rate: number) => Float32Array): AudioBuffer | null {
    const { ctx } = this;
    let b = this.ready.get(name);
    if (b || !ctx) return b ?? null;
    const wave = make(ctx.sampleRate);
    b = ctx.createBuffer(1, wave.length, ctx.sampleRate);
    b.getChannelData(0).set(wave);
    this.ready.set(name, b);
    return b;
  }

  private once(buffer: AudioBuffer, vol: number, rate: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = Math.min(1, vol);
    src.connect(g).connect(this.master);
    this.playing++;
    src.onended = () => this.playing--;
    src.start();
  }

  private lastCrash = 0;
  private lastKnock = 0;
  /** `force` is the sudden change of speed in metres per second, and `near` runs from 0 far away to 1 here. */
  crash(force: number, near: number): void {
    const now = performance.now();
    if (force < 6.5) {
      // Vehicles rub against each other all the time, so only the clear knocks count, and not too many of them.
      const vol = near * (force / 6.5) * 0.5;
      if (vol < 0.12 || now - this.lastKnock < 450) return;
      this.lastKnock = now;
      return this.shot('knock', vol);
    }
    // A pile-up is a string of hits. A few big crashes say enough, and the rest are knocks.
    // One that is too far away to hear does not count.
    const vol = near * Math.min(1, 0.35 + force / 22) * 0.85;
    if (vol < 0.02 || now - this.lastCrash < 600) return;
    this.lastCrash = now;
    this.shot('crash', vol);
  }

  /** The wheels meet the ground again after a jump. */
  land(force: number, near: number): void {
    if (near * force < 2) return;
    this.shot('thump', near * Math.min(1, force / 11), 0.62 + Math.random() * 0.1);
    if (force > 7) this.shot('knock', near * 0.3, 0.7);
  }

  private lastBlast = 0;
  /** A bomb goes off. */
  blast(near: number): void {
    const now = performance.now();
    if (near < 0.03 || now - this.lastBlast < 150) return;
    this.lastBlast = now;
    this.shot('blast', near);
  }

  /** Somebody is blown to pieces. It is deeper and longer than a bomb, and from far away only the rumble is left. */
  boom(near: number): void {
    this.lastBlast = performance.now();
    this.shot('boom', Math.max(0.16, near), near < 0.05 ? 0.7 : undefined);
  }

  /** Somebody uses the special move of their vehicle. All of it is made of the other recordings, played faster or slower. */
  move(what: Move, near: number): void {
    if (what === 'missile' || what === 'rockets') {
      this.shot('boost', near * 0.8, 0.62);
      this.shot('thump', near * 0.7, 0.8);
    } else if (what === 'hop') this.shot('boost', near * 0.7, 1.5);
    else if (what === 'glide') this.shot('boost', near * 0.8, 1.1);
    else if (what === 'slam') {
      this.shot('thump', near, 0.45);
      this.shot('boom', near * 0.35, 1.5);
    } else if (what === 'barrels') {
      this.shot('knock', near * 0.8, 0.8);
      this.shot('burn', near * 0.5, 1.1);
    } else if (what === 'fire' || what === 'ring') {
      this.shot('burn', near * 0.6, 1.25);
      this.shot('boost', near * 0.6, 0.85);
    } else if (what === 'oil') {
      this.shot('splash', near * 0.8, 0.5);
      this.shot('knock', near * 0.4, 0.7);
    } else {
      this.shot('knock', near * 0.8, 0.55);
      this.shot('thump', near * 0.6, 0.6);
    }
  }

  /** A move has got somebody. The missile makes the noise of its blast. */
  struck(what: Move, near: number): void {
    if (what === 'flip' || what === 'slam') {
      this.shot('crash', near * 0.9, 0.8);
      this.shot('thump', near, 0.55);
    } else if (what === 'fire' || what === 'ring') this.shot('burn', near * 0.6, 1.5);
    else if (what === 'oil') this.shot('splash', near * 0.6, 0.7);
  }

  /** Something is bolted to the vehicle in the garage, or comes off again. */
  fit(on: boolean): void {
    this.shot('knock', on ? 0.5 : 0.3, on ? 1.15 : 0.85);
    if (on) this.shot('thump', 0.3, 1.5);
  }

  fence(near: number): void {
    this.shot('fence', near * 0.7);
  }

  private lastSplash = 0;
  splash(near: number): void {
    // A whole pack goes through the river together.
    const now = performance.now();
    if (near < 0.15 || now - this.lastSplash < 350) return;
    this.lastSplash = now;
    this.shot('splash', near * 0.7);
  }

  /** Somebody has driven through a cow. It had time for half a moo. */
  cow(near: number): void {
    this.made('moo', near * 0.9, 0.85 + Math.random() * 0.4, moo);
    this.shot('thump', near, 0.7);
    this.shot('splash', near * 0.9, 0.6 + Math.random() * 0.15);
  }

  /** The fire has popped one of somebody's tyres. */
  pop(near: number): void {
    this.made('bang', near, 0.85 + Math.random() * 0.35, bang);
    this.shot('thump', near * 0.8, 1.2);
  }

  private lastBurn = 0;
  /** Somebody has fallen into the lava. */
  burn(near: number): void {
    const now = performance.now();
    if (near < 0.1 || now - this.lastBurn < 350) return;
    this.lastBurn = now;
    this.shot('burn', near);
  }

  /** The rumble and the crackle of lava. `near` runs from 0 far away to 1 right above it. */
  lava(near: number): void {
    this.loop('lava', near * 0.42, 1, 600 + near * near * 9000, 0.3);
  }

  /** Rain: noise without its lowest and highest notes, with single drops in it. */
  private get shower(): AudioBuffer {
    const ctx = this.ctx!;
    const b = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    let [low, soft, drop] = [0, 0, 0];
    b.getChannelData(0).forEach((_, i, wave) => {
      const noise = Math.random() * 2 - 1;
      soft += (noise - soft) * 0.42;
      low += (soft - low) * 0.04;
      drop = Math.random() < 0.0016 ? 0.5 + Math.random() * 0.5 : drop * 0.992;
      wave[i] = (soft - low) * (0.34 + drop * 0.5);
    });
    return b;
  }
  rain(near: number): void {
    this.loop('rain', near * 0.4, 1, 1200 + near * 7000, 0.4);
  }

  /** The wind of a storm, on top of the one from driving. */
  storm(much: number): void {
    const t = this.ctx?.currentTime ?? 0;
    this.loop('wind#storm', much * (0.2 + 0.09 * Math.sin(t * 0.9) + 0.06 * Math.sin(t * 2.3 + 1)), 0.7 + 0.12 * Math.sin(t * 0.9), 2600, 0.3);
  }

  /** Thunder: a crack that is only heard from near by, and a long low rumble that rolls away in waves. `near` runs from 0 to 1, and `open` is how much of it gets in. */
  thunder(near: number, open: number): void {
    const close = near > 0.6;
    this.made(close ? 'thunder-near' : 'thunder-far', (close ? 0.35 + near * 0.4 : 0.15 + near * 0.5) * open, 0.9 + Math.random() * 0.2, (rate) => thunder(rate, close));
  }

  /** Works out the thunder before a race that has a storm, so that the first one does not hold up the picture. */
  brew(): void {
    for (const close of [true, false]) this.keep(close ? 'thunder-near' : 'thunder-far', (rate) => thunder(rate, close));
  }

  /** The ground shakes: a recording of squelching that plays so slowly that only a deep rumble is left. */
  quake(near: number): void {
    this.loop('squelch#quake', near * 1.5, 0.42, 260 + near * 500, 0.12);
  }

  /** A tree comes down: the trunk snaps, and later the crown hits the ground. */
  timber(near: number, down: boolean): void {
    this.shot('knock', near, down ? 0.32 : 0.5);
    if (!down) this.shot('fence', near, 0.55 + Math.random() * 0.1);
    else this.shot('fence', near * 0.5, 0.3);
  }

  /** Wood or ice breaks. */
  crack(near: number): void {
    this.shot('fence', near, 0.42 + Math.random() * 0.12);
    this.shot('knock', near * 0.8, 0.4);
  }

  /** Big teeth rattle against each other. */
  rattle(near: number): void {
    this.shot('knock', near * 0.45, 1.5 + Math.random() * 0.3);
  }
  /** They snap shut. */
  snap(near: number): void {
    this.shot('knock', near, 0.6);
    this.shot('thump', near * 0.8, 0.75);
  }
  /** A bumper throws somebody off: a deep thump and a high note that belong together. */
  boing(near: number): void {
    this.shot('thump', near, 1.35);
    this.shot('beep', near * 0.55, 1.7);
  }
  /** Tyres dig into popcorn. */
  popcorn(near: number): void {
    this.shot('fence', near * 0.4, 1.9);
  }

  /** One stroke of a steam engine. A faster engine has a brighter one. */
  chuff(near: number, pace: number): void {
    this.made('chuff', near, (0.8 + pace * 0.2) * (0.95 + Math.random() * 0.1), chuff);
  }
  /** The wheels of a long train on its rails. */
  roll(near: number, pace: number): void {
    this.loop('ground-dirt#train', near * 0.5, 0.42 + pace * 0.12, 350 + near * 1500, 0.15);
  }
  /** Its whistle, short or long. */
  whistle(near: number, long = false): void {
    this.made(long ? 'whistle-long' : 'whistle', near, 1, (rate) => whistle(rate, long ? 2.9 : 1.15));
  }
  /** One stroke of the bell at a crossing. Each crossing has its own note. */
  ding(near: number, crossing: number): void {
    this.made('bell', near, crossing ? 0.89 : 1, bell);
  }
  /** The train hits somebody. */
  hit(near: number): void {
    this.lastCrash = performance.now();
    this.shot('crash', near, 0.6);
    this.shot('thump', near, 0.45);
    this.made('bell', near * 0.25, 0.45, bell);
  }
  /** Metal tears, a windscreen breaks, a loose part hits the road, and a rider comes apart. */
  tear(near: number): void {
    this.shot('fence', near * 0.6, 0.7 + Math.random() * 0.2);
  }
  shatter(near: number): void {
    this.made('glass', near * 0.55, 0.9 + Math.random() * 0.2, shards);
  }
  /** A crane warns everybody, lifts a container, and sets it down. */
  siren(near: number): void {
    this.made('siren', near * 0.5, 1, siren);
  }
  hoist(near: number): void {
    this.shot('knock', near * 0.7, 0.55);
    this.made('motors', near * 0.6, 1, motors);
  }
  setDown(near: number): void {
    this.shot('thump', near, 0.42);
    this.shot('crash', near * 0.55, 0.5);
    this.made('bell', near * 0.2, 0.38, bell);
  }
  clang(near: number): void {
    this.shot('knock', near * 0.5, 0.75 + Math.random() * 0.5);
  }
  gore(near: number): void {
    this.shot('splash', near * 0.6, 0.62);
    this.shot('thump', near * 0.5, 0.7);
  }
  /** Everything bends back into place, which takes so many seconds: creaking metal, and a ratchet that gets faster. */
  mend(near: number, seconds: number): void {
    this.made(`mend-${Math.round(seconds)}`, near, 1, (rate) => mending(rate, Math.max(1, Math.round(seconds))));
  }
  /** Somebody scrapes along its side. */
  scrape(near: number): void {
    this.shot('knock', near * 0.7, 1.15);
    this.shot('fence', near * 0.35, 1.4);
  }
  /** Tyres dig into coal. */
  coal(near: number): void {
    this.shot('fence', near * 0.5, 0.95);
    this.shot('thump', near * 0.5, 0.8);
  }

  boost(near: number): void {
    this.shot('boost', near * 0.6);
  }

  /** A rider has left the bike. */
  yell(near: number): void {
    this.shot('yell', near * 0.9, 0.95 + Math.random() * 0.16);
  }

  /** The rider has met the ground. */
  thump(near: number): void {
    this.shot('thump', near * 0.9, 1);
  }

  /** Somebody has caught it. */
  sick(near: number): void {
    this.shot('splash', near * 0.8, 0.55);
    this.shot('yell', near * 0.8, 0.72);
  }

  /** The ring in King of the Hill is ours or theirs now, or it has moved. Ours goes up, theirs goes down, and the move is a deep gong. */
  hill(what: 'ours' | 'theirs' | 'moves'): void {
    if (what === 'moves') {
      this.shot('go', 0.55, 0.62);
      this.shot('thump', 0.7, 0.5);
    } else if (what === 'ours') this.shot('go', 0.5, 1.25);
    else {
      this.shot('beep', 0.5, 0.6);
      this.shot('knock', 0.4, 0.6);
    }
  }

  beep(vol = 0.5): void {
    this.shot('beep', vol, 1);
  }

  go(): void {
    this.shot('go', 0.6, 1);
  }
}
