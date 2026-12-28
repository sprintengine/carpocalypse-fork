import * as THREE from 'three';
import type { Open, Tell } from './net/wire';
import { portraitOf } from './faces';
import { free } from './render/kit';
import { flat, underneath } from './render/under';
import { livery, buildSeatedRider, buildPart, buildVehicle, type VehicleModel } from './render/models';
import { cash, PRICE, type Garage } from './garage';
import { Pick } from './pick';
import { screenNow } from './screen';
import { CREW_PAINT, gone } from './sim/crew';
import { PARTS_OF, PLACES, type Gear, type PartName } from './sim/gear';
import { MAPS, type MapId, type Mode } from './sim/maps';
import type { Track } from './sim/track';
import { alwaysChained, chainedTop, CHAINS, KINDS, specOf, SPECS, type VehicleKind } from './sim/vehicle';
import { TEXT } from './text';

export type Lobby = Extract<Tell, { t: 'room' }>;
export type Screen = 'home' | 'pick' | 'garage' | 'room';

const { room: ROOM, garage: GARAGE } = TEXT;
interface About { name: string; line: string; far: number; top: number }
const ABOUT: Record<VehicleKind, About> = {
  jeep: { ...TEXT.vehicles.jeep, far: 7.4, top: 1.9 },
  bike: { ...TEXT.vehicles.bike, far: 5.2, top: 1.7 },
  buggy: { ...TEXT.vehicles.buggy, far: 7.2, top: 1.6 },
  truck: { ...TEXT.vehicles.truck, far: 9.6, top: 2.5 },
  tanker: { ...TEXT.vehicles.tanker, far: 12.6, top: 2.9 },
};
/** The chopper stands in for the bike, and only looks different. */
const CHOPPER = { ...TEXT.chopper, far: 6.6, top: 1.7 };
const aboutOf = (kind: VehicleKind, gear: Gear = {}): About => (kind === 'bike' && gear.frame ? CHOPPER : ABOUT[kind]);
/** How each vehicle compares with the others, from a tenth to a full bar. The scale leaves room for what chains on the tyres change. */
function bars(kind: VehicleKind, chains: boolean): number[] {
  const all: [of: (k: VehicleKind) => number, chained: (k: VehicleKind) => number][] = [
    [(k) => SPECS[k].vmax, (k) => SPECS[k].vmax * chainedTop(k)],
    [(k) => SPECS[k].grip, (k) => SPECS[k].grip * (1 + CHAINS.more)],
    [(k) => Math.log(SPECS[k].mass), (k) => Math.log(SPECS[k].mass)],
  ];
  return all.map(([of, chained]) => {
    const each = KINDS.flatMap((k) => (alwaysChained(k) ? [of(k)] : [of(k), chained(k)]));
    const [low, high] = [Math.min(...each), Math.max(...each)];
    return 10 + (90 * ((chains ? chained : of)(kind) - low)) / (high - low);
  });
}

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
  lobby: Lobby | null = null;
  readonly pick = new Pick();
  /** They came from the room of their party to pick another game, and go back there. */
  changing = false;
  onKind: (kind: VehicleKind) => void = () => {};
  spot: { x: number; y: number; z: number; tx: number; tz: number };
  private readonly shown: { kind: VehicleKind; model: VehicleModel; from: number; at: number; leaving: boolean }[] = [];
  private spin = 0;
  private far = 7;
  private grid: Parked[] = [];
  private endsAt: number | null = null;
  private readonly at = new THREE.Vector3();

  constructor(private track: Track, private readonly camera: THREE.PerspectiveCamera, view: HTMLElement, kind: VehicleKind, private readonly garage: Garage) {
    this.kind = kind;
    this.spot = spotOn(track);
    this.far = ABOUT[kind].far;
    for (const k of KINDS) {
      const b = document.createElement('button');
      b.dataset.kind = k;
      b.ariaLabel = ABOUT[k].name;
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
    $('#chains').addEventListener('click', () => {
      garage.chain();
      this.dressed();
    });
    $('#shop').addEventListener('click', () => this.fit(true));
    $('#buy').addEventListener('click', () => {
      if (garage.buy()) this.dressed();
    });
    this.pick.onMark = () => this.write();
    // A press that began on a button is not a swipe, wherever it is let go.
    let down = NaN;
    addEventListener('pointerdown', (e) => (down = e.target === view ? e.clientX : NaN), true);
    const open = (): boolean => document.body.classList.contains('menu');
    view.addEventListener('pointerup', (e) => {
      if (!open()) return;
      const far = e.clientX - down;
      if (this.screen === 'garage' && Math.abs(far) > 40) this.next(far < 0 ? 1 : -1);
      else if (this.screen === 'room' && Math.abs(far) < 10 && this.hits(e)) this.show('garage');
    });
    addEventListener('keydown', (e) => {
      if (this.screen !== 'garage' || !open() || e.target instanceof HTMLInputElement) return;
      if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') this.next(e.code === 'ArrowRight' ? 1 : -1);
    });
    this.write();
  }

  /** Whether the parts are open, which cover the left side of the garage. */
  get fitting(): boolean {
    return document.body.classList.contains('fitting');
  }

  fit(on: boolean): void {
    document.body.classList.toggle('fitting', on);
    const tried = this.garage.trying;
    this.garage.trying = null;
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
    const b = document.querySelector<HTMLElement>('#picks [data-kind]:not([style])');
    if (!b) return this.sketch(take);
    const kind = b.dataset.kind as VehicleKind;
    const model = this.build(kind, 0);
    const others = this.group.children.filter((o) => o.visible);
    for (const o of others) o.visible = false;
    const [hidden, focus] = [!this.group.visible, this.focus.clone()];
    this.group.visible = true;
    this.stand(model, 0, 0, 0.65, kind);
    this.group.add(model.root);
    this.aim(ABOUT[kind].far * 0.92, 0);
    b.style.backgroundImage = `url(${take()})`;
    this.drop(model);
    for (const o of others) o.visible = true;
    this.group.visible = !hidden;
    this.focus.copy(focus);
    return true;
  }

  /** Takes a small picture of one part, once all the vehicles have theirs. */
  private sketch(take: () => string): boolean {
    const b = document.querySelector<HTMLElement>('#parts button:not([style])');
    if (!b) return false;
    const model = buildPart(b.dataset.part as PartName);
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
    b.style.backgroundImage = `url(${take()})`;
    this.group.remove(model);
    free(model);
    for (const o of others) o.visible = true;
    this.group.visible = !hidden;
    this.focus.copy(focus);
    return true;
  }

  show(screen: Screen): void {
    document.body.classList.remove('fitting');
    this.garage.trying = null;
    this.screen = screen;
    this.since = performance.now();
    document.body.dataset.screen = screen;
    if (screen === 'garage') this.park(0);
    // The yellow buttons of the garage and the room are in the same place.
    if (screen === 'room') this.turnedAt = this.since;
    // The picture dips for a moment, which hides the jump to another place.
    const dip = $('#dip');
    dip.getAnimations().forEach((a) => a.cancel());
    dip.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
    this.write();
  }

  choose(kind: VehicleKind, way = Math.sign(KINDS.indexOf(kind) - KINDS.indexOf(this.kind))): void {
    if (kind === this.kind) return;
    this.kind = kind;
    // Nobody should buy a chopper that they no longer see.
    if (this.garage.shown.frame !== this.garage.kept.worn.frame) this.garage.trying = null;
    this.park(way);
    this.write();
    this.onKind(kind);
  }

  next(way: number): void {
    this.choose(KINDS[(KINDS.indexOf(this.kind) + way + KINDS.length) % KINDS.length], way);
  }

  private get colour(): number {
    return this.lobby ? this.paintOf(this.lobby, this.lobby.you) : 0;
  }

  /** The paint of somebody in the room, as a number in the list of liveries. In a game of four teams it is that of their team. */
  private paintOf(l: Lobby, id: number): number {
    return l.seats ? CREW_PAINT + l.seats[id].side : id;
  }

  build(kind: VehicleKind, colour: number, gear?: Gear): VehicleModel {
    const model = buildVehicle(kind, colour, gear);
    if (kind === 'bike') model.tilt.add(buildSeatedRider(colour, !!gear?.frame));
    const s = specOf(kind, !!gear?.frame);
    const dark = new THREE.Mesh(flat, underneath);
    dark.scale.set((s.wheelX + s.wheelR) * 2.5, 1, (s.front + s.wheelR) * 2.6);
    dark.position.y = s.wheelY - s.wheelR + 0.02;
    model.root.add(dark);
    return model;
  }

  /** Puts a vehicle on the road, `lane` metres across from the middle and `along` metres past the usual place. */
  private stand(model: VehicleModel, lane: number, along: number, yaw: number, kind: VehicleKind): void {
    const { spot } = this;
    const x = spot.x - spot.tz * lane + spot.tx * along;
    const z = spot.z + spot.tx * lane + spot.tz * along;
    const s = SPECS[kind];
    model.root.position.set(x, this.track.heightAt(x, z) + s.wheelR - s.wheelY, z);
    model.root.rotation.y = Math.atan2(spot.tx, spot.tz) + yaw;
  }

  /** Brings the picked vehicle into the garage, and sends the one before it out on the other side. */
  private park(way: number): void {
    for (const s of this.shown) if (way && !s.leaving) Object.assign(s, { leaving: true, from: -way, at: performance.now() });
    if (!way) for (const s of this.shown.splice(0)) this.drop(s.model);
    const model = this.build(this.kind, this.colour, this.garage.shown);
    this.group.add(model.root);
    this.shown.push({ kind: this.kind, model, from: way, at: performance.now(), leaving: false });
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
    this.endsAt = l?.left == null ? null : performance.now() + l.left;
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

  onEnter: (match: string) => void = () => {};
  /** Shows the matches that the party could go to. A button stays the same one, so that it keeps the focus. */
  setOpen(list: Open[], online: number): void {
    this.pick.count(list);
    const old = new Map([...document.querySelectorAll<HTMLElement>('#open button')].map((b) => [b.dataset.match, b]));
    const all = list.map((o) => {
      let b = old.get(o.match);
      old.delete(o.match);
      if (!b) {
        b = document.createElement('button');
        b.dataset.match = o.match;
        b.append(...['b', 'span'].map((t) => document.createElement(t)));
        b.addEventListener('click', () => this.onEnter(o.match));
        $('#open').append(b);
      }
      const more = o.people - o.names.length;
      const who = !o.names.length ? ROOM.players(o.people) : [...o.names, ...(more ? [ROOM.more(more)] : [])].join(', ');
      b.children[0].textContent = who;
      b.children[1].textContent = o.voting ? ROOM.voting : ROOM.match(o.mode === 'race' ? null : TEXT.games[o.mode].name, MAPS[o.map].name) + (!o.racing ? '' : o.late ? ROOM.canJoin : ['last', 'hardcore', 'heist'].includes(o.mode) ? ROOM.underWay : ROOM.nearlyOver);
      return b;
    });
    for (const b of old.values()) b.remove();
    all.forEach((b, i) => $('#open').children[i] !== b && $('#open').insertBefore(b, $('#open').children[i]));
    $('#online').textContent = `${list.length ? '' : ROOM.noMatches}${ROOM.online(online)}`;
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
    const about = aboutOf(this.kind, this.garage.shown);
    const always = alwaysChained(this.kind);
    const chained = !!this.garage.kept.worn.tyres;
    $('#about h2').textContent = about.name;
    $('#about p').textContent = about.line;
    const name = document.createElement('b');
    name.textContent = TEXT.vehicles[this.kind].move;
    $('#does').replaceChildren(name, ` ${TEXT.vehicles[this.kind].does}`);
    document.querySelectorAll<HTMLElement>('#about u').forEach((u, i) => u.style.setProperty('--w', `${bars(this.kind, chained && !always)[i]}%`));
    const chains = $<HTMLButtonElement>('#chains');
    chains.ariaPressed = String(chained || always);
    chains.disabled = always;
    chains.ariaLabel = always ? GARAGE.alwaysChains : GARAGE.chains;
    // In a convoy, whoever came first keeps their vehicle, so the others see their picture on it. During a race nobody knows yet whether the next one is a convoy.
    const theirs = this.lobby?.seats && this.lobby.mode === 'convoy' && !this.lobby.racing ? gone(this.lobby.seats, this.lobby.kinds, this.lobby.you) : null;
    for (const b of document.querySelectorAll<HTMLElement>('#picks [data-kind]')) {
      const kind = b.dataset.kind as VehicleKind;
      const who = theirs?.get(kind);
      b.ariaPressed = String(kind === this.kind);
      b.classList.toggle('gone', who !== undefined);
      b.ariaLabel = who === undefined ? ABOUT[kind].name : GARAGE.taken(ABOUT[kind].name, this.nameOf(who));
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
    $('#race').textContent = l ? GARAGE.ready : this.pick.mode === 'race' ? GARAGE.race : GARAGE.play;
    $('#onward').textContent = !l ? TEXT.pick.next : this.changing ? TEXT.pick.done : TEXT.pick.findMatch;
    $('#friends').hidden = !l || this.changing;
    if (!l) return;
    const picking = l.left !== null;
    $('#code').textContent = l.code;
    const start = $<HTMLButtonElement>('#start');
    const meant = start.textContent;
    start.disabled = l.racing && !l.late;
    start.textContent = l.racing ? (l.late ? ROOM.jumpIn : ROOM.racing) : picking ? ROOM.ready : ROOM.start;
    start.hidden = picking && l.ready[l.you];
    const aside = $('#aside');
    const other = l.match !== null ? ROOM.leaveMatch : ROOM.findMatch;
    if (aside.textContent !== other || start.textContent !== meant) this.turnedAt = performance.now();
    aside.textContent = other;
    aside.hidden = l.match === null && l.racing;
    // Among strangers nobody decides alone, and the game of a race that is on stays.
    $<HTMLButtonElement>('#game').disabled = l.match !== null || l.racing;
    $('#instead').hidden = l.match !== null;
    $('#side').hidden = l.match !== null || l.racing;
    const rest = this.grid.slice(ROW).map((p) => {
      const li = document.createElement('li');
      const dot = document.createElement('i');
      dot.style.background = livery(p.paint).paint;
      li.classList.toggle('wait', picking && !l.ready[p.id]);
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
      p.name.className = [me ? 'me' : l.match !== null && l.mates[p.id] ? 'mate' : '', waits && !me ? 'wait' : ''].join(' ');
      return p.name;
    }));
  }

  /** How many seconds are left until the race of a room starts, or null while nothing is counting down. */
  get left(): number | null {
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
    this.count(now);
    for (const s of this.shown) s.model.root.visible = this.screen === 'garage';
    for (const p of this.grid) p.model.root.visible = this.screen === 'room';
    if (this.screen === 'garage') {
      this.spin += dt * 0.35;
      this.far += (aboutOf(this.kind, this.garage.shown).far * (portrait ? 1.5 : 1) - this.far) * Math.min(1, dt * 7);
      for (const s of [...this.shown]) {
        const t = ease((now - s.at) / 450);
        const away = s.from * (s.leaving ? t : 1 - t) * 11;
        this.stand(s.model, away, 0, 0.75 + this.spin, s.kind);
        if (s.leaving && t >= 1) {
          this.drop(s.model);
          this.shown.splice(this.shown.indexOf(s), 1);
        }
      }
      this.aim(this.far, portrait ? 0 : 0.2, portrait ? 0.12 : 0.02);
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
  private count(now: number): void {
    const left = this.endsAt === null ? -1 : Math.max(0, Math.ceil((this.endsAt - now) / 1000));
    if (left === this.secs) return;
    this.secs = left;
    const time = $('#time');
    time.textContent = left < 0 ? '' : String(left);
    time.classList.toggle('hot', left <= 5);
    if (left >= 0) this.onTick(left);
  }
}
