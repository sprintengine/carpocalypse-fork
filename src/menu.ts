import * as THREE from 'three';
import type { Tell } from './net/wire';
import { portraitOf } from './faces';
import { free } from './render/kit';
import { flat, underneath } from './render/under';
import { livery, buildAddon, buildSeatedRider, buildPart, buildVehicle, type VehicleModel } from './render/models';
import { cash, PRICE, type Garage } from './garage';
import { Pick } from './pick';
import { Plan } from './plan';
import { screenNow } from './screen';
import { CREW_PAINT, gone } from './sim/crew';
import { PARTS_OF, PLACES, type Frame, type Gear, type PartName } from './sim/gear';
import type { MapId, Mode } from './sim/maps';
import type { Track } from './sim/track';
import { isChopper, KINDS, specOf, SPECS, type VehicleKind } from './sim/vehicle';
import { isRallyCar, RALLY, RALLY_CARS, RALLY_KIND, type RallyCar } from './sim/rallycars';
import { rallyStats, stats, weight } from './stats';
import { TEXT } from './text';
import { Workshop } from './workshop';

export type Lobby = Extract<Tell, { t: 'room' }>;
export type Screen = 'home' | 'pick' | 'plan' | 'season' | 'garage' | 'room' | 'records';

const { room: ROOM, garage: GARAGE } = TEXT;
interface About { name: string; line: string; far: number; top: number }
const ABOUT: Record<VehicleKind, About> = {
  jeep: { ...TEXT.vehicles.jeep, far: 7.4, top: 1.9 },
  bike: { ...TEXT.vehicles.bike, far: 5.2, top: 1.7 },
  buggy: { ...TEXT.vehicles.buggy, far: 7.2, top: 1.6 },
  truck: { ...TEXT.vehicles.truck, far: 9.6, top: 2.5 },
  tanker: { ...TEXT.vehicles.tanker, far: 12.6, top: 2.9 },
};
/** These stand in for the bike, and only look different. */
const CHOPPER = { ...TEXT.chopper, far: 6.6, top: 1.7 };
const FRAMES: Record<Frame, About> = {
  chopper: CHOPPER, black: CHOPPER,
  superbike: { ...TEXT.superbike, far: 5.4, top: 1.6 }, warhog: { ...TEXT.warhog, far: 5.8, top: 1.7 }, hellhound: { ...TEXT.hellhound, far: 5.8, top: 1.7 },
};
const CARS: Record<RallyCar, About> = {
  tempest: { ...TEXT.cars.tempest, far: 6.6, top: 1.5 }, valkyrie: { ...TEXT.cars.valkyrie, far: 6.6, top: 1.5 },
  stiletto: { ...TEXT.cars.stiletto, far: 6.2, top: 1.4 }, basilisk: { ...TEXT.cars.basilisk, far: 6.6, top: 1.5 },
};
/** What people can pick in the garage: a vehicle, or for a rally one of its cars. */
type Ride = VehicleKind | RallyCar;
const aboutOf = (ride: Ride, gear: Gear = {}): About => (isRallyCar(ride) ? CARS[ride] : ride === 'bike' && gear.frame ? FRAMES[gear.frame] : ABOUT[ride]);
/** Under this name a page keeps the rally car that they had last. */
const CAR = 'car';
const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const ease = (t: number): number => 1 - (1 - Math.min(1, t)) ** 3;
const ROW = 4;
/** Where the vehicles stand on a map. The camera looks back along the road, but where nobody lives it looks at what lies ahead. */
function spotOn(track: Track): { x: number; y: number; z: number; tx: number; tz: number } {
  const { x, y, z, tx, tz } = track.sampleAt(track.main, track.startS + 14);
  if (!track.map.arena?.lone) return { x, y, z, tx, tz };
  // A little to the side, so that the menu does not cover it.
  const [c, s] = [Math.cos(0.32), Math.sin(0.32)];
  return { x, y, z, tx: tz * s - tx * c, tz: -tx * s - tz * c };
}

