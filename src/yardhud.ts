import type * as THREE from 'three';
import { ArenaHud, arrow } from './arenahud';
import type { Actors } from './render/actors';
import { livery } from './render/models';
import { Guides } from './render/yard';
import { Aim } from './aim';
import type { Chase } from './chase';
import type { Input } from './input';
import { BIKES, RidePanel } from './ridepanel';
import type { Tuned } from './ridetune';
import { FEELS, type FeelName } from './sim/feel';
import { headed, pointed, slide } from './sim/foresee';
import { FIELDS, REACH, SURFACES, WIDE } from './sim/maps/yard';
import type { Mood, Practice } from './sim/practice';
import type { Race } from './sim/race';
import { v3, type V3 } from './sim/vec';
import { PARTS, weigh, type Part } from './sim/weight';
import { KINDS, PACE, type VehicleKind } from './sim/vehicle';

const VEHICLES: Record<VehicleKind, string> = { jeep: 'Jeep', bike: 'Bike', buggy: 'Buggy', truck: 'Truck', tanker: 'Tanker' };
const FOES: Record<Mood, string> = { attacks: 'Attacker', chases: 'Chaser', flees: 'Runner', parked: 'Parked car' };
const STEERING: Record<'now' | 'pro' | FeelName, string> = { now: 'Before', drift: 'Drift', rally: 'Rally', look: 'Look', pro: 'Rally Pro' };
const LETTERS = ['KeyZ', 'KeyX', 'KeyV', 'KeyB', 'KeyN', 'KeyT'];
const WEIGHTS: Record<Part, string> = { fall: 'Fall', springs: 'Springs', turning: 'Turning', tyres: 'Tyres', pulling: 'Engine' };
const HEAVIER = ['KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP'];
/** What makes the car heavier, which is all of it in a race. It outlasts a change of vehicle, too. */
const heavy = new Set<Part>(PARTS);
/** Whether the boost flies. It outlasts a change of vehicle. */
let rocket = true;
/** How a car steers. Like the lines, it outlasts a change of vehicle. The panel of the bike keeps its own choice. */
let steering: keyof typeof STEERING = 'pro';
/** It is there while looking steers. It stays for the next vehicle, so that the mouse does too. */
let aim: Aim | null = null;
/** How far ahead the lines reach, in seconds. */
const AHEAD = 1.4;
/** Whether the buttons are folded away, as they are on a phone at first. */
let folded = matchMedia('(pointer: coarse)').matches;
/** Whether the lines are on. It outlasts a change of vehicle. */
let lines = true;

/** Everything over the picture in the test yard: what can be changed, what the tyres do, and the lines on the ground. */
export class YardHud extends ArenaHud {
  private readonly game: Practice;
  private readonly guides = new Guides();
  private readonly bar = document.createElement('div');
  private readonly says = document.createElement('p');
  /** The last jump. It stays until the next one. */
  private readonly flew = document.createElement('p');
  private readonly keys = new Map<string, HTMLButtonElement>();
  /** The sliders for the bike. A car has none. */
  private panel: RidePanel | null = null;

  constructor(race: Race, private readonly actors: Actors, private readonly scene: THREE.Scene, swap: (kind: VehicleKind) => void, chain: () => void, private readonly chase: Chase) {
    super(race, 0, () => '', 'yard', []);
    this.game = race.practice!;
    scene.add(this.guides.group);
    this.bar.id = 'yard';
    const mine = this.game.me.vehicle.kind;
    this.row(KINDS.map((k) => [VEHICLES[k], () => k !== mine && swap(k), k === mine]));
    if (mine === 'bike') this.bikes();
    else {
      this.wheels();
      this.weights();
    }
    this.chain(chain);
    this.row([
      ...(Object.keys(FOES) as Mood[]).map((m): [string, () => void] => [FOES[m], () => void this.game.bring(m)]),
      ['Clear', () => this.game.clear()],
      ['Lines', (b) => b.setAttribute('aria-pressed', String((lines = !lines))), lines],
    ]);
    const fly = this.button('H', 'KeyH', 'Rocket', (b) => {
      this.game.me.vehicle.rocket = rocket = !rocket;
      b.ariaPressed = String(rocket);
    });
    fly.ariaPressed = String((this.game.me.vehicle.rocket = rocket));
    this.bar.lastElementChild!.append(fly);
    this.bar.append(this.says, ...(this.panel ? [this.panel.root] : []), this.flew);
    if (document.body.classList.contains('touch')) {
      const more = document.createElement('button');
      more.className = 'more';
      more.textContent = 'Test';
      const fold = (): void => {
        this.bar.classList.toggle('folded', folded);
        more.ariaExpanded = String(!folded);
      };
      more.addEventListener('click', () => (more.blur(), (folded = !folded), fold()));
      this.bar.prepend(more);
      fold();
    }
    document.body.append(this.bar);
    addEventListener('keydown', this.press);
  }

