import { ArenaHud, arrow } from './arenahud';
import type { Input } from './input';
import type { Actors } from './render/actors';
import { paintAll } from './render/yard';
import { slide as slipping } from './sim/foresee';
import { LAP_HALF, LINE, PADS } from './sim/maps/drift';
import type { Practice } from './sim/practice';
import type { Race } from './sim/race';
import { RALLY_CARS, type RallyCar } from './sim/rallycars';
import { sliding, SLIDES, type Slide, type SlideName } from './sim/slide';
import { PACE, type VehicleKind } from './sim/vehicle';
import { HEFT } from './sim/weight';

type Ride = VehicleKind | RallyCar;
const RIDES: Partial<Record<Ride, string>> = { jeep: 'Jeep', buggy: 'Buggy', truck: 'Truck', tanker: 'Tanker', tempest: 'Tempest', valkyrie: 'Valkyrie', stiletto: 'Stiletto', basilisk: 'Basilisk' };
const NAMES: Record<SlideName, string> = { today: 'Today', street: 'GTA style', dirt: 'Dirt 3 style', sim: 'Dirt Rally style' };
const LETTERS: Record<SlideName, string> = { today: 'KeyZ', street: 'KeyX', dirt: 'KeyV', sim: 'KeyN' };
/** What can be changed: its name, what it does, and the lowest and the highest value. `as` says how the number is shown. */
const DIALS: [key: keyof Slide, name: string, does: string, low: number, high: number, as?: 'angle' | 'rate'][] = [
  ['power', 'Power in a slide', 'How much speed gas keeps up while you slide', 0, 1],
  ['drive', 'Drive out', 'How hard gas pulls the car to where its nose points', 0, 2],
  ['angle', 'Drift angle', 'How far the back comes out with the wheel turned in', 0.2, 1.1, 'angle'],
  ['stay', 'Holds on gas alone', 'How much of that angle stays with the wheel straight', 0, 1],
  ['hold', 'Drift help', 'How much the car helps to hold the angle. At 0 you balance it alone', 0, 5, 'rate'],
  ['flick', 'Handbrake', 'How hard it throws the back round', 0, 9, 'rate'],
  ['kick', 'Gas breaks loose', 'How easily gas in a bend starts a slide', 0, 0.6],
  ['lift', 'Lifting breaks loose', 'How easily letting go of the gas in a bend starts a slide', 0, 0.6],
  ['bite', 'Front grip', 'How sharply the nose turns in', 0.7, 1.6],
  ['grip', 'Tyre grip', 'How well all four tyres hold', 0.6, 1.5],
  ['hand', 'Steering speed', 'How quickly the front wheels turn', 0.5, 2.5],
  ['pays', 'Boost for drifting', 'How much of your boost a second of drifting fills', 0, 0.4],
];
const KEEP = 'driftyard';

/** What the player has picked. It outlasts a change of car, and this device keeps it. */
const picked: { slide: SlideName; ground: string; own: Record<SlideName, Slide>; open: boolean } = {
  slide: 'dirt', ground: 'gravel', own: { today: { ...SLIDES.today }, street: { ...SLIDES.street }, dirt: { ...SLIDES.dirt }, sim: { ...SLIDES.sim } }, open: !matchMedia('(pointer: coarse)').matches,
};
try {
  const was = JSON.parse(localStorage.getItem(KEEP) ?? '{}') as Partial<typeof picked>;
  if (was.slide && was.slide in NAMES) picked.slide = was.slide;
  if (was.ground && was.ground in PADS) picked.ground = was.ground;
  for (const name of Object.keys(NAMES) as SlideName[]) for (const [key, , , low, high] of DIALS) {
    const v = was.own?.[name]?.[key];
    if (typeof v === 'number' && v >= low && v <= high) picked.own[name][key] = v;
  }
} catch { /* Whatever was there is not ours. */ }
const save = (): void => {
  try {
    localStorage.setItem(KEEP, JSON.stringify(picked));
  } catch { /* It only lasts until the page closes then. */ }
};

