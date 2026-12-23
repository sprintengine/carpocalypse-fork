import type { VehicleKind } from './sim/vehicle';

/** All the sounds are made in the browser, so there is nothing to download. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engine!: { a: OscillatorNode; b: OscillatorNode; gain: GainNode; filter: BiquadFilterNode };
  private ground!: { gain: GainNode; filter: BiquadFilterNode };
  private noise!: AudioBuffer;
  muted = false;

  constructor() {
    // A hidden tab draws no frames, so the engine note would hang on for ever.
    document.addEventListener('visibilitychange', () => void (document.hidden ? this.ctx?.suspend() : this.ctx?.resume()));
  }

  /** Browsers only allow sound after a tap or a key press. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const a = ctx.createOscillator();
    const b = ctx.createOscillator();
    a.type = 'sawtooth';
    b.type = 'square';
    a.connect(filter);
    b.connect(filter);
    filter.connect(gain).connect(this.master);
    a.start();
    b.start();
    this.engine = { a, b, gain, filter };
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 500;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.master);
    src.start();
    this.ground = { gain: g, filter: f };
  }

  mute(on: boolean): void {
    this.muted = on;
    if (this.ctx) this.master.gain.value = on ? 0 : 0.5;
  }

  drive(kind: VehicleKind, speed: number, throttle: number, grounded: boolean, wet: boolean, on: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = { jeep: 46, buggy: 58, truck: 33, bike: 78 }[kind];
    // Five gears, so that the note climbs and drops.
    const v = Math.abs(speed) / 7.5;
    const gear = Math.min(4, Math.floor(v));
    const rev = 0.75 + (v - gear) * 0.75 + gear * 0.1 + (grounded ? 0 : 0.35 * throttle);
    this.engine.a.frequency.setTargetAtTime(base * rev, t, 0.05);
    this.engine.b.frequency.setTargetAtTime(base * rev * 0.502, t, 0.05);
    this.engine.filter.frequency.setTargetAtTime(260 + rev * 420 + throttle * 700, t, 0.06);
    this.engine.gain.gain.setTargetAtTime(on ? 0.09 + throttle * 0.09 : 0, t, 0.08);
    this.ground.filter.frequency.setTargetAtTime(wet ? 1500 : 420, t, 0.1);
    this.ground.gain.gain.setTargetAtTime(on && grounded ? Math.min(0.25, Math.abs(speed) * (wet ? 0.018 : 0.006)) : 0, t, 0.08);
  }

  private hiss(freq: number, q: number, vol: number, len: number, type: BiquadFilterType): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + len);
  }

  tone(freq: number, len: number, vol = 0.25, to = freq, type: OscillatorType = 'square'): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + len);
  }

  crash(vol: number): void {
    this.hiss(320, 0.8, vol, 0.4, 'lowpass');
    this.hiss(2400, 4, vol * 0.3, 0.16, 'bandpass');
    this.tone(95, 0.22, vol * 0.5, 38, 'sine');
  }

  splash(vol: number): void {
    this.hiss(1300, 0.6, vol, 0.9, 'bandpass');
  }

  /** A rising rush for a boost strip. */
  whoosh(vol: number): void {
    this.hiss(900, 0.7, vol, 1.1, 'bandpass');
    this.tone(150, 0.7, vol * 0.45, 620, 'sawtooth');
  }

  /** A falling whistle for a rider who has left the bike. */
  wheee(vol: number): void {
    this.tone(980, 1.1, vol, 260, 'sine');
  }
}