interface Parked {
  kind: VehicleKind;
  /** Who they are in the room, and their paint. */
  id: number;
  paint: number;
  gear: string;
  model: VehicleModel;
  /** Where it rolls to, across the road and along it. */
  lane: number;
  along: number;
  atLane: number;
  atAlong: number;
  name: HTMLElement;
}

/** The screens around a race: the landing page, the garage, and the room where friends meet on the start line. */
export class Menu {
  readonly group = new THREE.Group();
  readonly focus = new THREE.Vector3();
  screen: Screen = 'home';
  /** When this screen opened. */
  since = 0;
  kind: VehicleKind;
  /** The car that they drive in a rally. */
  car: RallyCar;
  lobby: Lobby | null = null;
  readonly pick = new Pick();
  readonly plan = new Plan();
  /** Another screen is up. */
  onShow: (screen: Screen) => void = () => {};
  readonly workshop: Workshop;
  onKind: (kind: VehicleKind) => void = () => {};
  spot: { x: number; y: number; z: number; tx: number; tz: number };
  private readonly shown: { kind: Ride; model: VehicleModel; from: number; at: number; leaving: boolean }[] = [];
  /** How far the vehicle in the garage is turned, and where it turns to by itself, unless somebody turns it. */
  private spin = 0;
  private goal: number | null = null;
  private faces = 0;
  /** How hard the right stick of a gamepad turns it, from -1 to 1. */
  stick = 0;
  /** The arrow keys that turn it. */
  private readonly arrows = new Set<string>();
  private far = 7;
  private grid: Parked[] = [];
  private endsAt: number | null = null;
  /** The time only tells a party to hurry. Nothing starts when it is over. */
  private soft = false;
  private readonly at = new THREE.Vector3();