  private count = 0;
  /** The buttons have the number keys, in the order in which they stand there. */
  private row(buttons: [name: string, run: (b: HTMLButtonElement) => void, on?: boolean][]): void {
    const div = document.createElement('div');
    for (const [name, run, on] of buttons) {
      const key = String((this.count = (this.count + 1) % 10));
      const b = this.button(key, `Digit${key}`, name, run);
      if (on !== undefined) b.ariaPressed = String(on);
      div.append(b);
    }
    this.bar.append(div);
  }

  private button(key: string, code: string, name: string, run: (b: HTMLButtonElement) => void): HTMLButtonElement {
    const b = document.createElement('button');
    const small = document.createElement('kbd');
    small.textContent = key;
    b.append(small, name);
    // Otherwise the handbrake key would press it again.
    b.addEventListener('click', () => (b.blur(), run(b)));
    this.keys.set(code, b);
    return b;
  }

  /** The ways to steer stand beside the vehicles, because both change how it drives. */
  private ways<T extends string>(all: Partial<Record<T, string>>, pick: (name: T) => void): Map<T, HTMLButtonElement> {
    return new Map((Object.keys(all) as T[]).map((name, i) => {
      const b = this.button(LETTERS[i].slice(3), LETTERS[i], all[name]!, () => pick(name));
      b.classList.toggle('apart', !i);
      this.bar.lastElementChild!.append(b);
      return [name, b];
    }));
  }

  private wheels(): void {
    const buttons = this.ways(STEERING, (name) => {
      steering = name;
      choose();
    });
    const choose = (): void => {
      for (const [name, b] of buttons) b.ariaPressed = String(name === steering);
      const { vehicle } = this.game.me;
      vehicle.pro = steering === 'pro';
      vehicle.feel = steering === 'now' || steering === 'pro' ? null : FEELS[steering];
      this.weighed();
      if (steering === 'look') aim ??= new Aim(this.chase);
      else this.lower();
    };
    choose();
    this.reset();
  }

  /** A bike stays up because its rider leans, which the tyres of the cars know nothing about, so it has other ways to steer. */
  private bikes(): void {
    const { vehicle } = this.game.me;
    this.lower();
    vehicle.pro = false;
    vehicle.feel = null;
    const panel = (this.panel = new RidePanel(() => choose()));
    const buttons = this.ways<Tuned['pick']>(BIKES, (name) => (panel.pick = name));
    const choose = (): void => {
      for (const [name, b] of buttons) {
        b.ariaPressed = String(name === panel.pick);
        b.classList.toggle('changed', panel.changed(name));
      }
      vehicle.ride = panel.ride;
    };
    choose();
  }

  /** Chains on the tyres. They go on in the garage too, and the vehicle is built anew, so that they show on the wheels. */
  private chain(run: () => void): void {
    const b = this.button('M', 'KeyM', 'Chains', run);
    b.ariaPressed = String(this.game.me.vehicle.chains);
    b.classList.add('apart');
    this.bar.firstElementChild!.append(b);
  }

  /** Looking around does not steer any more. */
  private lower(): void {
    aim?.dispose();
    aim = null;
  }

