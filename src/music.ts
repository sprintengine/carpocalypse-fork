import type { Screen } from './menu';
import type { MapId } from './sim/maps';

const files = import.meta.glob<string>('./music/*.mp3', { eager: true, query: '?url', import: 'default' });

/** Every track, and the seconds between which it goes round. Anything before `from` is heard only once. */
const TRACKS = {
  'sinister-slide': { from: 0.3, to: 257.26 },
  'dune-drifter': { from: 5.165, to: 117.8069 },
  'dusty-recklessness': { from: 13.425, to: 90.226 },
  'pressurized-frame': { from: 0.3, to: 142.38 },
  'chugging-syncopated-riffs': { from: 0.3, to: 122.9 },
  'glitch-avalanche': { from: 14.437, to: 127.892 },
  'glitch-avalanche-2': { from: 14.441, to: 170.442 },
  // These two speed up all the way, so they go round only from the end to the start.
  'frantic-descent': { from: 0.3, to: 145.26 },
  'frantic-descent-two': { from: 0.3, to: 143.7 },
  'digital-necrosis': { from: 0.3, to: 183.26 },
  'neon-dystopia': { from: 14.878, to: 88.481 },
  'neon-inferno': { from: 15.204, to: 131.775 },
} satisfies Record<string, { from: number; to: number }>;
export type Track = keyof typeof TRACKS;

/**
 * What to race to on each map. The first race starts anywhere in the list. After that every race plays the next track, and
 * so does a race that outlasts one. Races with friends pick theirs by chance. Every map has to have a line here.
 */
export const RACES = {
  canyon: ['dusty-recklessness', 'pressurized-frame', 'chugging-syncopated-riffs', 'neon-dystopia', 'neon-inferno'],
  runaway: ['pressurized-frame', 'chugging-syncopated-riffs', 'dusty-recklessness', 'neon-dystopia', 'neon-inferno'],
  snowpark: ['glitch-avalanche', 'frantic-descent', 'glitch-avalanche-2', 'frantic-descent-two', 'neon-dystopia', 'neon-inferno'],
  cauldron: ['digital-necrosis', 'chugging-syncopated-riffs', 'neon-dystopia', 'neon-inferno'],
  jungle: ['chugging-syncopated-riffs', 'dusty-recklessness', 'pressurized-frame', 'neon-dystopia', 'neon-inferno'],
  stormcoast: ['frantic-descent', 'digital-necrosis', 'pressurized-frame', 'neon-dystopia', 'neon-inferno'],
  carnival: ['glitch-avalanche-2', 'sinister-slide', 'frantic-descent-two', 'neon-dystopia', 'neon-inferno'],
  frost: ['glitch-avalanche', 'frantic-descent', 'neon-dystopia', 'neon-inferno'],
  gulch: ['chugging-syncopated-riffs', 'dusty-recklessness', 'pressurized-frame', 'neon-dystopia', 'neon-inferno'],
  dunes: ['dusty-recklessness', 'chugging-syncopated-riffs', 'neon-dystopia', 'neon-inferno'],
  harbour: ['digital-necrosis', 'glitch-avalanche-2', 'pressurized-frame', 'neon-dystopia', 'neon-inferno'],
  scrapyard: ['pressurized-frame', 'digital-necrosis', 'chugging-syncopated-riffs', 'neon-dystopia', 'neon-inferno'],
  ember: ['digital-necrosis', 'pressurized-frame', 'neon-dystopia', 'neon-inferno'],
  killardloop: ['dusty-recklessness', 'pressurized-frame', 'chugging-syncopated-riffs', 'neon-inferno', 'neon-dystopia'],
  killard: ['chugging-syncopated-riffs', 'dusty-recklessness', 'neon-dystopia', 'pressurized-frame', 'neon-inferno'],
  turini: ['frantic-descent-two', 'sinister-slide', 'pressurized-frame', 'neon-dystopia', 'neon-inferno'],
  vargasen: ['glitch-avalanche', 'frantic-descent', 'glitch-avalanche-2', 'neon-dystopia', 'neon-inferno'],
  dunesea: ['dusty-recklessness', 'pressurized-frame', 'chugging-syncopated-riffs', 'neon-dystopia', 'neon-inferno'],
  // The test yard is quiet, so that people hear the tyres and the engine.
  yard: [],
  drift: [],
} satisfies Record<MapId, Track[]>;

export type Scene = Screen | 'race' | 'results';
/** A track that also belongs to the next screen plays on without a break. */
const SCREENS: Record<Exclude<Scene, 'race'>, Track[]> = { home: ['sinister-slide'], pick: ['dune-drifter'], plan: ['dune-drifter'], season: ['dune-drifter'], records: ['sinister-slide'], garage: ['dune-drifter'], room: ['dune-drifter'], results: ['sinister-slide'] };

