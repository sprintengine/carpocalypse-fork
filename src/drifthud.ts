import { ArenaHud, arrow } from './arenahud';
import type { Input } from './input';
import type { Actors } from './render/actors';
import { paintAll } from './render/yard';
import { slide as slipping } from './sim/foresee';
import { LAP_HALF, LINE, LIVE, PAD, PADS, STRETCHES } from './sim/maps/drift';
import type { Practice } from './sim/practice';
import type { Race } from './sim/race';
import { RALLY_RIDDEN, THROWN_RIDDEN, realOf, RIDDEN, SETUPS, weightOf, type Manner, type Real, type Setup } from './sim/real';
import { RALLY_CARS, type RallyCar } from './sim/rallycars';
import { sliding, SLIDES, type Slide } from './sim/slide';
import { SURFACES, type Hold, type SurfaceName } from './sim/surfaces';
import { PACE, type VehicleKind } from './sim/vehicle';

type Ride = VehicleKind | RallyCar;
type Mode = Manner | 'street';
const RIDES: Partial<Record<Ride, string>> = { jeep: 'Jeep', buggy: 'Buggy', truck: 'Truck', tanker: 'Tanker', bike: 'Bike', tempest: 'Tempest', valkyrie: 'Valkyrie', stiletto: 'Stiletto', basilisk: 'Basilisk' };
const NAMES: Record<Mode, string> = { real: 'Real physics', rally: 'Dirt Rally style', street: 'GTA style' };
const LETTERS: Record<Mode, string> = { real: 'KeyG', rally: 'KeyV', street: 'KeyX' };
/** The ways that all vehicles can be set up in the rally style, and what each one is like. */
const SET: Record<Setup, [code: string, name: string]> = { balanced: ['KeyZ', 'Balanced'], loose: ['KeyH', 'Loose'], grippy: ['KeyN', 'More grip'], power: ['KeyM', 'Big engines'], handbrake: ['Digit0', 'Handbrake drift'] };
/** What can be changed: its name, what it does, and the lowest and the highest value. `as` says how the number is shown. */
const DIALS: [key: Exclude<keyof Slide, 'thrown'>, name: string, does: string, low: number, high: number, as?: 'angle' | 'rate'][] = [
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
/** The same for a real car. */
const PARTS: [key: keyof Real, name: string, does: string, low: number, high: number, as: 'angle' | 'share' | 'times' | string][] = [
  ['hp', 'Engine', 'How much power it has', 50, 4000, ' hp'],
  ['kg', 'Weight', 'How much the engine has to move', 150, 5000, ' kg'],
  ['top', 'Top speed', 'Where the air pushes back as hard as the engine', 100, 320, ' km/h'],
  ['brake', 'Brakes', 'How hard they stop the car, as far as the tyres hold', 6, 30, ' m/s²'],
  ['front', 'Power to the front wheels', 'At 0 only the back wheels pull', 0, 1, 'share'],
  ['traction', 'Traction control', 'How much it cuts the gas when wheels spin. At 0 they spin freely', 0, 1, 'share'],
  ['launch', 'Take-off', 'How much of the engine gets the car away from a stand. The rest spins the wheels', 0.15, 1, 'share'],
  ['grip', 'Tyre grip', 'How well the tyres hold. The surface then takes its share away', 0.6, 3.5, 'times'],
  ['keep', 'Grip while sliding', 'How much of it a sliding or spinning tyre keeps', 0.4, 1, 'share'],
  ['peak', 'Tyre give', 'How far a tyre slips before it lets go', 0.5, 2, 'times'],
  ['lock', 'Steering angle', 'How far the front wheels turn', 0.3, 0.7, 'angle'],
  ['hand', 'Steering speed', 'How quickly the front wheels turn', 1.5, 8, 'times'],
  ['counter', 'Steers into a slide', 'How much the front wheels turn against a slide by themselves', 0, 1.2, 'share'],
  ['calm', 'Stability control', 'How much the car holds back a spin', 0, 2.5, 'share'],
  ['stiff', 'Suspension', 'How hard the springs are', 0.5, 2.5, 'times'],
  ['high', 'Height of the weight', 'The higher, the more it leans, dives and shifts its weight', 0.1, 0.8, 'share'],
  ['inertia', 'Slow to turn', 'How hard it is to swing the car round', 0.6, 2.5, 'times'],
];
type Slick = SurfaceName;
/** What they are before the player changes them. */
const TRIED = Object.fromEntries(Object.entries(SURFACES).map(([k, v]) => [k, { ...v }])) as Record<Slick, Hold>;
const SLICKS = Object.keys(LIVE) as Slick[];
/** What can be changed about the surfaces. */
const GROUNDS: [ground: Slick, key: keyof Hold, name: string, does: string, low: number, high: number, as: 'share' | ' m/s²'][] = [
  ...SLICKS.map((g): [Slick, 'grip', string, string, number, number, 'share'] => [g, 'grip', PADS[g]?.name ?? 'Grass', '', 0.2, 1.4, 'share']),
  ['mud', 'drag', 'Mud: drag', 'How hard it holds the wheels back', 0, 4, ' m/s²'],
  ['mud', 'peak', 'Mud: how late the tyres bite', 'The higher, the later the car answers, and the softer it slides', 0.1, 0.5, 'share'],
  ['ice', 'peak', 'Ice: how gently the tyres let go', 'The lower, the more suddenly it slides away', 0.08, 0.4, 'share'],
  ['ice', 'keep', 'Ice: grip while sliding', 'How much of it a tyre keeps once it slides or spins', 0.5, 1, 'share'],
  ['ice', 'help', 'Ice: traction control', 'How much it cuts the gas when wheels spin', 0, 1, 'share'],
];
/** What can be changed about the handbrake drift. `bite` is before the throw, and the rest is after it. */
type Throw = 'bite' | 'flick' | 'angle' | 'power';
const THROWS: [key: Throw, name: string, does: string, low: number, high: number, as: 'share' | 'rate' | 'angle'][] = [
  ['bite', 'Front grip in bends', 'Lower means more understeer: the nose runs wider until you tap the handbrake', 0.7, 1.1, 'share'],
  ['flick', 'Handbrake throw', 'How hard a tap with the gas on flings the back out', 0, 14, 'rate'],
  ['angle', 'Drift angle', 'How far out the gas then holds it', 0.25, 1, 'angle'],
  ['power', 'Power in the drift', 'How much speed the gas keeps up while you slide', 0, 1, 'share'],
];
const thrownAs = (): Record<Throw, number> => {
  const { bite, thrown } = SLIDES.handbrake;
  return { bite, flick: thrown!.flick, angle: thrown!.angle, power: thrown!.power };
};
const groundsOf = (from: Record<Slick, Hold>): Record<Slick, Hold> => Object.fromEntries(SLICKS.map((g) => [g, { ...from[g] }])) as Record<Slick, Hold>;
/** What of that a bike has. The rider does the rest. */
const BIKED: (keyof Real)[] = ['hp', 'kg', 'top', 'traction', 'launch', 'grip', 'keep', 'peak', 'stiff'];
const KEEP = 'driftyard9';
/** Goes up when the numbers of the vehicles change, so that nobody keeps the old ones. */
const CARS_AS = 6;

/** What the player has picked. It outlasts a change of car, and this device keeps it. */
const picked: { slide: Mode; setup: Setup; ground: string; own: Slide; cars: Record<string, Real>; open: boolean; as: number; grounds: Record<Slick, Hold>; throws: Record<Throw, number>; met: boolean } = {
  slide: 'rally', setup: 'handbrake', cars: {}, ground: 'mixed', grounds: groundsOf(TRIED), own: { ...SLIDES.street }, open: !matchMedia('(pointer: coarse)').matches, as: CARS_AS, throws: thrownAs(), met: true,
};
try {
  const was = JSON.parse(localStorage.getItem(KEEP) ?? '{}') as Partial<typeof picked>;
  // Everybody meets the handbrake drift once, whatever they had before.
  if (was.met) {
    if (was.slide && was.slide in NAMES) picked.slide = was.slide;
    if (was.setup && was.setup in SETUPS) picked.setup = was.setup;
  }
  for (const car of Object.keys(RIDES)) for (const mode of ['real', ...(Object.keys(SETUPS) as Setup[])] as const) {
    const [kept, mine] = [was.cars?.[`${car} ${mode}`], mode === 'real' ? realOf(car as 'jeep') : realOf(car as 'jeep', 'rally', mode)];
    if (!kept || was.as !== CARS_AS) continue;
    for (const [key, , , low, high] of PARTS) if (typeof kept[key] === 'number' && kept[key] >= low && kept[key] <= high) mine[key] = kept[key];
    picked.cars[`${car} ${mode}`] = mine;
  }
  for (const [key, , , low, high] of DIALS) {
    const v = was.own?.[key];
    if (typeof v === 'number' && v >= low && v <= high) picked.own[key] = v;
  }
  for (const [key, , , low, high] of THROWS) {
    const v = was.throws?.[key];
    if (typeof v === 'number' && v >= low && v <= high) picked.throws[key] = v;
  }
  for (const [ground, key, , , low, high] of GROUNDS) {
    const v = was.grounds?.[ground]?.[key];
    if (typeof v === 'number' && v >= low && v <= high) picked.grounds[ground][key] = v;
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
  private readonly riding: Ride;
  /** GTA style is a real car as well, with help on top of it. */
  private get manner(): Manner {
    return picked.slide === 'rally' ? 'rally' : 'real';
  }
  /** Only a tap on the handbrake throws the back out. */
  private get throwing(): boolean {
    return picked.slide === 'rally' && picked.setup === 'handbrake';
  }
  /** This car by its parts, as it was and as the player has it. */
  private get first(): Real {
    return realOf(this.riding as 'jeep', this.manner, picked.setup);
  }
  private get car(): Real {
    return (picked.cars[`${this.riding} ${this.manner === 'rally' ? picked.setup : 'real'}`] ??= this.first);
  }
  /** The slide that is on: how long, how far, how deep, and how much boost it has earned. */
  private run = { seconds: 0, metres: 0, deepest: 0, earned: 0, still: 0 };

  constructor(race: Race, private readonly actors: Actors, swap: (kind: VehicleKind, car?: RallyCar) => void, private readonly restart: () => void) {
    super(race, 0, () => '', 'yard', []);
    this.game = race.practice!;
    this.game.free = false;
    const { vehicle } = this.game.me;
    vehicle.pro = vehicle.kind !== 'bike';
    vehicle.racing = true;
    if (vehicle.kind === 'bike' && picked.slide === 'street') picked.slide = 'rally';
    this.bar.id = 'yard';
    this.bar.classList.add('drift');
    const mine: Ride = vehicle.car ?? vehicle.kind;
    this.riding = mine;
    this.row((Object.keys(RIDES) as Ride[]).map((k, i) => [`Digit${i + 1}`, RIDES[k]!, () => {
      if (k === mine) return;
      const car = RALLY_CARS.find((c) => c === k);
      car ? swap('buggy', car) : swap(k as VehicleKind);
    }, () => k === mine]));
    this.row(['mixed', ...Object.keys(PADS)].map((g, i) => [['KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'KeyJ', 'KeyK', 'KeyL'][i], g === 'mixed' ? 'All surfaces' : PADS[g].name, () => this.lay(g), () => picked.ground === g]));
    this.row([
      ...(Object.keys(NAMES) as Mode[]).map((n): [string, string, () => void, () => boolean] => [LETTERS[n], NAMES[n], () => (mine !== 'bike' || n !== 'street') && this.choose(n), () => picked.slide === n]),
      ['KeyB', 'Settings', () => ((picked.open = !picked.open), this.show()), () => picked.open],
      ['Backspace', 'Back to the start', () => this.restart(), () => false],
    ]);
    this.row((Object.keys(SET) as Setup[]).map((n) => [SET[n][0], SET[n][1], () => {
      picked.setup = n;
      this.choose('rally');
    }, () => picked.slide === 'rally' && picked.setup === n]));
    this.bar.append(this.says, this.best, this.panel);
    this.dials(mine);
    document.body.append(this.bar);
    addEventListener('keydown', this.press);
    this.relay();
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

  /** One slider. `read` and `write` are where its number is kept. */
  private dial([key, name, does, low, high]: readonly [string, string, string, number, number, ...unknown[]], said: (v: number) => string, read: () => number, write: (v: number) => void): HTMLElement {
    const label = document.createElement('label');
    const [head, value, small, range] = [document.createElement('b'), document.createElement('output'), document.createElement('small'), document.createElement('input')];
    Object.assign(range, { type: 'range', min: String(low), max: String(high), step: high > 50 ? '5' : '0.01', id: `dial-${key}` });
    [head.textContent, small.textContent] = [name, does];
    range.addEventListener('input', () => {
      write(Number(range.value));
      this.apply();
      this.show();
      save();
    });
    // The arrow keys drive, so the slider lets go of them again.
    range.addEventListener('change', () => range.blur());
    this.redraw.push(() => {
      range.value = String(read());
      value.textContent = said(read());
    });
    label.append(head, value, range, ...(does ? [small] : []));
    return label;
  }

  private dials(mine: Ride): void {
    const [parts, rows] = [document.createElement('div'), document.createElement('div')];
    parts.className = rows.className = 'dials';
    const angle = (v: number): string => `${Math.round(v * 57.3)}°`;
    const share = (v: number): string => `${Math.round(v * 100)}%`;
    parts.append(...PARTS.filter(([key]) => mine !== 'bike' || BIKED.includes(key)).map((d) => this.dial([`real-${d[0]}`, d[1], d[2], d[3], d[4]], (v) => (d[5] === 'angle' ? angle(v) : d[5] === 'share' ? share(v) : d[5] === 'times' ? v.toFixed(2) : `${Math.round(v)}${d[5]}`), () => this.car[d[0]], (v) => (this.car[d[0]] = v))));
    rows.append(...DIALS.map((d) => this.dial(d, (v) => (d[5] === 'angle' ? angle(v) : d[5] === 'rate' ? v.toFixed(1) : share(v)), () => picked.own[d[0]], (v) => (picked.own[d[0]] = v))));
    const throws = document.createElement('div');
    throws.className = 'dials';
    throws.append(...THROWS.map(([key, name, does, low, high, as]) => this.dial([`throw-${key}`, name, does, low, high], (v) => (as === 'angle' ? angle(v) : as === 'rate' ? v.toFixed(1) : share(v)), () => picked.throws[key], (v) => (picked.throws[key] = v))));
    this.redraw.push(() => {
      throws.hidden = !this.throwing || mine === 'bike';
      parts.hidden = picked.slide === 'street';
      rows.hidden = !parts.hidden || mine === 'bike';
    });
    const lands = document.createElement('div');
    lands.className = 'dials';
    lands.append(...GROUNDS.map(([ground, key, name, does, low, high, as]) => this.dial([`${ground}-${key}`, name, does, low, high], (v) => (as === 'share' ? share(v) : v.toFixed(1) + as), () => picked.grounds[ground][key], (v) => {
      picked.grounds[ground][key] = v;
      this.relay();
    })));
    const title = document.createElement('b');
    title.textContent = 'Grip, compared with a dry road';
    const sets = document.createElement('div');
    for (const [name, from] of [['New grip', TRIED], ['Before', LIVE]] as const) {
      const b = document.createElement('button');
      b.textContent = name;
      b.addEventListener('click', () => {
        b.blur();
        picked.grounds = groundsOf(from);
        this.relay();
        this.show();
        save();
      });
      this.redraw.push(() => (b.ariaPressed = String(GROUNDS.every(([ground, key]) => Math.abs(picked.grounds[ground][key] - from[ground][key]) < 0.001))));
      sets.append(b);
    }
    const foot = document.createElement('div');
    const [reset, copy] = [document.createElement('button'), document.createElement('button')];
    [reset.textContent, copy.textContent] = ['Reset', 'Copy settings'];
    reset.addEventListener('click', () => {
      reset.blur();
      if (picked.slide === 'street') picked.own = { ...SLIDES.street };
      else Object.assign(this.car, this.first);
      if (this.throwing) picked.throws = thrownAs();
      this.choose(picked.slide);
    });
    copy.addEventListener('click', () => {
      copy.blur();
      const all = Object.entries(picked.slide === 'street' ? picked.own : this.car);
      const text = `${NAMES[picked.slide]}${picked.slide === 'rally' ? ` ${SET[picked.setup][1]}` : ''}, ${RIDES[mine]}: ${all.map(([key, v]) => `${key} ${+v.toFixed(2)}`).join(', ')}. ${this.throwing ? `${THROWS.map(([key, name]) => `${name} ${+picked.throws[key].toFixed(2)}`).join(', ')}. ` : ''}${GROUNDS.map(([ground, key, name, , , , as]) => `${name}${key === 'grip' ? ': grip' : ''} ${+(picked.grounds[ground][key] * (as === 'share' ? 100 : 1)).toFixed(1)}${as === 'share' ? '%' : as}`).join(', ')}`;
      const said = (words: string): void => {
        copy.textContent = words;
        setTimeout(() => (copy.textContent = 'Copy settings'), 1800);
      };
      navigator.clipboard.writeText(text).then(() => said('Copied'), () => {
        this.best.textContent = text;
        said('See above');
      });
    });
    const changed = (): boolean => {
      const { slide } = picked;
      const first = this.first;
      return slide === 'street' ? DIALS.some(([key]) => picked.own[key] !== SLIDES.street[key]) : PARTS.some(([key]) => this.car[key] !== first[key]) || (this.throwing && THROWS.some(([key]) => picked.throws[key] !== thrownAs()[key]));
    };
    this.redraw.push(() => (reset.disabled = !changed()));
    foot.append(reset, copy);
    this.panel.append(throws, title, sets, lands, parts, rows, foot);
  }

  private show(): void {
    for (const draw of this.redraw) draw();
    this.panel.hidden = !picked.open;
  }

  /** Gives the car what has been picked. */
  private apply(): void {
    const { vehicle } = this.game.me;
    const { slide } = picked;
    const bike = this.riding === 'bike';
    vehicle.real = this.car;
    vehicle.ride = bike ? (this.throwing ? THROWN_RIDDEN : slide === 'rally' ? RALLY_RIDDEN : RIDDEN) : null;
    const { bite, ...thrown } = picked.throws;
    // Otherwise nothing helps a real car to slide, and it still earns its boost for it.
    vehicle.slide = slide === 'street' ? picked.own : this.throwing ? { ...SLIDES.handbrake, bite, thrown: { ...SLIDES.handbrake.thrown!, ...thrown } } : { ...SLIDES.today, pays: SLIDES.dirt.pays };
    vehicle.weight = weightOf(this.car, vehicle.spec.grip, bike);
  }

  private choose(name: Mode): void {
    picked.slide = name;
    this.apply();
    this.show();
    save();
  }

  /** Gives the surfaces what has been picked. */
  private relay(): void {
    for (const ground of SLICKS) Object.assign(SURFACES[ground], picked.grounds[ground]);
    this.race.track.relay();
  }

  private lay(ground: string): void {
    picked.ground = ground;
    this.race.track.everywhere = ground === 'mixed' ? null : ground;
    paintAll(ground === 'mixed' ? null : ground);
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
    const { halfZ } = this.race.track.world;
    const [side, left, top] = [212, 44, 4];
    const wideAll = (side * this.race.track.world.halfX) / halfZ;
    const [x, y] = [(p: { x: number }): number => left + ((p.x / halfZ + 1) * side) / 2, (p: { z: number }): number => top + ((p.z / halfZ + 1) * side) / 2];
    pen.clearRect(0, 0, 300, 220);
    pen.fillStyle = 'rgb(74 104 40 / .85)';
    pen.fillRect(left + (side - wideAll) / 2, top, wideAll, side);
    const [wide, one] = [(LAP_HALF * side) / halfZ, picked.ground === 'mixed' ? null : PADS[picked.ground].colour];
    pen.fillStyle = one ?? PADS.tarmac.colour;
    pen.fillRect(x({ x: PAD.x - PAD.half }), y({ z: PAD.from }), (PAD.half * side) / halfZ, ((PAD.to - PAD.from) * side) / halfZ / 2);
    for (const { ground, from, to } of STRETCHES) {
      pen.beginPath();
      for (let i = from; i <= to; i++) pen.lineTo(x(LINE[i % LINE.length]), y(LINE[i % LINE.length]));
      pen.strokeStyle = one ?? PADS[ground].colour;
      pen.lineWidth = wide * 1.2;
      pen.stroke();
    }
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
    const [spot] = v.wheels.filter((w) => w.spot);
    const spin = Math.max(0, ...v.spinning);
    const { track } = race;
    const under = track.edgeAt(pos.x, pos.z) > 2.5 ? 'Grass' : PADS[track.groundNamed(pos.x, pos.y, pos.z) ?? 'dirt'].name;
    const text = `${under} · grip ${Math.round(track.tyresAt(pos.x, pos.y, pos.z, true).grip * 100)}% · slide ${Math.round(slipping(v))}° · ${Math.round(pace * 3.6 * PACE)} km/h${spin > 8 ? ` · wheelspin ${Math.round(spin)} km/h` : ''}${spot ? ` · ${v.wheels.filter((w) => w.spot).length} in ${spot.spot!.name.toLowerCase()}` : ''}`;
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