  /** What makes the car heavier: all of it at once, or each part by itself. */
  private weights(): void {
    const div = document.createElement('div');
    const flip = (run: () => void) => (): void => (run(), this.weighed());
    const all = this.button(HEAVIER[0].slice(3), HEAVIER[0], 'All heavy', flip(() => {
      const full = heavy.size === PARTS.length;
      for (const p of PARTS) full ? heavy.delete(p) : heavy.add(p);
    }));
    const parts = PARTS.map((p, i) => this.button(HEAVIER[i + 1].slice(3), HEAVIER[i + 1], WEIGHTS[p], flip(() => heavy.delete(p) || heavy.add(p))));
    div.append(all, ...parts);
    this.bar.append(div);
    this.weighed = () => {
      const { vehicle } = this.game.me;
      vehicle.weight = weigh(vehicle.pro ? heavy : []);
      all.ariaPressed = String(heavy.size === PARTS.length);
      parts.forEach((b, i) => (b.ariaPressed = String(heavy.has(PARTS[i]))));
      // The other ways to steer know nothing about it.
      for (const b of [all, ...parts]) b.disabled = !vehicle.pro;
    };
    this.weighed();
  }
  /** Gives the car the weight that the player has picked. */
  private weighed = (): void => {};

  /** Lets looking around steer, if the player has picked that. Call this after the controls have been read. */
  steer(dt: number, input: Input): void {
    const { vehicle, controls, ragdoll } = this.game.me;
    if (ragdoll) aim?.rest();
    else aim?.steer(dt, vehicle, controls, input);
  }

  /** The vehicle is back at a start. */
  reset(): void {
    aim?.reset();
  }

  private readonly press = (e: KeyboardEvent): void => {
    if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !document.body.classList.contains('settings') && !(e.target instanceof HTMLInputElement && e.target.type !== 'range')) this.keys.get(e.code)?.click();
  };

  override dispose(): void {
    super.dispose();
    removeEventListener('keydown', this.press);
    this.scene.remove(this.guides.group);
    this.guides.dispose();
    this.bar.remove();
  }

  get result(): string {
    return '';
  }
  results(): void {}

  map(pen: CanvasRenderingContext2D): void {
    const { x, y } = this.land(pen);
    for (const f of FIELDS) {
      const [a, b] = [{ x: f.from - REACH, z: f.z - WIDE }, { x: f.to - REACH, z: f.z + WIDE }];
      pen.fillStyle = SURFACES[f.ground].colour;
      pen.fillRect(x(a), y(a), x(b) - x(a), y(b) - y(a));
    }
    for (const r of this.race.racers) {
      const own = r === this.game.me;
      if (!this.game.out(r)) arrow(pen, x(r.vehicle.pos), y(r.vehicle.pos), r.vehicle.fwd, own, own ? '#fff' : livery(r.colour).paint);
    }
  }

  draw(): void {
    const { game, actors, race } = this;
    race.racers.forEach((r, i) => {
      const { model, under } = actors.list[i];
      if (game.out(r)) model.root.visible = under.visible = false;
      else model.root.visible = true;
    });
    const { track } = race;
    const v = game.me.vehicle;
    const pos = v.pos;
    this.guides.group.visible = lines && !game.me.ragdoll;
    if (this.guides.group.visible) {
      const { path, lands } = headed(v, AHEAD, (x, y, z) => track.floorAt(x, y, z));
      // The lines begin at the nose, so that they do not cover the vehicle.
      const ahead = (p: V3[]): V3[] => p.filter((q) => Math.hypot(q.x - pos.x, q.z - pos.z) > v.spec.half.z);
      const lay = (p: V3[]): V3[] => ahead(p).map(({ x, z }) => v3(x, track.floorAt(x, pos.y + 2, z) + 0.12, z));
      this.guides.draw(v.grounded ? lay(pointed(v, AHEAD)) : [], v.grounded ? lay(path) : ahead(path), lands);
    }
    const ground = track.groundOn(pos.x, pos.y, pos.z);
    const name = Object.values(SURFACES).find((s) => s === ground)?.name ?? 'Dirt';
    const text = v.grounded ? `${name} · grip ${track.tyresAt(pos.x, pos.y, pos.z).grip.toFixed(2)} · slide ${Math.round(slide(v))}° · ${Math.round(Math.abs(v.speed) * 3.6 * PACE)} km/h` : 'In the air';
    if (this.says.textContent !== text) this.says.textContent = text;
    const { leap } = game;
    if (leap) {
      game.leap = null;
      this.flew.textContent = `${Math.round(leap.metres)} m far · ${leap.high.toFixed(1)} m high · ${(leap.seconds / PACE).toFixed(1)} s · ${Math.round(leap.speed * 3.6 * PACE)} km/h`;
    }
  }
}