/** How long before a track runs out the next one is fetched, in seconds. */
const EARLY = 12;
/** Seconds for one track to give way to another. */
const FADE = 0.8;

/** The files are cut so that the music is the same at both ends of the loop. This hides what the compression changed. */
function join(b: AudioBuffer, { from, to }: { from: number; to: number }): void {
  const n = Math.round(b.sampleRate * 0.02);
  const [start, end] = [from, to].map((t) => Math.round(t * b.sampleRate) - n);
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < n; i++) d[end + i] += (d[start + i] - d[end + i]) * (i / n);
  }
}

/** `ends` is when the track reaches the end of its loop, on the clock of the sound. */
interface Playing { name: Track; src: AudioBufferSourceNode; gain: GainNode; ends: number }

/** Plays one track at a time. Only that one is kept unpacked, because a few minutes of music take tens of megabytes. */
export class Music {
  private scene: Scene | null = null;
  private wanted: Track | null = null;
  private now: Playing | null = null;
  /** The track that follows in a long race, once it is ready. */
  private next: { name: Track; buffer: AudioBuffer | null } | null = null;
  private out: GainNode | null = null;
  /** The race with friends that is on, because the next one can follow on it without a screen in between. */
  private seed: number | null = null;
  /** What the latest race played last. */
  private raced: Track | null = null;

  /** Call this once the browser allows sound. */
  start(out: GainNode): void {
    this.out = out;
    void this.load();
  }

  /**
   * Says where the player is, and what this map has to race to. Call it in every frame. Friends have the same `seed` in a
   * race, so they all hear the same song, which matters when they sit in one room.
   */
  play(scene: Scene, map: Track[], seed: number | null = null): void {
    const another = scene === 'race' && seed !== null && seed !== this.seed;
    if (scene === this.scene && !another) {
      if (scene === 'race' && map.length > 1) this.follow(map);
      return;
    }
    this.scene = scene;
    if (scene === 'race') this.seed = seed;
    this.next = null;
    if (scene === 'race') this.wanted = this.raced = seed === null ? this.after(map) : (map[seed % map.length] ?? null);
    else if (!this.wanted || !SCREENS[scene].includes(this.wanted)) this.wanted = SCREENS[scene][0] ?? null;
    void this.load();
  }

  private after(map: Track[]): Track | null {
    const i = this.raced ? map.indexOf(this.raced) : -1;
    return map[i < 0 ? Math.floor(Math.random() * map.length) : (i + 1) % map.length] ?? null;
  }

  /** Brings in the next track on the beat where the one before it would go round. */
  private follow(map: Track[]): void {
    const { now, out } = this;
    if (!now || !out || now.name !== this.wanted) return;
    const left = now.ends - out.context.currentTime;
    if (left > EARLY) return;
    if (!this.next) {
      const next = (this.next = { name: this.after(map)!, buffer: null as AudioBuffer | null });
      void this.fetch(next.name).then((b) => (next.buffer = b));
    } else if (left < 0) {
      // It was not ready in time, so the old track has gone round and gets another turn.
      now.ends += TRACKS[now.name].to - TRACKS[now.name].from;
      if (!this.next.buffer) this.next = null;
    } else if (left < 1 && this.next.buffer) {
      this.wanted = this.raced = this.next.name;
      this.begin(this.next.name, this.next.buffer, now.ends);
      this.next = null;
    }
  }

  private async fetch(name: Track): Promise<AudioBuffer | null> {
    try {
      const r = await fetch(files[`./music/${name}.mp3`]);
      if (!r.ok) return null;
      // The files have nothing above 16 kHz worth hearing, so this rate keeps the sound and saves a third of the memory.
      const buffer = await new OfflineAudioContext(2, 1, 32000).decodeAudioData(await r.arrayBuffer());
      join(buffer, TRACKS[name]);
      return buffer;
    } catch {
      return null;
    }
  }

  /** The old track plays until the new one is ready. */
  private async load(): Promise<void> {
    const { out, wanted: name } = this;
    if (!out) return;
    if (this.now?.name === name) return;
    if (!name) return this.stop(out.context.currentTime);
    const buffer = await this.fetch(name);
    // The player may have moved on while it was loading.
    if (buffer && this.wanted === name && this.now?.name !== name) this.begin(name, buffer, out.context.currentTime);
  }

  private begin(name: Track, buffer: AudioBuffer, at: number): void {
    const out = this.out!;
    this.stop(at);
    const src = out.context.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = TRACKS[name].from;
    src.loopEnd = TRACKS[name].to;
    const gain = out.context.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, at, FADE / 3);
    src.connect(gain).connect(out);
    src.start(at);
    this.now = { name, src, gain, ends: at + TRACKS[name].to };
  }

  private stop(at: number): void {
    if (!this.now) return;
    const { src, gain } = this.now;
    gain.gain.setTargetAtTime(0, at, FADE / 3);
    src.stop(at + FADE * 2);
    this.now = null;
  }
}