  constructor(private track: Track, private readonly camera: THREE.PerspectiveCamera, view: HTMLElement, kind: VehicleKind, private readonly garage: Garage) {
    this.kind = garage.kind = kind;
    const had = localStorage.getItem(CAR);
    this.car = isRallyCar(had) ? had : RALLY_CARS[0];
    this.workshop = new Workshop(garage);
    this.spot = spotOn(track);
    this.far = ABOUT[kind].far;
    for (const k of [...KINDS, ...RALLY_CARS]) {
      const b = document.createElement('button');
      b.dataset.kind = k;
      b.ariaLabel = aboutOf(k).name;
      b.addEventListener('click', () => this.choose(k));
      $('#picks').insertBefore(b, $('#extras'));
    }
    for (const place of PLACES) {
      const head = document.createElement('h3');
      head.textContent = GARAGE.places[place];
      head.dataset.place = place;
      $('#parts').append(head);
      for (const part of PARTS_OF[place]) {
        const b = document.createElement('button');
        b.dataset.part = part;
        b.dataset.place = place;
        b.addEventListener('click', () => {
          garage.tap(part);
          this.dressed();
        });
        $('#parts').append(b);
      }
    }
    this.workshop.onChange = () => this.dressed();
    $('#swap').addEventListener('click', () => this.show('garage'));
    $('#shop').addEventListener('click', () => this.fit(true));
    $('#setup').addEventListener('click', () => this.fit(true, true));
    $('#buy').addEventListener('click', () => {
      if (garage.buy()) this.dressed();
    });
    this.pick.onMark = () => this.write();
    // A press that began on a button is not a swipe, wherever it is let go.
    let down = NaN;
    addEventListener('pointerdown', (e) => (down = e.target === view ? e.clientX : NaN), true);
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => (down = NaN));
    // With the parts or the add-ons open, a finger or the mouse turns the vehicle.
    addEventListener('pointermove', (e) => {
      if (Number.isNaN(down) || this.screen !== 'garage' || !open() || !this.fitting) return;
      this.spin += (e.clientX - down) * 0.01;
      this.goal = null;
      down = e.clientX;
    });
    const open = (): boolean => document.body.classList.contains('menu');
    view.addEventListener('pointerup', (e) => {
      if (!open()) return;
      const far = e.clientX - down;
      if (this.screen === 'garage' && !this.fitting && Math.abs(far) > 40) this.next(far < 0 ? 1 : -1);
      else if (this.screen === 'room' && Math.abs(far) < 10 && this.hits(e)) this.show('garage');
    });
    addEventListener('keydown', (e) => {
      if (this.screen !== 'garage' || !open() || document.body.classList.contains('settings') || e.target instanceof HTMLInputElement) return;
      const way = { ArrowRight: 1, ArrowLeft: -1 }[e.code] ?? 0;
      if (this.fitting) return void (way && this.arrows.add(e.code));
      // Looks and Add-ons are a list of their own, below the vehicles.
      const extras = [$('#shop'), $('#setup')];
      const at = extras.indexOf(document.activeElement as HTMLElement);
      if (e.code === 'ArrowDown' && at < 0) extras[0].focus();
      else if (e.code === 'ArrowUp') extras[at]?.blur();
      else if (way && at >= 0) extras[at + way]?.focus();
      else if (way) this.next(way);
    });
    addEventListener('keyup', (e) => this.arrows.delete(e.code));
    addEventListener('blur', () => this.arrows.clear());
    this.write();
  }

  /** Only the cars of the rally are in the garage, because nothing else can start there. A rally is only for somebody alone. */
  get rallying(): boolean {
    return this.screen === 'season' || (!this.lobby && this.pick.mode === 'rally');
  }
  /** What stands in the garage. */
  private get ride(): Ride {
    return this.rallying ? this.car : this.kind;
  }

  /** Whether the parts or the add-ons are open, which cover the left side of the garage. */
  get fitting(): boolean {
    return document.body.classList.contains('fitting');
  }

  /** Whether that is the add-ons. */
  get rigging(): boolean {
    return document.body.classList.contains('rigging');
  }

  /** Opens the parts, or with `rig` the add-ons, and closes them again. */
  fit(on: boolean, rig = false): void {
    document.body.classList.toggle('fitting', on);
    document.body.classList.toggle('rigging', on && rig);
    this.arrows.clear();
    this.workshop.leave();
    const tried = this.garage.trying ?? this.garage.testing;
    this.garage.trying = this.garage.testing = null;
    if (tried) this.dressed();
    else this.write();
  }

  /** The vehicle in the garage wears something else now. */
  private dressed(): void {
    this.park(0);
    this.write();
  }

  /** Moves everything to the start line of another map. */
  setMap(id: MapId, mode: Mode, track: Track): void {
    this.track = track;
    this.spot = spotOn(track);
    this.pick.mark(id, mode);
    document.body.dataset.map = id;
  }

  /** Calls back with the place that the menu looks at. */
  settle(f: (at: THREE.Vector3) => void): void {
    f(this.focus.set(this.spot.x, this.spot.y, this.spot.z));
  }

  /** Takes a small picture of one vehicle for its button. It is false when all buttons have one. */
  picture(take: () => string): boolean {
    // Those on the screen come first.
    const b = document.querySelector<HTMLElement>('#picks [data-kind]:not([style], [hidden])') ?? document.querySelector<HTMLElement>('#picks [data-kind]:not([style])');
    if (!b) return this.sketch(take);
    const kind = b.dataset.kind as Ride;
    const model = this.build(kind, 0);
    const others = this.group.children.filter((o) => o.visible);
    for (const o of others) o.visible = false;
    const [hidden, focus] = [!this.group.visible, this.focus.clone()];
    this.group.visible = true;
    this.stand(model, 0, 0, 0.65, kind);
    this.group.add(model.root);
    this.aim(aboutOf(kind).far * 0.92, 0);
    b.style.backgroundImage = `url(${take()})`;
    this.drop(model);
    for (const o of others) o.visible = true;
    this.group.visible = !hidden;
    this.focus.copy(focus);
    return true;
  }

  /** Takes a small picture of one add-on or one part, once all the vehicles have theirs. */
  private sketch(take: () => string): boolean {
    const addon = this.workshop.blank;
    const b = document.querySelector<HTMLElement>('#parts button:not([style])');
    if (!addon && !b) return false;
    const model = addon ? buildAddon(addon) : buildPart(b!.dataset.part as PartName);
    const others = this.group.children.filter((o) => o.visible);
    for (const o of others) o.visible = false;
    const [hidden, focus] = [!this.group.visible, this.focus.clone()];
    this.group.visible = true;
    const { spot } = this;
    model.rotation.y = Math.atan2(spot.tx, spot.tz) + 0.8;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    // The middle of the part goes where the camera looks.
    model.position.set(spot.x, spot.y + 1, spot.z).sub(box.getCenter(new THREE.Vector3()));
    this.group.add(model);
    this.aim(Math.max(size.y * 1.9, Math.hypot(size.x, size.z) * 1.35), 0);
    const url = take();
    if (addon) this.workshop.hang(addon, url);
    else b!.style.backgroundImage = `url(${url})`;
    this.group.remove(model);
    free(model);
    for (const o of others) o.visible = true;
    this.group.visible = !hidden;
    this.focus.copy(focus);
    return true;
  }

  show(screen: Screen): void {
    document.body.classList.remove('fitting', 'rigging');
    this.garage.trying = this.garage.testing = null;
    this.screen = screen;
    this.since = performance.now();
    document.body.dataset.screen = screen;
    this.arrows.clear();
    this.workshop.leave();
    if (screen === 'garage' || screen === 'season') {
      this.spin = this.faces = 0;
      this.goal = null;
      this.park(0);
    }
    // The yellow buttons of the garage and the room are in the same place.
    if (screen === 'room') this.turnedAt = this.since;
    // The picture dips for a moment, which hides the jump to another place.
    const dip = $('#dip');
    dip.getAnimations().forEach((a) => a.cancel());
    dip.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
    this.write();
    this.onShow(screen);
  }

  choose(kind: Ride, way = Math.sign(this.rides.indexOf(kind) - this.rides.indexOf(this.ride))): void {
    if (isRallyCar(kind)) {
      if (kind === this.car) return;
      this.car = kind;
      localStorage.setItem(CAR, kind);
      this.park(way);
      return this.write();
    }
    if (kind === this.kind) return;
    this.kind = kind;
    // Nobody should buy a bike that they no longer see.
    if (this.garage.shown.frame !== this.garage.kept.worn.frame) this.garage.trying = null;
    this.garage.enter(kind);
    this.park(way);
    this.write();
    this.onKind(kind);
  }

  next(way: number): void {
    const { rides } = this;
    this.choose(rides[(rides.indexOf(this.ride) + way + rides.length) % rides.length], way);
  }
  private get rides(): readonly Ride[] {
    return this.rallying ? RALLY_CARS : KINDS;
  }

  private get colour(): number {
    return this.lobby ? this.paintOf(this.lobby, this.lobby.you) : 0;
  }

  /** The paint of somebody in the room, as a number in the list of liveries. In a game of four teams it is that of their team. */
  private paintOf(l: Lobby, id: number): number {
    return l.seats ? CREW_PAINT + l.seats[id].side : id;
  }

  build(ride: Ride, colour: number, gear?: Gear): VehicleModel {
    const car = isRallyCar(ride) ? ride : gear?.car;
    const kind = isRallyCar(ride) ? RALLY_KIND : ride;
    const model = buildVehicle(kind, colour, { ...gear, car });
    if (kind === 'bike') model.tilt.add(buildSeatedRider(colour, gear?.frame));
    const s = car ? RALLY[car] : specOf(kind, isChopper(gear?.frame));
    const dark = new THREE.Mesh(flat, underneath);
    dark.scale.set((s.wheelX + s.wheelR) * 2.5, 1, (s.front + s.wheelR) * 2.6);
    dark.position.y = s.wheelY - s.wheelR + 0.02;
    model.root.add(dark);
    return model;
  }

  /** Puts a vehicle on the road, `lane` metres across from the middle and `along` metres past the usual place. */
  private stand(model: VehicleModel, lane: number, along: number, yaw: number, kind: Ride): void {
    const { spot } = this;
    const x = spot.x - spot.tz * lane + spot.tx * along;
    const z = spot.z + spot.tx * lane + spot.tz * along;
    const s = isRallyCar(kind) ? RALLY[kind] : SPECS[kind];
    model.root.position.set(x, this.track.heightAt(x, z) + s.wheelR - s.wheelY, z);
    model.root.rotation.y = Math.atan2(spot.tx, spot.tz) + yaw;
  }

  /** Brings the picked vehicle into the garage, and sends the one before it out on the other side. */
  private park(way: number): void {
    for (const s of this.shown) if (way && !s.leaving) Object.assign(s, { leaving: true, from: -way, at: performance.now() });
    if (!way) for (const s of this.shown.splice(0)) this.drop(s.model);
    const model = this.build(this.ride, this.colour, this.garage.shown);
    this.group.add(model.root);
    this.shown.push({ kind: this.ride, model, from: way, at: performance.now(), leaving: false });
  }

  /** Points the camera at the vehicle on the start line. `right` is how far it moves off the middle of the screen. */
  private aim(far: number, right: number, down = 0): void {
    const { spot, camera } = this;
    const yaw = Math.atan2(spot.tx, spot.tz) + 0.12;
    this.focus.set(spot.x, spot.y, spot.z);
    camera.position.set(spot.x + Math.sin(yaw) * far, spot.y + 1.75, spot.z + Math.cos(yaw) * far);
    camera.lookAt(spot.x, spot.y + 1, spot.z);
    camera.fov = 34;
    const [w, h] = [innerWidth, innerHeight];
    camera.setViewOffset(w, h, -w * right, -h * down, w, h);
  }

  setLobby(l: Lobby | null): void {
    const before = this.colour;
    this.lobby = l;
    const left = l?.left ?? l?.clock ?? null;
    this.soft = l?.left == null;
    this.endsAt = left === null ? null : performance.now() + left;
    if (l) {
      const repaint = before !== this.colour && this.screen === 'garage';
      this.lineUp(l);
      if (repaint) this.park(0);
    } else {
      for (const p of this.grid) {
        this.drop(p.model);
        p.name.remove();
      }
      this.grid = [];
    }
    this.write();
  }

  /** You are at the end of the front row on your own screen. The others keep the order in which they came. */
  private lineUp(l: Lobby): void {
    const front = Math.min(ROW, l.kinds.length);
    const others = l.kinds.map((_, i) => i).filter((i) => i !== l.you);
    const order = [...others.slice(0, front - 1), l.you, ...others.slice(front - 1)];
    const old = this.grid;
    this.grid = order.map((id, i) => {
      const row = Math.floor(i / ROW);
      const n = Math.min(ROW, order.length - row * ROW);
      // In a convoy a friend may have the vehicle that they wanted, so this is the one that they get.
      const kind = (l.mode === 'convoy' && l.seats?.[id].kind) || l.kinds[id];
      const paint = this.paintOf(l, id);
      const lane = (n / 2 - 0.5 - (i % ROW)) * (row ? 4.3 : 3.9) + (row % 2 ? 1.6 : 0);
      const along = -row * 6;
      const gear = JSON.stringify(l.gears[id]);
      const was = old.find((p) => p.id === id);
      const name = was?.name ?? document.createElement('span');
      if (was && was.kind === kind && was.gear === gear && was.paint === paint) return Object.assign(was, { lane, along });
      const model = this.build(kind, paint, l.gears[id]);
      if (was) this.drop(was.model);
      this.group.add(model.root);
      return { kind, id, paint, gear, model, lane, along, atLane: was?.atLane ?? lane, atAlong: was?.atAlong ?? along - 14, name };
    });
    for (const p of old) {
      if (this.grid.some((q) => q.id === p.id)) continue;
      this.drop(p.model);
      p.name.remove();
    }
  }

  drop(model: VehicleModel, from = this.group): void {
    from.remove(model.root);
    free(model.root);
  }

  private turnedAt = 0;
  /** Whether a button of the room has only just got another meaning. The second half of a double click does not count then. */
  get turned(): boolean {
    return performance.now() - this.turnedAt < 600;
  }

  /** Says how many people a party would meet in the open matches. */
  setPlaying(people: number): void {
    $('#online').textContent = people ? ROOM.online(people) : '';
  }

  nameOf: (id: number) => string = String;
  /** The picture of a person, or nothing for a bot. */
  faceOf: (id: number) => string = () => '';

  /** Your own name has changed. */
  rename(): void {
    this.write();
  }

  /** Writes everything that does not change from frame to frame. */
  private write(): void {
    const { rallying, ride } = this;
    const about = aboutOf(ride, this.garage.shown);
    $('#about h2').textContent = about.name;
    $('#about p').textContent = about.line;
    const name = document.createElement('b');
    const { gear } = this.garage;
    const { move, does } = (gear.move ? TEXT.others : TEXT.vehicles)[this.kind];
    name.textContent = move;
    $('#does').replaceChildren(name, ` - ${does}`);
    // There are no special moves in a rally, and nothing is bolted onto its cars.
    $('#does').hidden = $('#extras').hidden = rallying;
    const mode = this.lobby?.mode ?? this.pick.mode;
    const { speed, grip, weight: heavy } = rallying ? rallyStats(this.car) : { ...stats(this.kind, gear, mode), weight: weight(this.kind) };
    document.querySelectorAll<HTMLElement>('#about u').forEach((u, i) => u.style.setProperty('--w', `${[speed, grip, heavy][i]}%`));
    this.workshop.write(mode);
    // In a convoy, whoever came first keeps their vehicle, so the others see their picture on it. During a race nobody knows yet whether the next one is a convoy.
    const theirs = this.lobby?.seats && this.lobby.mode === 'convoy' && !this.lobby.racing ? gone(this.lobby.seats, this.lobby.kinds, this.lobby.you) : null;
    for (const b of document.querySelectorAll<HTMLElement>('#picks [data-kind]')) {
      const kind = b.dataset.kind as Ride;
      const who = isRallyCar(kind) ? undefined : theirs?.get(kind);
      b.hidden = isRallyCar(kind) !== rallying;
      b.ariaPressed = String(kind === ride);
      b.classList.toggle('gone', who !== undefined);
      b.ariaLabel = who === undefined ? aboutOf(kind).name : GARAGE.taken(aboutOf(kind).name, this.nameOf(who));
      b.replaceChildren(...[who === undefined ? null : portraitOf(this.faceOf(who))].filter((f) => f !== null));
    }
    const { trying, kept } = this.garage;
    $('#money').textContent = GARAGE.money(cash(kept.dollars));
    $('#shop small').textContent = GARAGE.money(cash(kept.dollars));
    const worn = Object.values(this.garage.shown) as PartName[];
    $('#parts h3[data-place="frame"]').hidden = this.kind !== 'bike';
    for (const b of document.querySelectorAll<HTMLElement>('#parts button')) {
      const part = b.dataset.part as PartName;
      const on = worn.includes(part);
      b.hidden = this.kind !== 'bike' && (PARTS_OF.frame as readonly string[]).includes(part);
      const says = !kept.owned.includes(part) ? cash(PRICE[part]) : on ? GARAGE.worn : GARAGE.owned;
      b.replaceChildren(...[TEXT.parts[part], says].map((t) => {
        const s = document.createElement('span');
        s.textContent = t;
        return s;
      }));
      b.classList.toggle('mine', kept.owned.includes(part));
      b.ariaLabel = `${TEXT.parts[part]}, ${says}`;
      b.ariaPressed = String(on);
    }
    const buy = $<HTMLButtonElement>('#buy');
    buy.hidden = !trying;
    const short = trying ? PRICE[trying] - kept.dollars : 0;
    buy.disabled = short > 0;
    buy.textContent = short > 0 ? GARAGE.short(cash(short)) : GARAGE.buy;
    $('#deal p').textContent = trying ? `${TEXT.parts[trying]} ${cash(PRICE[trying])}` : GARAGE.tryOn;
    const l = this.lobby;
    // In a party nobody is ready before they have seen what the others have picked.
    const own = l?.match === null;
    $('#race').textContent = l ? (own ? TEXT.pick.done : GARAGE.ready) : ['race', 'rally'].includes(this.pick.mode) ? GARAGE.race : GARAGE.play;
    $('#onward').textContent = l ? (this.pick.adding ? TEXT.pick.add : TEXT.pick.done) : TEXT.pick.next;
    document.body.classList.toggle('party', !!own);
    if (!l) return;
    // A party always waits for each other, and an open match only while the time runs.
    const picking = own ? !l.racing && l.kinds.length > 1 : l.left !== null;
    if (own) this.plan.write(l);
    $('#game').dataset.brief = own ? this.plan.brief(l) : '';
    $('#code b').textContent = l.code;
    const start = $<HTMLButtonElement>('#start');
    const meant = start.textContent;
    start.disabled = l.racing && !l.late;
    start.textContent = l.racing ? (l.late ? ROOM.jumpIn : ROOM.racing) : own && l.ready[l.you] ? ROOM.unready : picking || own ? ROOM.ready : ROOM.start;
    start.hidden = !own && picking && l.ready[l.you];
    start.classList.toggle('undo', own && !l.racing && l.ready[l.you]);
    const aside = $('#aside');
    const other = l.match !== null ? ROOM.leaveMatch : ROOM.findMatch;
    const anyway = $('#anyway');
    const few = anyway.hidden;
    anyway.hidden = !this.tired;
    if (aside.textContent !== other || start.textContent !== meant || anyway.hidden !== few) this.turnedAt = performance.now();
    aside.textContent = other;
    aside.hidden = (l.match === null && l.racing) || this.tired;
    // Among strangers nobody decides alone, and the game of a race that is on stays.
    $<HTMLButtonElement>('#game').disabled = l.match !== null || l.racing;
    $('#instead').hidden = l.match !== null;
    $('#side').hidden = l.match !== null || l.racing;
    const rest = this.grid.slice(ROW).map((p) => {
      const li = document.createElement('li');
      const dot = document.createElement('i');
      dot.style.background = livery(p.paint).paint;
      li.classList.toggle('wait', picking && !l.ready[p.id]);
      li.classList.toggle('set', picking && l.ready[p.id]);
      li.classList.toggle('mate', l.match !== null && l.mates[p.id]);
      li.append(dot, ...[portraitOf(this.faceOf(p.id))].filter((f) => f !== null), this.nameOf(p.id));
      return li;
    });
    $('#others').replaceChildren(...rest);
    $('#others').classList.toggle('crowd', rest.length > 8);
    $('#names').replaceChildren(...this.grid.slice(0, ROW).map((p) => {
      const waits = picking && !l.ready[p.id];
      const me = p.id === l.you;
      p.name.replaceChildren(...[portraitOf(this.faceOf(p.id))].filter((f) => f !== null), `${this.nameOf(p.id)}${waits && !me ? '…' : ''}`);
      p.name.className = [me ? 'me' : l.match !== null && l.mates[p.id] ? 'mate' : '', waits && !me ? 'wait' : '', picking && !waits ? 'set' : ''].join(' ');
      return p.name;
    }));
  }

  /** This player is ready, but others in the party are not, and their time is up. So the party can start without them. */
  get tired(): boolean {
    const l = this.lobby;
    return !!l && l.match === null && !l.racing && l.left === null && l.clock === 0 && l.ready[l.you] && !l.ready.every(Boolean);
  }

  /** How many seconds are left until the race of a room starts, or null while nothing is counting down. */
  get left(): number | null {
    return this.soft ? null : this.secondsLeft;
  }

  /** The same for the clock that tells a party to hurry. It is null once that has run out. */
  get hurry(): number | null {
    return (this.soft && this.secondsLeft) || null;
  }

  private get secondsLeft(): number | null {
    return this.endsAt === null ? null : Math.max(0, (this.endsAt - performance.now()) / 1000);
  }

  private hits(e: PointerEvent): boolean {
    const mine = this.grid.find((p) => p.id === this.lobby?.you);
    if (!mine) return false;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), this.camera);
    return ray.intersectObject(mine.model.root, true).length > 0;
  }

  /** Call this once per frame, except on the landing page, where the race behind it has the camera. */
  frame(dt: number): void {
    const now = performance.now();
    const portrait = screenNow.wide < screenNow.high;
    // During a season their car stands in the service park, behind the table.
    const alone = this.screen === 'garage' || this.screen === 'season';
    for (const s of this.shown) s.model.root.visible = alone;
    for (const p of this.grid) p.model.root.visible = this.screen === 'room';
    if (alone) {
      // It stands still, and only turns once to show the slot that somebody opens.
      const faces = this.rigging ? this.workshop.way - 0.75 : 0;
      if (faces !== this.faces) this.goal = this.faces = faces;
      const turn = this.stick + Number(this.arrows.has('ArrowRight')) - Number(this.arrows.has('ArrowLeft'));
      if (turn) {
        this.spin += turn * dt * 2.4;
        this.goal = null;
      } else if (this.goal !== null) {
        const off = this.goal - this.spin;
        this.spin += Math.atan2(Math.sin(off), Math.cos(off)) * Math.min(1, dt * 4);
      }
      this.far += (aboutOf(this.ride, this.garage.shown).far * (portrait ? 1.5 : this.rigging ? 1.3 : 1) - this.far) * Math.min(1, dt * 7);
      for (const s of [...this.shown]) {
        const t = ease((now - s.at) / 450);
        const away = s.from * (s.leaving ? t : 1 - t) * 11;
        this.stand(s.model, away, 0, 0.75 + this.spin, s.kind);
        if (s.leaving && t >= 1) {
          this.drop(s.model);
          this.shown.splice(this.shown.indexOf(s), 1);
        }
      }
      this.aim(this.far, portrait ? 0 : this.rigging ? 0.27 : 0.2, portrait ? (this.rigging ? 0.27 : 0.12) : 0.02);
      return;
    }
    const { spot, camera } = this;
    for (const p of this.grid) {
      const k = Math.min(1, dt * 3.2);
      p.atLane += (p.lane - p.atLane) * k;
      const move = (p.along - p.atAlong) * k;
      p.atAlong += move;
      for (const w of p.model.wheels) w.spin.rotation.x += move / SPECS[p.kind].wheelR;
      this.stand(p.model, p.atLane, p.atAlong, -0.32, p.kind);
    }
    const rows = Math.ceil(this.grid.length / ROW);
    const yaw = Math.atan2(spot.tx, spot.tz);
    const far = Math.max(14.5, portrait ? 19 / camera.aspect : 0);
    camera.position.set(spot.x + Math.sin(yaw) * far, spot.y + 2.1 + Math.min(4, (rows - 1) * 1.6), spot.z + Math.cos(yaw) * far);
    camera.lookAt(spot.x, spot.y + 1.9, spot.z);
    camera.fov = 44;
    // The list of names is on the left, so a big group moves over.
    camera.setViewOffset(screenNow.wide, screenNow.high, this.grid.length > ROW && !portrait ? -screenNow.wide * 0.07 : 0, 0, screenNow.wide, screenNow.high);
    this.focus.set(spot.x, spot.y, spot.z);
    camera.updateMatrixWorld();
    for (const p of this.grid.slice(0, ROW)) {
      this.at.copy(p.model.root.position);
      this.at.y += ABOUT[p.kind].top;
      this.at.project(camera);
      p.name.style.translate = `calc(${((this.at.x * 0.5 + 0.5) * screenNow.wide).toFixed(1)}px - 50%) calc(${((0.5 - this.at.y * 0.5) * screenNow.high).toFixed(1)}px - 100%)`;
    }
  }

  private secs = -1;
  onTick: (left: number) => void = () => {};
  /** Shows how long it is until the next race. Call this in every frame, also when nothing else moves. */
  count(now: number): void {
    const ends = this.endsAt === null ? -1 : Math.max(0, Math.ceil((this.endsAt - now) / 1000));
    const left = this.soft && !ends ? -1 : ends;
    $('#time').classList.toggle('soft', this.soft);
    if (left === this.secs) return;
    this.secs = left;
    const time = $('#time');
    time.textContent = left < 0 ? '' : String(left);
    time.classList.toggle('hot', !this.soft && left <= 5);
    if (left >= 0 && !this.soft) this.onTick(left);
  }
}