/** Everything over the picture in the drift yard: the cars, the ground, how a car slides, and every number of that. */
export class DriftHud extends ArenaHud {
  private readonly game: Practice;
  private readonly bar = document.createElement('div');
  private readonly says = document.createElement('p');
  private readonly best = document.createElement('p');
  private readonly panel = document.createElement('section');
  private readonly keys = new Map<string, HTMLButtonElement>();
  private readonly redraw: (() => void)[] = [];
  /** The slide that is on: how long, how far, how deep, and how much boost it has earned. */
  private run = { seconds: 0, metres: 0, deepest: 0, earned: 0, still: 0 };

  constructor(race: Race, private readonly actors: Actors, swap: (kind: VehicleKind, car?: RallyCar) => void, private readonly restart: () => void) {
    super(race, 0, () => '', 'yard', []);
    this.game = race.practice!;
    this.game.free = false;
    const { vehicle } = this.game.me;
    vehicle.pro = true;
    vehicle.weight = HEFT;
    this.bar.id = 'yard';
    this.bar.classList.add('drift');
    const mine: Ride = vehicle.car ?? vehicle.kind;
    this.row((Object.keys(RIDES) as Ride[]).map((k, i) => [`Digit${i + 1}`, RIDES[k]!, () => {
      if (k === mine) return;
      const car = RALLY_CARS.find((c) => c === k);
      car ? swap('buggy', car) : swap(k as VehicleKind);
    }, () => k === mine]));
    this.row(Object.keys(PADS).map((g, i) => [['KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'KeyL'][i], PADS[g].name, () => this.lay(g), () => picked.ground === g]));
    this.row([
      ...(Object.keys(NAMES) as SlideName[]).map((n): [string, string, () => void, () => boolean] => [LETTERS[n], NAMES[n], () => this.choose(n), () => picked.slide === n]),
      ['KeyB', 'Settings', () => ((picked.open = !picked.open), this.show()), () => picked.open],
      ['Backspace', 'Back to the start', () => this.restart(), () => false],
    ]);
    this.bar.append(this.says, this.best, this.panel);
    this.dials();
    document.body.append(this.bar);
    addEventListener('keydown', this.press);
    this.lay(picked.ground);
    this.choose(picked.slide);
  }

  private row(buttons: [code: string, name: string, run: () => void, on: () => boolean][]): void {
    const div = document.createElement('div');
    for (const [code, name, run, on] of buttons) {
      const b = document.createElement('button');
      const small = document.createElement('kbd');
      small.textContent = code === 'Backspace' ? '⌫' : code.replace(/Digit|Key/, '');
      b.append(small, name);
      // Otherwise the handbrake key would press it again.
      b.addEventListener('click', () => (b.blur(), run()));
      this.keys.set(code, b);
      this.redraw.push(() => (b.ariaPressed = String(on())));
      div.append(b);
    }
    this.bar.append(div);
  }

  private dials(): void {
    const rows = document.createElement('div');
    rows.className = 'dials';
    for (const [key, name, does, low, high, as] of DIALS) {
      const label = document.createElement('label');
      const [head, value, small, range] = [document.createElement('b'), document.createElement('output'), document.createElement('small'), document.createElement('input')];
      Object.assign(range, { type: 'range', min: String(low), max: String(high), step: '0.01', id: `dial-${key}` });
      [head.textContent, small.textContent] = [name, does];
      const read = (): void => {
        const v = picked.own[picked.slide][key];
        range.value = String(v);
        value.textContent = as === 'angle' ? `${Math.round(v * 57.3)}°` : as === 'rate' ? v.toFixed(1) : `${Math.round(v * 100)}%`;
      };
      range.addEventListener('input', () => {
        picked.own[picked.slide][key] = Number(range.value);
        this.show();
        save();
      });
      // The arrow keys drive, so the slider lets go of them again.
      range.addEventListener('change', () => range.blur());
      this.redraw.push(read);
      label.append(head, value, range, small);
      rows.append(label);
    }
    const foot = document.createElement('div');
    const [reset, copy] = [document.createElement('button'), document.createElement('button')];
    [reset.textContent, copy.textContent] = ['Reset', 'Copy settings'];
    reset.addEventListener('click', () => {
      reset.blur();
      picked.own[picked.slide] = { ...SLIDES[picked.slide] };
      this.choose(picked.slide);
    });
    copy.addEventListener('click', () => {
      copy.blur();
      const text = `${NAMES[picked.slide]}: ${DIALS.map(([key]) => `${key} ${+picked.own[picked.slide][key].toFixed(2)}`).join(', ')}`;
      const said = (words: string): void => {
        copy.textContent = words;
        setTimeout(() => (copy.textContent = 'Copy settings'), 1800);
      };
      navigator.clipboard.writeText(text).then(() => said('Copied'), () => {
        this.best.textContent = text;
        said('See above');
      });
    });
    const changed = (): boolean => DIALS.some(([key]) => picked.own[picked.slide][key] !== SLIDES[picked.slide][key]);
    this.redraw.push(() => (reset.disabled = !changed()));
    foot.append(reset, copy);
    this.panel.append(rows, foot);
  }

  private show(): void {
    for (const draw of this.redraw) draw();
    this.panel.hidden = !picked.open;
  }

  private choose(name: SlideName): void {
    picked.slide = name;
    this.game.me.vehicle.slide = picked.own[name];
    this.show();
    save();
  }

  private lay(ground: string): void {
    picked.ground = this.race.track.everywhere = ground;
    paintAll(PADS[ground].colour);
    this.show();
    save();
  }

  private readonly press = (e: KeyboardEvent): void => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.body.classList.contains('settings')) return;
    this.keys.get(e.code)?.click();
  };

  steer(_dt: number, _input: Input): void {}
  reset(): void {}

  override dispose(): void {
    super.dispose();
    removeEventListener('keydown', this.press);
    this.bar.remove();
  }

  get result(): string {
    return '';
  }
  results(): void {}

  map(pen: CanvasRenderingContext2D): void {
    const { x, y } = this.land(pen);
    pen.beginPath();
    for (const p of LINE) pen.lineTo(x(p), y(p));
    pen.closePath();
    pen.strokeStyle = 'rgb(255 255 255 / .8)';
    pen.lineWidth = Math.abs(x({ x: LAP_HALF * 2, z: 0 }) - x({ x: 0, z: 0 }));
    pen.stroke();
    const { vehicle } = this.game.me;
    arrow(pen, x(vehicle.pos), y(vehicle.pos), vehicle.fwd, true, '#fff');
  }

  draw(): void {
    const { game, actors, race, run } = this;
    race.racers.forEach((r, i) => {
      const { model, under } = actors.list[i];
      if (game.out(r)) model.root.visible = under.visible = false;
      else model.root.visible = true;
    });
    const v = game.me.vehicle;
    const pos = v.pos;
    const pace = Math.hypot(v.body.linvel().x, v.body.linvel().z);
    const text = `${PADS[picked.ground].name} · grip ${race.track.tyresAt(pos.x, pos.y, pos.z).grip.toFixed(2)} · slide ${Math.round(slipping(v))}° · ${Math.round(pace * 3.6 * PACE)} km/h`;
    if (this.says.textContent !== text) this.says.textContent = text;
    const dt = Math.max(0, race.time - this.at);
    this.at = race.time;
    const deep = Math.abs(v.askew) * 57.3;
    if (v.grounded >= 2 && sliding(v.askew, pace) > 0.5) {
      if (run.still > 0.6) Object.assign(run, { seconds: 0, metres: 0, deepest: 0, earned: 0 });
      run.still = 0;
      run.seconds += dt;
      run.metres += pace * dt;
      run.deepest = Math.max(run.deepest, deep);
    } else run.still += dt;
    run.earned += game.me.drifted;
    game.me.drifted = 0;
    if (run.seconds < 0.4) return;
    const drove = `Drift ${run.seconds.toFixed(1)} s · ${Math.round(run.metres)} m · up to ${Math.round(run.deepest)}°${run.earned > 0.005 ? ` · boost +${Math.round(run.earned * 100)}%` : ''}`;
    if (this.best.textContent !== drove) this.best.textContent = drove;
  }
  private at = 0;
}
