import { isWet } from './sim/arena';
import * as THREE from 'three';
import type { Sound } from './audio';
import type { Chase } from './chase';
import { cash } from './garage';
import type { Playing } from './playing';
import { stickyUnder } from './render/caked';
import type { PuffLook } from './render/fx';
import { disturb, ripple } from './render/puddles';
import { JETS } from './render/vehicles/bike';
import { PIPES } from './render/vehicles/chopper';
import { NEAR } from './render/bubbles';
import { dial, screenNow } from './screen';
import { EventSign } from './eventsign';
import { FairSign } from './fairsign';
import { TEXT } from './text';
import { TrainSign } from './trainsign';
import { roleOf, type Role } from './sim/addons';
import { TEAMS } from './sim/arena';
import { HURT } from './heisthud';
import { SeaSign } from './seasign';
import { SIGN } from './signs';
import { seen } from './sim/glide';
import { ALL } from './sim/damage';
import { hardcoreOf } from './sim/hardcore';
import { heistOf } from './sim/heist';
import { HILL } from './sim/hill';
import { SICK } from './sim/infected';
import { POND } from './sim/maps/carnivalroute';
import { aims, FLIP, moveOf, OIL, SLAM, type Move } from './sim/moves';
import { clamp } from './sim/noise';
import type { RaceEvent, Racer } from './sim/race';
import { FIGHT, teamOf } from './sim/teams';
import { WATER_Y, type Track } from './sim/track';
import { add, rotate, v3, type V3 } from './sim/vec';
import { PACE } from './sim/vehicle';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;

/** Whoever is blown to pieces blows up a second time so many seconds later. */
const POP = 0.35;
/** What burns the tyres of others, and what blows up when it hits them and makes the noise of its blast. */
const BURNS: readonly Move[] = ['fire', 'ring'];

/** The same for a disaster: a burning rock. */
const DOOMED = 'M29 19a10 10 0 1 1-12 14 10 10 0 0 1 12-14zM19 18l9-10M27 16l9-8M32 22l7-6';

/** Nobody laughs at this player for so many seconds after somebody else did. */
const LAUGHS = 8 * PACE;
/** What trails behind whoever is infected. */
const TOXIC: PuffLook = { colour: '#5cff3a', size: 0.7, life: 1.1, alpha: 0.3, grow: 2.2 };
/** The flames of a boost, dark, bright and hot, for each way to play. */
const FLAMES: Record<Role | 'plain', [string, string, string]> = {
  plain: ['#2a7dff', '#59d4ff', '#f2fdff'],
  smash: ['#ff1c05', '#ff5a24', '#ffe0c0'],
  race: ['#14b4ff', '#a8f0ff', '#ffffff'],
  trick: ['#8a1cff', '#d06bff', '#fbe8ff'],
};
/** In a heist somebody is right beside a tanker within so many metres, and hears the hits on it within so many. */
const [BESIDE, HEARD] = [40, 110];

/** What a race looks and sounds like beyond the vehicles themselves: dust, sparks, crashes, warnings and praise. */
export class Effects {
  /** In a heist: a new round begins, and a tanker that this player should watch has blown up at a place. */
  onRound: () => void = () => {};
  onBlown: (at: V3) => void = () => {};
  /** From when on somebody may laugh at this player again. */
  private laughsAt = 0;
  /** The stunts of this player in this race. */
  stunts = 0;
  /** Riders who are still in the air. */
  private readonly fallen = new Set<number>();
  /** Who blows up once more, and when. */
  private readonly pops: { id: number; at: number }[] = [];
  /** How much of the tanker of each team was left in the last frame, from 0 to 1, as far as anybody knows. */
  private health: (number | undefined)[] = [];
  /** The last round in which the picture stopped for the tanker of another team. */
  private stopped = 0;
  private lavaHeard = 0;
  private lavaIn = 0;
  /** Whom a missile of this player would go after. It looks for them only a few times a second. */
  private prey: number | null = null;
  /** The picture on the button, and whether a disaster comes down on this player. */
  private sign = '';
  private doomed = false;
  /** This player has flown into the hole behind the finish. */
  private holed = false;
  private preyIn = 0;
  private warnIn = 0;
  private readonly spot = new THREE.Vector3();
  private readonly events: EventSign;
  private readonly sea: SeaSign;
  private readonly rides: FairSign;
  private readonly rails: TrainSign;
  private readonly charge = dial('--charge', ':is(#move, .trick) .wait');

  /** A phone gets fewer puffs, and so does any device on the lowest settings, which are `lean`. */
  constructor(private readonly camera: THREE.PerspectiveCamera, private readonly sound: Sound, private readonly chase: Chase, private readonly phone: boolean, private readonly lean: boolean) {
    this.events = new EventSign((kind) => {
      this.shout(TEXT.events[kind]);
      sound.beep(0.4);
    });
    this.sea = new SeaSign(sound, () => this.shout(TEXT.events.wave));
    this.rides = new FairSign(sound);
    this.rails = new TrainSign(sound);
  }

  /** Gets ready for a race in which this player has this special move. */
  begin(move: Move): void {
    this.stunts = 0;
    this.laughsAt = 0;
    this.prey = null;
    this.doomed = false;
    this.health = [];
    this.stopped = 0;
    this.events.clear();
    this.sea.clear();
    this.rides.clear();
    this.rails.clear();
    this.show(SIGN[move]);
  }

  private show(sign: string): void {
    if (sign === this.sign) return;
    this.sign = sign;
    for (const e of document.querySelectorAll(':is(#move, .trick) path')) e.setAttribute('d', sign);
  }

  /** The race is gone, and nobody in it comes down any more. */
  clear(): void {
    this.fallen.clear();
    this.burns.clear();
    this.events.clear();
    this.sea.clear();
    this.rides.clear();
    this.rails.clear();
    this.pops.length = 0;
  }

  /** How loud something is from here, from 0 to 1. */
  private heard(e: RaceEvent, { actors, demo }: Playing): number {
    if (demo || e.type === 'reset' || e.type === 'fence' || e.type === 'crane' || e.type === 'flag' || e.type === 'round') return 0;
    const d = actors.list[e.id].model.root.position.distanceTo(this.camera.position);
    // Things sound much quieter further away.
    return Math.max(0, 1 - d / 70) ** 2;
  }

  /** What the crashes of the realistic look throw around: sparks, splinters of bark, noise, and blood. */
  wreckage(dt: number, { actors, race, stage: { fx, woods, landed }, demo, mine }: Playing): void {
    const few = this.phone || this.lean ? 0.5 : 1;
    const near = (at: V3): number => (demo ? 0 : Math.max(0, 1 - this.camera.position.distanceTo(at as THREE.Vector3) / 70) ** 2);
    const { crashes, gore } = actors;
    for (const { id, at, first } of actors.pops.splice(0)) {
      // A flash and a ball of fire, and then black smoke and sparks. The rubber itself flies off by itself.
      const { x, z } = race.racers[id].vehicle.expected;
      const go = (up: number): V3 => v3(x * 0.6, up, z * 0.6);
      fx.emit(at, go(0.5), { kind: 'glow', colour: '#fff3cf', size: 3.4, life: 0.13, alpha: 1, grow: 1.5, spread: 0 });
      for (let i = 12 * few; i > 0; i--) fx.emit(at, go(2), { kind: 'glow', colour: i % 2 ? '#ff7a1c' : '#ffc04a', size: 1.3, life: 0.32, alpha: 1, spread: 5, grow: -0.6 });
      for (let i = 16 * few; i > 0; i--) fx.emit(at, go(4), { kind: 'glow', colour: '#ffd27a', size: 0.14, life: 0.8, alpha: 1, gravity: 13, spread: 7, grow: -0.3 });
      for (let i = 9 * few; i > 0; i--) fx.emit(at, go(1.6), { colour: '#1d1917', size: 1.3, life: 1.5, alpha: 0.8, spread: 2.2, grow: 2.3 });
      this.sound.pop(near(at) * (first ? 1 : 0.8));
      if (!demo && id === mine) this.chase.jolt(first ? 1 : 0.5);
    }
    let sparks = 60 * few;
    for (const n of crashes?.news.splice(0) ?? []) {
      if (n.type === 'sparks') {
        if (sparks-- > 0) fx.emit(n.at, v3(n.vel.x * 0.6, n.vel.y * 0.3 + 2.5, n.vel.z * 0.6), { kind: 'glow', colour: '#ffc35a', size: 0.09, life: 0.45, alpha: 1, gravity: 13, grow: -0.4, spread: 3 });
      } else if (n.type === 'tear') this.sound.tear(near(n.at));
      else if (n.type === 'shatter') {
        this.sound.shatter(near(n.at));
        fx.burst(add(n.at, v3(0, 1, 0)), 14 * few, 3, 3, { kind: 'drop', colour: '#dff2ee', size: 0.05, life: 0.9, alpha: 0.9, gravity: 13, grow: 0 });
      } else if (n.type === 'clang') this.sound.clang(near(n.at) * Math.min(1, n.much / 7));
      else if (n.type === 'mend') this.sound.mend(near(n.at) * 0.7, n.much);
      else if (n.type === 'trunk') {
        woods?.shake(n.at.x, n.at.z, n.way.x, n.way.z, n.much);
        for (const [colour, size] of [['#6b543c', 0.1], ['#b48a55', 0.07]] as const) fx.burst(add(n.at, v3(0, 0.5, 0)), Math.min(16, n.much) * few, 3.5, 4, { kind: 'drop', colour, size, life: 1.2, alpha: 1, gravity: 12, grow: 0 });
        if (woods) fx.burst(add(n.at, v3(0, 5, 0)), Math.min(14, n.much) * few, 2, 0, { kind: 'drop', colour: '#5c7328', size: 0.14, life: 3, alpha: 1, gravity: 2.5, grow: 0, spread: 2 });
      }
    }
    for (const { at, much, snow } of landed.splice(0)) {
      const n = 26 * much * few;
      fx.burst(at, n, 5, 2.5, { kind: 'drop', colour: snow ? '#e8eef2' : '#5c7328', size: 0.15, life: 2.2, alpha: 1, gravity: 4, grow: 0, spread: 5 });
      fx.burst(at, n * 0.4, 4, 1, { colour: snow ? '#eef3f6' : '#b89f7c', size: 1.7, life: 1.4, alpha: 0.4, grow: 1.5, spread: 4 });
      this.sound.timber(near(at) * much, true);
    }
    // An engine that has suffered smokes.
    if (race.harm) for (const r of race.racers) {
      const { harm: { engine }, spec, kind } = r.vehicle;
      if (engine < 0.15 || r.gone || Math.random() > dt * (6 + engine * 26) * few) continue;
      const { position, quaternion } = actors.list[r.id].model.root;
      if (position.distanceToSquared(this.camera.position) > 90 ** 2) continue;
      const lv = r.vehicle.body.linvel();
      fx.emit(add(position, rotate(quaternion, v3((Math.random() - 0.5) * 0.8, spec.boxY + spec.half.y * 0.9, spec.half.z * (kind === 'bike' ? 0 : 0.6)))), v3(lv.x * 0.6, 2.2, lv.z * 0.6), { colour: engine > 0.55 ? '#2b2624' : '#8f8a86', size: 0.5 + engine * 0.5, life: 1.1, alpha: 0.25 + engine * 0.35, grow: 2 });
    }
    for (const { at, vel, much } of gore?.sprays.splice(0) ?? []) {
      const speed = 1 + much * 0.16;
      const drops = Math.min(26, much * 1.6) * few;
      for (let i = drops; i > Math.random(); i--) fx.emit(at, v3(vel.x * 0.5, Math.max(0, vel.y * 0.4) + Math.random() * (1.5 + much * 0.18), vel.z * 0.5), { kind: 'drop', colour: i % 3 < 1 ? '#8c0a08' : i % 3 < 2 ? '#5c0404' : '#430303', size: 0.05 + Math.random() * 0.06, life: 1.1, alpha: 1, gravity: 13, grow: 0, spread: speed });
      if (much > 2) fx.burst(at, Math.min(5, much * 0.3), 1.2, 1.4, { colour: '#6a0606', size: 0.5, life: 0.5, alpha: 0.5, gravity: 3, grow: 1.6 });
      if (much > 12) this.sound.gore(near(at));
    }
  }

  /** Plays the thump when a flying rider comes down. */
  landings({ stage: { track }, race }: Playing): void {
    for (const id of this.fallen) {
      const doll = race.racers[id].ragdoll;
      const at = doll?.pos;
      if (at && (doll.age < 0.3 || at.y > (track.deckAt(at.x, at.y, at.z) ?? track.heightAt(at.x, at.z)) + 0.75)) continue;
      this.fallen.delete(id);
      if (at) this.sound.thump(Math.max(0, 1 - this.camera.position.distanceTo(at as THREE.Vector3) / 70));
    }
  }

  /** How near the camera is to lava, from 0 far away to 1 right above it. It looks around itself a few times a second. */
  lavaNear(dt: number, track: Track): number {
    const { camera } = this;
    if (isWet(track.map.arena)) return 0;
    if (!track.map.lava || (this.lavaIn -= dt) > 0) return track.map.lava ? this.lavaHeard : 0;
    this.lavaIn = 0.15;
    let least = Infinity;
    for (let i = 0; i < 24; i++) {
      const far = [5, 18, 40][i % 3];
      const x = camera.position.x + Math.cos(i * 0.8) * far;
      const z = camera.position.z + Math.sin(i * 0.8) * far;
      const y = track.lavaAt(x, z);
      if (y > track.heightAt(x, z)) least = Math.min(least, Math.hypot(far, camera.position.y - y));
    }
    return (this.lavaHeard = Math.max(0, 1 - least / 70));
  }

  /** Something blows up. */
  private bang(at: V3, near: number, { stage: { fx }, demo }: Playing): void {
    fx.burst(at, this.phone ? 18 : 40, 11, 9, { kind: 'glow', colour: '#ff9a2e', size: 1.3, life: 0.5, alpha: 1, gravity: 4, grow: 1 });
    fx.burst(at, 14, 5, 6, { kind: 'glow', colour: '#fff3c4', size: 1.8, life: 0.25, alpha: 1, grow: 1.5 });
    fx.burst(at, 16, 5, 5, { colour: '#3a3230', size: 2.4, life: 1.8, alpha: 0.65, grow: 2.2 });
    this.sound.blast(near);
    if (!demo) this.chase.jolt(0.8 * Math.max(0, 1 - this.camera.position.distanceTo(at as THREE.Vector3) / 40));
  }

  /** Somebody is out for good, and that is the biggest bang of all: a flash, a ball of fire, a ring of dust along the ground and burning pieces. */
  private boom(at: V3, me: boolean, near: number, { stage: { fx }, demo }: Playing): void {
    const few = this.phone || this.lean ? 0.5 : 1;
    fx.burst(at, 3, 0, 1, { kind: 'glow', colour: '#fffbe8', size: 9, life: 0.25, alpha: 1, grow: 0.8 });
    fx.burst(at, 30 * few, 11, 11, { kind: 'glow', colour: '#ff6a10', size: 3, life: 0.95, alpha: 1, grow: 0.8 });
    fx.burst(at, 26 * few, 8, 9, { kind: 'glow', colour: '#ffb52e', size: 2.6, life: 0.75, alpha: 1, grow: 0.8 });
    fx.burst(at, 14 * few, 4, 7, { kind: 'glow', colour: '#fff0b0', size: 2.4, life: 0.5, alpha: 1, grow: 0.8 });
    fx.burst(at, 40 * few, 13, 17, { kind: 'glow', colour: '#ffb23a', size: 0.32, life: 1.5, alpha: 1, gravity: 15, grow: -0.5 });
    fx.burst(at, 26 * few, 10, 15, { kind: 'drop', colour: '#1c1716', size: 0.42, life: 1.8, alpha: 1, gravity: 15, grow: 0 });
    const ring = Math.round(30 * few);
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * Math.PI * 2;
      fx.emit(add(at, v3(0, -0.4, 0)), v3(Math.cos(a) * 26, 0.8, Math.sin(a) * 26), { colour: '#e8c39a', size: 1.6, life: 0.9, alpha: 0.6, grow: 2.6, spread: 0.6 });
    }
    if (demo) return;
    this.sound.boom(me ? 1 : near);
    this.chase.jolt(me ? 1.7 : 1.5 * Math.max(0, 1 - this.camera.position.distanceTo(at as THREE.Vector3) / 75));
    if (me) $('#flash').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: 'ease-out' });
  }

  /** An accident has cost somebody their spare wheel. It flies off, and they cannot miss that it does. */
  private shed(e: Extract<RaceEvent, { type: 'spare' }>, me: boolean, on: Playing): void {
    const { stage: { fx }, actors } = on;
    actors.shed(e.id);
    fx.burst(e.at, this.lean ? 8 : 18, 6, 7, { kind: 'glow', colour: '#ffc81f', size: 0.3, life: 0.8, alpha: 1, gravity: 12, grow: 0 });
    if (!me) return;
    this.chase.jolt(0.6);
    this.sound.beep(0.6);
  }

  /** What is left of them blows up once more while it is still in the air. The smoke only comes then, or it would hide the fire. The bomb that burns on a roof throws sparks. */
  private burning(dt: number, on: Playing): void {
    const { race, actors, stage: { fx } } = on;
    for (const p of [...this.pops]) {
      if (race.time < p.at) continue;
      this.pops.splice(this.pops.indexOf(p), 1);
      if (race.racers[p.id].gone) continue;
      const at = actors.list[p.id].model.root.position;
      this.bang(at, 0, on);
      fx.burst(at, this.phone || this.lean ? 9 : 18, 4, 8, { colour: '#2b2422', size: 3.2, life: 2.8, alpha: 0.7, grow: 2.4 });
    }
    const { fuse } = actors;
    if (!fuse?.group.visible || this.camera.position.distanceToSquared(fuse.tip) > 90 ** 2) return;
    for (let i = dt * (this.lean ? 25 : 60); i > Math.random(); i--) fx.emit(fuse.tip, v3(0, 2.2, 0), { kind: 'glow', colour: i % 2 < 1 ? '#ffd24a' : '#ff8a1c', size: 0.13, life: 0.45, alpha: 1, gravity: 9, spread: 2.4, grow: -0.5 });
    if (Math.random() < dt * 14) fx.emit(fuse.tip, v3(0, 1.4, 0), { colour: '#b9b0a8', size: 0.3, life: 0.8, alpha: 0.4, grow: 2 });
  }

  /** Whoever has hit the rocks of the cliff at the end of the road a few times blows up, and burns from then on. */
  private plunged(dt: number, on: Playing): void {
    const { race, actors, mine, stage: { fx } } = on;
    if (!race.cliff) return;
    if (race.racers[mine]?.plunge?.holed && !this.holed) { this.shout(TEXT.events.hole); this.sound.go(); }
    this.holed = !!race.racers[mine]?.plunge?.holed;
    for (const r of race.racers) {
      if (!r.plunge?.burns || r.gone) {
        this.burns.delete(r.id);
        continue;
      }
      const { position: p } = actors.list[r.id].model.root;
      const far = p.distanceTo(this.camera.position);
      if (!this.burns.has(r.id)) {
        this.burns.add(r.id);
        this.boom(p, r.id === mine, Math.max(0, 1 - far / 190), on);
      }
      if (far > 260) continue;
      const often = dt * (far < 60 ? 24 : 7) * (this.phone || this.lean ? 0.5 : 1);
      const at = (): V3 => v3(p.x + (Math.random() - 0.5) * 1.6, p.y + 0.5, p.z + (Math.random() - 0.5) * 1.6);
      if (Math.random() < often) fx.emit(at(), v3(0, 3, 0), { kind: 'glow', colour: Math.random() < 0.5 ? '#ff6a10' : '#ffb52e', size: 1.3, life: 0.6, alpha: 0.9, grow: -0.3 });
      if (Math.random() < often * 0.5) fx.emit(at(), v3(1, 5, 0), { colour: '#2b2624', size: 1.6, life: 2.6, alpha: 0.5, grow: 2.4 });
    }
  }
  private readonly burns = new Set<number>();

  /** A flag was taken, dropped, sent home or brought to the other base. */
  private flagged(e: Extract<RaceEvent, { type: 'flag' }>, { stage, teams }: Playing): void {
    if (!teams) return;
    const good = teams.good(e);
    if (e.what === 'scored') {
      this.sound.go();
      for (const colour of ['#ffd21f', '#ffffff', good ? '#7be04a' : '#ff4a6a']) stage.fx.burst(e.at, 16, 6, 11, { kind: 'drop', colour, size: 0.3, life: 2.4, alpha: 1, gravity: 7, grow: 0, spread: 2 });
    } else if (e.what === 'taken') good ? this.sound.boost(1) : this.sound.beep(0.6);
    else this.sound.beep(0.3);
  }

  /** The ring belongs to a team now, or it has moved. */
  private crowned(e: Extract<RaceEvent, { type: 'hill' }>, { stage: { fx }, mine, demo }: Playing): void {
    if (demo) return;
    const few = this.phone || this.lean ? 0.5 : 1;
    const colour = e.team === null ? '#ffd21f' : TEAMS[e.team].colour;
    for (let i = 0; i < 24 * few; i++) {
      const a = (i / (24 * few)) * Math.PI * 2;
      fx.emit(add(e.at, v3(Math.cos(a) * HILL.radius, 0.6, Math.sin(a) * HILL.radius)), v3(0, 7, 0), { kind: 'glow', colour, size: 0.8, life: 0.8, alpha: 1, gravity: 4, spread: 1, grow: -0.4 });
    }
    this.sound.hill(e.what === 'moves' ? 'moves' : e.team === teamOf(mine) ? 'ours' : 'theirs');
  }

  /** Somebody has caught it, or a round begins or ends. */
  private spread(e: Extract<RaceEvent, { type: 'caught' | 'round' }>, on: Playing): void {
    const { stage: { fx }, race, mine, plague } = on;
    plague?.happened(e);
    if (e.type === 'caught') {
      if (this.camera.position.distanceToSquared(e.at as THREE.Vector3) < 130 ** 2) {
        fx.burst(e.at, this.phone ? 10 : 22, 6, 6, { kind: 'glow', colour: SICK, size: 0.5, life: 0.7, alpha: 1, gravity: 9, grow: 0 });
        fx.burst(e.at, 8, 3, 3, TOXIC);
      }
      this.sound.sick(e.id === mine && plague ? 1 : this.heard(e, on));
      if (!plague) return;
      if (e.by === mine) this.sound.go();
      if (e.id === mine) this.chase.jolt(0.6);
    } else if (plague && e.what === 'begins') {
      // Everybody stands somewhere else now, and the camera looks the way that they do.
      this.chase.turn(race.racers[mine].vehicle.fwd);
    } else if (plague) {
      if (race.infected!.healthy) this.sound.go();
      else this.sound.blast(0.5);
    }
  }

  /** In a heist: a tanker has passed a checkpoint, is home or has blown up, somebody pushes it or has caught a rocket for it, or a round begins or ends. */
  private hauled(e: Extract<RaceEvent, { type: 'tanker' | 'round' | 'push' }>, on: Playing): void {
    const { stage: { fx }, race, mine, heist } = on;
    if (e.type === 'push') {
      const near = this.heard(e, on);
      if (near) fx.burst(e.at, this.phone ? 4 : 8, 4, 4, { kind: 'glow', colour: '#ffd21f', size: 0.4, life: 0.5, alpha: 1, gravity: 9, grow: 0 });
      if (e.id === mine) this.chase.jolt(0.2);
    } else if (e.type === 'round') {
      if (e.what === 'ends') return;
      // Everybody stands somewhere else now, some of them in another vehicle.
      this.chase.cut(race.racers[mine].vehicle.fwd);
      this.onRound();
    } else if (e.what === 'saved') {
      // The hit itself looks and sounds like any other.
      if (e.id === mine) this.sound.go();
    } else if (e.what === 'passed') {
      // Four of them pass one, so only the own team hears it.
      if (e.id === mine) this.sound.boost(1);
      else if (heist?.game.friends(race.racers[mine], race.racers[e.id])) this.sound.beep(0.25);
    }
    else if (e.what === 'home') {
      this.sound.go();
      for (const colour of ['#3dff7a', '#ffffff', '#ffd21f']) fx.burst(e.at, this.phone ? 12 : 24, 7, 13, { kind: 'drop', colour, size: 0.32, life: 2.6, alpha: 1, gravity: 7, grow: 0, spread: 2 });
    } else this.grand(e, on);
  }

  /**
   * A tanker blows up, with all that is in it. Nothing in the game is bigger. The picture only stops for those who lose it, and once in a round for whoever is
   * right beside another one, or it would do so four times. Whoever still drives a tanker has to see the road.
   */
  private grand(e: Extract<RaceEvent, { type: 'tanker' }>, on: Playing): void {
    const { stage: { fx }, race, mine } = on;
    const few = this.phone || this.lean ? 0.5 : 1;
    const game = on.heist?.game;
    const me = race.racers[mine];
    const own = !!game?.friends(me, race.racers[e.id]);
    const near = Math.hypot(e.at.x - me.vehicle.pos.x, e.at.z - me.vehicle.pos.z) < BESIDE;
    const looks = !on.demo && !on.after && (own || (near && !game?.isTanker(me) && this.stopped !== game?.round));
    if (looks) {
      if (!own) this.stopped = game!.round;
      this.onBlown(e.at);
    }
    this.boom(e.at, e.id === mine, own || near ? 0.9 : 0.5, on);
    fx.burst(e.at, 4, 0, 2, { kind: 'glow', colour: '#fff8dc', size: 17, life: 0.35, alpha: 1, grow: 1 });
    fx.burst(e.at, 34 * few, 15, 13, { kind: 'glow', colour: '#ff5a0c', size: 5, life: 1.3, alpha: 1, grow: 0.9 });
    fx.burst(e.at, 26 * few, 7, 19, { kind: 'glow', colour: '#ffa526', size: 4.2, life: 1.15, alpha: 1, grow: 0.8 });
    fx.burst(e.at, 44 * few, 21, 22, { kind: 'glow', colour: '#ffc04a', size: 0.45, life: 2, alpha: 1, gravity: 13, grow: -0.4 });
    fx.burst(e.at, 26 * few, 6, 12, { colour: '#1d1817', size: 5, life: 3.6, alpha: 0.8, grow: 2.2 });
    if (looks && e.id !== mine) $('#flash').animate([{ opacity: 0.75 }, { opacity: 0 }], { duration: 600, easing: 'ease-out' });
    for (const late of [0.3, 0.75, 1.3]) this.pops.push({ id: e.id, at: race.time + late * PACE });
  }

  /** Every hit on a tanker is seen and heard by whoever is near, and by its own team wherever they are. */
  private hurt({ stage: { fx }, race, actors, mine, demo }: Playing): void {
    const game = heistOf(race);
    if (!game || demo) return;
    for (const t of game.tanks) {
      const whole = game.whole(t);
      // What it had lost before somebody came in is no hit.
      const lost = (this.health[t.team] ?? whole) - whole;
      this.health[t.team] = game.known ? whole : undefined;
      if (lost < 0.001) continue;
      const { position: at } = actors.list[t.driver].model.root;
      const far = this.camera.position.distanceTo(at);
      if (far > HEARD && game.own(race.racers[mine]) !== t) continue;
      // Pressing takes a little all the time. That only makes sparks.
      const hit = lost > 0.01;
      fx.burst(add(at, v3(0, 1.4, 0)), hit ? (this.lean ? 6 : 12) : 2, 7, 5, { kind: 'glow', colour: '#fff3c4', size: hit ? 1.1 : 0.5, life: 0.35, alpha: 1, grow: 0.6 });
      if (hit) this.sound.struck('flip', Math.max(0.35, 1 - far / 90));
      if (hit && t.driver === mine) this.chase.jolt(0.3 + lost * 3);
    }
  }

  /** A tanker smokes when half of its health is gone, and burns when only a quarter is left. People see that from far away. */
  private suffering(dt: number, on: Playing): void {
    const game = heistOf(on.race);
    if (game) for (const t of game.tanks) if (game.whole(t) <= HURT.smokes && t.fate !== 'home' && !t.jeep) this.smoulder(dt, on, game.at(t), game.whole(t) <= HURT.burns);
  }

  private smoulder(dt: number, { stage: { fx }, actors, mine }: Playing, tanker: Racer, burns: boolean): void {
    const v = tanker.vehicle;
    const { position: pos, quaternion: rot } = actors.list[tanker.id].model.root;
    if (this.camera.position.distanceToSquared(pos) > 260 ** 2) return;
    const lv = v.body.linvel();
    const few = this.phone || this.lean ? 0.55 : 1;
    const from = (up: number): V3 => add(pos, rotate(rot, v3((Math.random() - 0.5) * 1.4, v.spec.boxY + v.spec.half.y + up, (Math.random() - 0.75) * v.spec.half.z * 1.3)));
    // The smoke starts above the flames, so that they stay in sight, and whoever drives the tanker has to see the road through it.
    const alpha = (burns ? 0.6 : 0.55) * (tanker.id === mine ? 0.6 : 1);
    for (let i = dt * 20 * few; i > Math.random(); i--) fx.emit(from(burns ? 1.7 : 0), v3(lv.x * 0.55, burns ? 5 : 3.4, lv.z * 0.55), { colour: burns ? '#16110f' : Math.random() < 0.5 ? '#3a3432' : '#5a524e', size: burns ? 1.3 : 1.15, life: 1.9, alpha, grow: 2.4, spread: 0.6 });
    if (burns) for (let i = dt * 75 * few; i > Math.random(); i--) fx.emit(from(0), v3(lv.x * 0.92, 3.2, lv.z * 0.92), { kind: 'glow', colour: Math.random() < 0.6 ? '#ff6a10' : '#ffc04a', size: 1.7, life: 0.45, alpha: 1, grow: -0.6, spread: 0.7 });
  }

  /** The clown has bitten somebody, a bumper has thrown somebody off, or somebody drives into popcorn. */
  private ridden(e: Extract<RaceEvent, { type: 'bite' | 'bump' | 'corn' }>, on: Playing): void {
    const { fx } = on.stage;
    const me = !on.demo && !on.after && e.id === on.mine;
    const near = this.heard(e, on);
    const few = this.phone || this.lean ? 0.5 : 1;
    if (e.type === 'bump') on.stage.bump?.(e.bumper);
    if (this.camera.position.distanceToSquared(e.at as THREE.Vector3) < 130 ** 2) {
      if (e.type === 'bite') {
        fx.burst(e.at, 14 * few, 5, 5, { kind: 'glow', colour: '#fff3c4', size: 0.25, life: 0.6, alpha: 1, gravity: 12, grow: 0 });
        fx.burst(e.at, 10 * few, 4, 4, { colour: '#ff9ab0', size: 1.3, life: 0.8, alpha: 0.5, grow: 2 });
      } else if (e.type === 'bump') for (const colour of ['#ff4fa0', '#38e1ee', '#ffd23c']) fx.burst(e.at, 6 * few, 7, 5, { kind: 'glow', colour, size: 0.35, life: 0.6, alpha: 1, gravity: 9, grow: -0.3 });
      else fx.burst(e.at, 26 * few, 6, 6, { kind: 'drop', colour: '#ffefc0', size: 0.26, life: 1.2, alpha: 1, gravity: 11, grow: 0 });
    }
    if (e.type === 'bite') this.sound.snap(near);
    else if (e.type === 'bump') this.sound.boing(near);
    else this.sound.popcorn(near);
    if (!me) return;
    this.chase.jolt(e.type === 'bite' ? 0.7 : e.type === 'bump' ? 0.4 : 0.15);
  }

  /** Somebody has met the train or its coal, or has leapt over it. */
  private railed(e: Extract<RaceEvent, { type: 'train' | 'brush' | 'coal' | 'hop' }>, on: Playing): void {
    const { fx } = on.stage;
    const me = !on.demo && e.id === on.mine;
    const near = this.heard(e, on);
    const few = this.phone || this.lean ? 0.5 : 1;
    if (this.camera.position.distanceToSquared(e.at as THREE.Vector3) < 150 ** 2) {
      if (e.type === 'train') {
        fx.burst(e.at, 40 * few, 13, 10, { kind: 'glow', colour: '#ffc04a', size: 0.42, life: 0.9, alpha: 1, gravity: 12, grow: -0.3 });
        fx.burst(e.at, 16 * few, 8, 5, { colour: '#e8b487', size: 2, life: 1.1, alpha: 0.55, grow: 2.4 });
      } else if (e.type === 'brush') fx.burst(e.at, 18 * few, 7, 4, { kind: 'glow', colour: '#ffcf5a', size: 0.24, life: 0.6, alpha: 1, gravity: 12, grow: 0 });
      else if (e.type === 'coal') fx.burst(e.at, 24 * few, 6, 5, { kind: 'drop', colour: '#1b191d', size: 0.3, life: 1.1, alpha: 1, gravity: 12, grow: 0 });
    }
    if (e.type === 'train') this.sound.hit(near);
    else if (e.type === 'brush') this.sound.scrape(near);
    else if (e.type === 'coal') this.sound.coal(near);
    if (!me) return;
    if (e.type !== 'hop') this.chase.jolt({ train: 1, brush: 0.4, coal: 0.2 }[e.type]);
  }

  /** A crane is about to lift a container, lifts it, or has set it down. */
  private craned(e: Extract<RaceEvent, { type: 'crane' }>, { stage: { fx }, demo }: Playing): void {
    const d = this.camera.position.distanceTo(e.at as THREE.Vector3);
    const near = demo ? 0 : Math.max(0, 1 - d / 150) ** 2;
    if (e.what === 'warns') this.sound.siren(near);
    else if (e.what === 'lifts') this.sound.hoist(near);
    else {
      this.sound.setDown(near);
      const few = this.phone || this.lean ? 0.5 : 1;
      if (d < 160) fx.burst(e.at, 26 * few, 9, 1.4, { colour: '#a9ad95', size: 1.9, life: 1.2, alpha: 0.5, grow: 2.6 });
      if (!demo && d < 70) this.chase.jolt(0.6 * (1 - d / 70));
    }
  }

  /** Shows and plays something that happened in the race. */
  handle(e: RaceEvent, on: Playing): void {
    const { stage, race, actors, demo } = on;
    // Whoever watches the rest does not drive any more, so what happens to their vehicle is only one more thing on the road.
    const mine = on.after ? -1 : on.mine;
    // What lies in the crevasses of an arena in the snow is water, and so is the sea of a harbour.
    if (e.type === 'lava' && isWet(stage.track.map.arena)) return this.handle({ ...e, type: 'splash' }, on);
    if (e.type === 'crane') return this.craned(e, on);
    if (e.type === 'flag') return this.flagged(e, on);
    if (e.type === 'pit') {
      if (!demo && e.id === mine) this.sound.fit(true);
      return;
    }
    if (e.type === 'hill') return this.crowned(e, on);
    if (e.type === 'tanker' || e.type === 'push' || (e.type === 'round' && on.heist)) return this.hauled(e, on);
    if (e.type === 'caught' || e.type === 'round') return this.spread(e, on);
    if (e.type === 'bite' || e.type === 'bump' || e.type === 'corn') return this.ridden(e, on);
    if (e.type === 'train' || e.type === 'brush' || e.type === 'coal' || e.type === 'hop') return this.railed(e, on);
    const { fx, shade, props } = stage;
    const me = !demo && e.type !== 'fence' && e.id === mine;
    if (e.type === 'impact') {
      if (e.landing) this.sound.land(e.force, this.heard(e, on));
      else this.sound.crash(e.force, this.heard(e, on));
      if (e.force > 5) fx.burst(e.at, 6, 4, 3, { kind: 'glow', colour: '#ffcf5a', size: 0.14, life: 0.5, alpha: 1, gravity: 12, grow: 0 });
      if (e.force > 4) fx.burst(e.at, 8, 3, 2, { colour: '#dc9a62', size: 1.1, life: 0.9, alpha: 0.5 });
      if (me) this.chase.jolt(Math.min(0.7, e.force * 0.045));
    } else if (e.type === 'splash') {
      const n = Math.min(60, 14 + e.force * 2.2);
      const sun = shade.sun(e.at.x, e.at.y + 1, e.at.z);
      fx.burst(e.at, n, 2 + e.force * 0.28, 2.5 + e.force * 0.3, { kind: 'drop', colour: '#eefbff', size: 0.17, life: 1, alpha: 0.95, gravity: 12, grow: 0, sun });
      fx.burst(e.at, n * 0.6, 1 + e.force * 0.2, 4 + e.force * 0.32, { kind: 'drop', colour: '#8fdcf0', size: 0.11, life: 1.1, alpha: 0.9, gravity: 13, grow: 0, sun });
      fx.burst(e.at, n * 0.5, 1 + e.force * 0.22, 2 + e.force * 0.2, { colour: '#f0fbff', size: 1.3, life: 0.9, alpha: 0.8, gravity: 5, grow: 1.4, sun });
      fx.burst(e.at, 7, 1.5 + e.force * 0.12, 0, { kind: 'foam', colour: '#f2fcff', size: 2.2, life: 2.6, alpha: 0.9, grow: 1.3, sun });
      this.sound.splash(this.heard(e, on));
    } else if (e.type === 'lava') {
      fx.burst(e.at, Math.min(50, 16 + e.force * 1.5), 2 + e.force * 0.2, 4 + e.force * 0.22, { kind: 'glow', colour: '#ff8a1c', size: 0.35, life: 1.1, alpha: 1, gravity: 12, grow: 0 });
      fx.burst(e.at, 14, 2, 3, { colour: '#4a3a36', size: 1.6, life: 1.8, alpha: 0.6, grow: 2 });
      this.sound.burn(this.heard(e, on));
    } else if (e.type === 'boost') {
      if (me || this.heard(e, on) > 0.5) this.sound.boost(this.heard(e, on) * (me ? 1 : 0.4));
      if (me) this.chase.jolt(0.22);
    } else if (e.type === 'style') {
      if (me) {
        // Clean landings happen on every lap, so they bring no points.
        if (e.way !== 'landing') this.stunts++;
      }
    } else if (e.type === 'drop') {
      this.sound.land(7, this.heard(e, on) * 0.5);
      if (me) $('#bomb').classList.add('known');
    } else if (e.type === 'blast') {
      this.bang(e.at, this.heard(e, on), on);
    } else if (e.type === 'move') {
      this.moved(e, me, on);
    } else if (e.type === 'skill') {
      fx.burst(e.at, this.lean ? 8 : 18, 6, 5, { kind: 'glow', colour: '#ffe36b', size: 0.35, life: 0.6, alpha: 1, grow: -0.4 });
      if (me && !demo) {
        this.sound.go();
        this.chase.jolt(0.35);
      }
    } else if (e.type === 'struck') {
      this.sound.struck(e.move, this.heard(e, on));
      if (e.move === 'flip' || e.move === 'slam') {
        fx.burst(e.at, 14, 6, 5, { kind: 'glow', colour: '#ffcf5a', size: 0.17, life: 0.6, alpha: 1, gravity: 12, grow: 0 });
        fx.burst(e.at, 12, 5, 3, { colour: '#c9a27c', size: 1.5, life: 1, alpha: 0.55, grow: 2 });
      } else if (BURNS.includes(e.move)) {
        fx.burst(e.at, 14, 3, 4, { kind: 'glow', colour: '#ff8a1c', size: 0.6, life: 0.45, alpha: 1, grow: -0.6 });
      } else if (e.move === 'oil') {
        fx.burst(e.at, 12, 4, 3, { kind: 'drop', colour: '#0b090a', size: 0.2, life: 0.8, alpha: 1, gravity: 12, grow: 0 });
      }
      if (!demo) this.reacts(e, mine, on);
      if (me || (!demo && e.by === mine)) this.chase.jolt(BURNS.includes(e.move) || e.move === 'oil' ? 0.25 : me ? 0.7 : 0.4);
    } else if (e.type === 'pickup') {
      const colour = { doom: '#a02bff', charge: '#ff2a1a', gold: '#ffb31a', bomb: '#6dff2a' }[e.what];
      fx.burst(e.at, this.lean ? 10 : 24, 6, 5, { kind: 'glow', colour, size: 0.5, life: 0.6, alpha: 1, grow: -0.4 });
      this.sound.boost(this.heard(e, on) * 0.5);
      if (me) this.sound.go();
    } else if (e.type === 'strike') {
      if (me) {
        this.sound.blast(0.6);
      }
    } else if (e.type === 'crushed') {
      this.sound.crash(16, this.heard(e, on));
      if (me) this.chase.jolt(0.8);
    } else if (e.type === 'broke') {
      // The lava makes a noise of its own.
      if (!race.racers[e.id].burn) this.bang(e.at, this.heard(e, on), on);
    } else if (e.type === 'out') {
      this.boom(e.at, me, this.heard(e, on), on);
      this.pops.push({ id: e.id, at: race.time + POP * PACE });
    } else if (e.type === 'spare') {
      this.shed(e, me, on);
    } else if (e.type === 'back') {
      if (me) this.chase.turn(race.racers[e.id].vehicle.fwd);
    } else if (e.type === 'wave') {
      const n = this.phone ? 14 : 34;
      fx.burst(e.at, n, 6, 6, { kind: 'drop', colour: '#eef7f8', size: 0.2, life: 1, alpha: 0.95, gravity: 12, grow: 0 });
      fx.burst(e.at, n * 0.4, 5, 4, { colour: '#e4eef0', size: 1.7, life: 0.9, alpha: 0.7, gravity: 6, grow: 1.8 });
      this.sound.splash(this.heard(e, on));
      if (me) this.chase.jolt(0.45);
    } else if (e.type === 'vent') {
      if (stage.track.map.shore) this.sound.splash(this.heard(e, on));
      this.sound.boost(this.heard(e, on) * 0.6);
      if (me) this.chase.jolt(0.4);
    } else if (e.type === 'rage') {
      actors.bubbles.show(e.id, 'angry');
    } else if (e.type === 'wanted') {
      if (me && !demo) this.shout(TEXT.hunt.placed(cash(e.dollars)));
    } else if (e.type === 'bounty') {
      fx.burst(race.racers[e.whom].vehicle.pos, this.lean ? 10 : 26, 6, 6, { kind: 'glow', colour: '#ffd21f', size: 0.3, life: 1, alpha: 1, gravity: 10, grow: 0 });
      if (me) {
        this.sound.go();
      }
    } else if (e.type === 'boxed') {
      // A container has come down on somebody.
      this.sound.hit(this.heard(e, on));
      fx.burst(e.at, this.lean ? 16 : 34, 11, 7, { kind: 'glow', colour: '#ffc04a', size: 0.36, life: 0.8, alpha: 1, gravity: 12, grow: -0.3 });
      if (me) this.chase.jolt(1);
    } else if (e.type === 'thrown') {
      this.sound.yell(this.heard(e, on));
      this.fallen.add(e.id);
    } else if (e.type === 'wheel') {
      const r = race.racers[e.id];
      const { pos, rot } = seen(r);
      const at = add(pos, rotate(rot, r.vehicle.wheels[e.wheel].local));
      fx.burst(at, 10, 5, 4, { kind: 'glow', colour: '#ffcf5a', size: 0.16, life: 0.6, alpha: 1, gravity: 12, grow: 0 });
      fx.burst(at, 5, 2, 2, { colour: '#6b625c', size: 0.9, life: 0.9, alpha: 0.5 });
    } else if (e.type === 'reset') {
      // In front of the tanker is far away from where they were.
      if (me && on.heist && !on.heist.game.isTanker(race.racers[mine])) this.chase.cut(race.racers[mine].vehicle.fwd);
    } else if (e.type === 'stall') {
      // The engine blows.
      const engine = add(e.at, v3(0, 0.9, 0));
      fx.burst(engine, this.lean ? 10 : 26, 6, 6, { kind: 'glow', colour: '#ff5a1c', size: 1, life: 0.5, alpha: 1, grow: -0.4 });
      fx.burst(engine, this.lean ? 6 : 14, 3, 5, { kind: 'glow', colour: '#fff0c0', size: 0.7, life: 0.3, alpha: 1, grow: -0.5 });
      fx.burst(engine, this.lean ? 8 : 20, 2, 4, { colour: '#1c1816', size: 1.5, life: 1.9, alpha: 0.85, grow: 2.4 });
      this.sound.blast(this.heard(e, on) * 0.45);
      if (me) this.chase.jolt(0.6);
    } else if (e.type === 'doused') {
      fx.burst(e.at, this.lean ? 8 : 18, 3, 4, { colour: '#f0fbff', size: 1.4, life: 1.2, alpha: 0.7, grow: 2.2 });
      this.sound.burn(this.heard(e, on) * 0.4);
    } else if (e.type === 'lit') {
      fx.burst(add(e.at, v3(0, 0.4, 0)), this.lean ? 2 : 5, 2, 4, { kind: 'glow', colour: '#ff8a1c', size: 0.8, life: 0.5, alpha: 1, grow: -0.6 });
      this.sound.burn(this.heard(e, on) * 0.7);
    } else if (e.type === 'felled') {
      stage.topple(e.prop, e.vel);
      const p = props[e.prop];
      const at = v3(p.x, p.y + 0.7, p.z);
      const few = this.lean ? 0.5 : 1;
      for (const [colour, size, n] of [['#c89a62', 0.16, 34], ['#e0bd86', 0.08, 30], ['#5d4833', 0.14, 22]] as const) for (let i = n * few; i > 0; i--)
        fx.emit(at, v3(e.vel.x * 0.35, 2.5 + Math.random() * 3, e.vel.z * 0.35), { kind: 'drop', colour, size, life: 1.3, alpha: 1, gravity: 12, grow: 0, spread: 5 });
      fx.burst(at, 7 * few, 2, 1.5, { colour: '#b39a78', size: 1.1, life: 1, alpha: 0.45 });
      this.sound.timber(this.heard(e, on), false);
      if (me) this.chase.jolt(0.3);
    } else if (e.type === 'fence') {
      stage.topple(e.prop, null);
      const p = props[e.prop];
      fx.burst(v3(p.x, p.y + 0.8, p.z), 16, 3, 4, { kind: 'drop', colour: '#a0683d', size: 0.24, life: 1.4, alpha: 1, gravity: 12, grow: 0 });
      if (!demo && this.camera.position.distanceTo(new THREE.Vector3(p.x, p.y, p.z)) < 50) this.sound.fence(0.8);
    }
  }

  /** Whoever aims at this player and hits laughs at them, but not all the time. */
  private reacts(e: Extract<RaceEvent, { type: 'struck' }>, mine: number, { race, actors }: Playing): void {
    if (e.id !== mine || e.move === 'oil' || e.move === 'fire' || race.time < this.laughsAt || actors.list[e.by].model.root.position.distanceTo(this.camera.position) > NEAR) return;
    this.laughsAt = race.time + LAUGHS;
    actors.bubbles.show(e.by, 'laughs');
  }

  /** Somebody uses their special move. */
  private moved(e: Extract<RaceEvent, { type: 'move' }>, me: boolean, on: Playing): void {
    const { race } = on;
    const { fx } = on.stage;
    const v = race.racers[e.id].vehicle;
    this.sound.move(e.move, this.heard(e, on));
    if (e.move === 'missile' || e.move === 'rockets') {
      // Smoke comes out of the back of the tube.
      const tail = add(e.at, rotate(v.rot, v3(0, 1.7, -1.1)));
      const out = v3(-v.fwd.x * 7, 0.8, -v.fwd.z * 7);
      for (let i = 0; i < (this.lean ? 5 : 12); i++) fx.emit(tail, out, { colour: '#cfc8c0', size: 0.9, life: 0.9, alpha: 0.6, grow: 2.4, spread: 1.6 });
      fx.burst(add(e.at, rotate(v.rot, v3(0, 1.6, 0.9))), 8, 3, 2, { kind: 'glow', colour: '#ffb23a', size: 0.7, life: 0.22, alpha: 1, grow: -0.5 });
    } else if (e.move === 'flip') {
      const nose = add(e.at, rotate(v.rot, v3(0, -0.7, v.spec.half.z + FLIP.far / 2)));
      fx.burst(nose, this.lean ? 8 : 18, 6, 4, { colour: '#c9a27c', size: 1.3, life: 0.8, alpha: 0.5, grow: 2.2 });
    } else if (e.move === 'slam') {
      // Dust runs forward along the ground from the nose, as far as the push goes. There is none beside or behind, because nobody there is pushed.
      const foot = add(e.at, rotate(v.rot, v3(0, -0.8, v.spec.half.z)));
      const n = this.lean ? 8 : 18;
      const out = SLAM.far * 1.7;
      for (let i = 0; i < n; i++) {
        const to = (i / (n - 1)) * 2 - 1;
        const way = rotate(v.rot, v3(to * 0.5, 0, 1));
        const from = add(foot, rotate(v.rot, v3(to * (v.spec.half.x + SLAM.wide / 2), 0, 0)));
        fx.emit(from, v3(way.x * out, 1, way.z * out), { colour: '#d9b48c', size: 1.3, life: 0.75, alpha: 0.6, grow: 2.4, spread: 0.6 });
      }
      fx.burst(foot, this.lean ? 6 : 14, 7, 5, { kind: 'drop', colour: '#6b4a30', size: 0.2, life: 0.8, alpha: 1, gravity: 13, grow: 0 });
    } else if (e.move === 'ring') {
      fx.burst(e.at, this.lean ? 10 : 24, 7, 3, { kind: 'glow', colour: '#ff8a1c', size: 0.8, life: 0.4, alpha: 1, grow: -0.6 });
    } else if (e.move === 'hop' || e.move === 'glide') {
      fx.burst(add(e.at, v3(0, -0.6, 0)), this.lean ? 8 : 16, 6, 1.2, { colour: '#d8cfc6', size: 1, life: 0.8, alpha: 0.5, grow: 2.4 });
    }
    if (!me) return;
    this.chase.jolt(e.move === 'slam' ? 0.55 : e.move === 'flip' ? 0.35 : 0.22);
    // Once they have used it, they know the button.
    $('#move').classList.add('known');
    // Whoever has only dropped oil does not know the rocket yet.
    if (e.move === 'missile' || e.move === 'rockets') document.body.classList.add('fired');
  }

  /** The smoke behind missiles and over burning oil that are near enough to be seen. */
  private smoke(dt: number, { stage: { fx }, race }: Playing): void {
    for (const p of race.moves.pools) {
      if (!p.lit || Math.random() > dt * (this.lean ? 1.2 : 3) || this.camera.position.distanceToSquared(p.pos as THREE.Vector3) > 140 ** 2) continue;
      fx.emit(add(p.pos, v3((Math.random() - 0.5) * 3, 1.4, (Math.random() - 0.5) * 3)), v3(0, 3.2, 0), { colour: '#1b1716', size: 1.5, life: 1.9, alpha: 0.5, grow: 2.4 });
    }
    for (const m of race.moves.missiles) {
      if (this.camera.position.distanceToSquared(m.pos as THREE.Vector3) > 140 ** 2) continue;
      // It flies a metre or more in a frame, so the smoke is spread along the way.
      const n = Math.ceil(dt * (this.lean ? 60 : 130));
      for (let i = 0; i < n; i++) {
        const back = dt * (i / n) + 0.7 / Math.hypot(m.vel.x, m.vel.z);
        const at = v3(m.pos.x - m.vel.x * back, m.pos.y - m.vel.y * back, m.pos.z - m.vel.z * back);
        fx.emit(at, v3(0, 0.5, 0), { colour: i % 3 ? '#d6cfc8' : '#8d857e', size: 0.55, life: 0.9, alpha: 0.5, grow: 2.2, spread: 0.5 });
        if (i % 2) fx.emit(at, v3(m.vel.x * 0.5, 0, m.vel.z * 0.5), { kind: 'glow', colour: '#ff9a2e', size: 0.5, life: 0.14, alpha: 1, grow: -0.6, spread: 0.4 });
      }
    }
  }

  /** The button of the special move, the bracket around whoever a missile would hit, and the warning about one. Call it after the camera has moved. */
  trick(dt: number, { race, actors, mine, heist, after }: Playing, behind: boolean): void {
    const { camera } = this;
    const { moves, racers } = race;
    const me = racers[mine];
    // A disaster goes first on the button, and the special move keeps its charge meanwhile.
    const doom = !!race.pickups?.ready(me);
    const ready = moves.ready(me);
    this.show(doom ? DOOMED : SIGN[moveOf(me)]);
    document.body.classList.toggle('holds', me.holds);
    document.body.classList.toggle('doom', doom);
    this.charge((doom ? 1 : me.charge).toFixed(2));
    document.body.classList.toggle('primed', ready || doom);
    if ((this.preyIn -= dt) <= 0) {
      this.preyIn = 0.1;
      this.doomed = !after && !!race.pickups?.threatens(me);
      // Between two rounds of a heist there is nothing to hit, and the table is in the middle.
      const rests = !!heist && heist.game.ended !== null;
      this.prey = !after && !rests && ready && !doom && aims(me) && !behind ? moves.target(me)?.id ?? null : null;
    }
    const aim = $('#aim');
    let seen = this.prey !== null && ready;
    if (seen) {
      this.spot.copy(actors.list[this.prey!].model.root.position);
      const far = this.spot.distanceTo(camera.position);
      camera.updateMatrixWorld();
      this.spot.y += 0.4;
      this.spot.project(camera);
      seen = this.spot.z < 1;
      // As large as the vehicle looks, within reason.
      const size = clamp((screenNow.high * 2.1) / far, 40, 170) / 60;
      if (seen) aim.style.transform = `translate(${((this.spot.x * 0.5 + 0.5) * screenNow.wide).toFixed(1)}px, ${((0.5 - this.spot.y * 0.5) * screenNow.high).toFixed(1)}px) scale(${size.toFixed(2)})`;
    }
    aim.classList.toggle('on', seen);
    aim.classList.toggle('locked', seen && moves.locked(me));
    // In a heist the button asks to be pressed until they have shot once.
    document.body.classList.toggle('aims', seen);
    let chaser = Infinity;
    for (const m of moves.missiles) if (!after && m.at === mine) chaser = Math.min(chaser, camera.position.distanceTo(m.pos as THREE.Vector3));
    if (this.doomed && chaser > 40) chaser = 40;
    document.body.classList.toggle('hunted', chaser < Infinity);
    if (chaser === Infinity) this.warnIn = 0;
    else if ((this.warnIn -= dt) <= 0) {
      // The nearer it is, the faster it beeps.
      this.warnIn = clamp(chaser / 130, 0.09, 0.4);
      this.sound.beep(0.4);
    }
  }

  /** Puts a warning on the screen for a moment. */
  private shout(words: string): void {
    const e = $('#wow');
    e.textContent = words;
    e.getAnimations().forEach((a) => a.cancel());
    e.animate([{ opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1.12, offset: 0.12 }, { opacity: 1, scale: 1, offset: 0.7 }, { opacity: 0, scale: 1 }], { duration: 2600, easing: 'ease-out' });
  }

  /** Which wheels of whom were in a puddle in the last frame, as bits. */
  private readonly soaked = new Map<number, number>();
  /** Puddles: each tyre cuts a sheet of water out of them to both sides, the more the faster, and the first touch throws up the most. */
  private puddles(dt: number, r: Racer, on: Playing): void {
    const v = r.vehicle;
    const was = this.soaked.get(r.id) ?? 0;
    const pace = Math.hypot(v.expected.x, v.expected.z);
    let now = 0;
    v.wheels.forEach((w, i) => void (w.ground && w.spot?.water && (now |= 1 << i)));
    this.soaked.set(r.id, now);
    if (!now || pace < 2) return;
    const { fx, shade } = on.stage;
    const { pos, rot } = seen(r);
    const far = this.camera.position.distanceTo(pos as THREE.Vector3);
    if (far > (this.phone ? 50 : 110)) return;
    const hard = clamp(pace / 32, 0, 1);
    const few = this.lean ? 0.3 : this.phone ? 0.5 : 1;
    const bike = v.kind === 'bike';
    const way = v3(v.expected.x / pace, 0, v.expected.z / pace);
    const [lx, lz] = [way.z, -way.x];
    const heavy = bike ? 0.6 : clamp(v.spec.wheelR / 0.5, 0.8, 1.5);
    v.wheels.forEach((w, i) => {
      // The physics gives a bike two wheels side by side.
      if (!(now & (1 << i)) || (bike && i % 2 && now & (1 << (i - 1)))) return;
      const first = !(was & (1 << i)) && !(bike && was & (1 << (i ^ 1)));
      const hub = add(pos, rotate(rot, v3(bike ? 0 : w.local.x, w.local.y, w.local.z)));
      const y = hub.y - v.spec.wheelR + 0.05;
      const sun = shade.sun(hub.x, y + 1, hub.z);
      if (first || Math.random() < dt * (5 + pace * 0.5)) disturb(hub.x, hub.z, 0.35 + hard * 0.65);
      if (first && !on.demo) this.sound.splash(Math.max(0, 1 - far / 70) ** 2 * (0.35 + hard * 0.65));
      // The back tyres run where the front ones have pushed the water away.
      const part = (w.front ? 1 : 0.55) * few;
      const count = (k: number): number => Math.floor(k * part + Math.random());
      const fly = (s: number, wide: number, up: number, along: number): V3 => v3(way.x * along + lx * s * wide, up, way.z * along + lz * s * wide);
      for (const s of [-1, 1]) {
        const from = (): V3 => {
          const back = Math.random() * pace * dt;
          return v3(hub.x + lx * s * 0.16 - way.x * back, y, hub.z + lz * s * 0.16 - way.z * back);
        };
        for (let n = count(first ? 7 : dt * (22 + 60 * hard)); n > 0; n--) {
          const k = 0.6 + Math.random() * 0.5;
          fx.emit(from(), fly(s, (1.2 + pace * 0.2) * k, (1.3 + pace * 0.15) * k * heavy, pace * (0.3 + Math.random() * 0.25)), { kind: 'sheet', colour: '#dfe9ec', size: (0.55 + hard * 0.95) * heavy, life: 0.5 + hard * 0.28, alpha: 0.9, gravity: 10.5, spread: 0.4, grow: 1.5, sun });
        }
        for (let n = count(first ? 14 : dt * (40 + 170 * hard)); n > 0; n--) {
          const k = 0.35 + Math.random() * 0.95;
          fx.emit(from(), fly(s, (1.5 + pace * 0.24) * k, (1.6 + pace * 0.2) * k * heavy, pace * (0.2 + Math.random() * 0.4)), { kind: 'drop', colour: Math.random() < 0.3 ? '#b9a98e' : '#eaf4f7', size: 0.035 + Math.random() * 0.06, life: 0.9, alpha: 0.95, gravity: 11, spread: 0.9, grow: 0, sun });
        }
        // Fine mist hangs behind for a moment.
        for (let n = count(dt * 26 * hard); n > 0; n--) fx.emit(from(), fly(s, pace * 0.08, 1 + pace * 0.05, pace * 0.3), { colour: '#dfe9ee', size: 0.6, life: 0.7, alpha: 0.2, gravity: 2, grow: 2.2, sun });
      }
    });
  }

  /** Dust, mud and spray from the back wheels of anybody near the camera. */
  trail(dt: number, on: Playing): void {
    const { camera, phone, lean } = this;
    const { race, mine } = on;
    const { fx, shade, track } = on.stage;
    ripple(dt);
    this.smoke(dt, on);
    this.events.tick(on);
    this.sea.tick(on);
    this.rides.tick(dt, on);
    this.rails.tick(dt, on);
    this.burning(dt, on);
    this.plunged(dt, on);
    this.hurt(on);
    this.suffering(dt, on);
    // Weak machines have enough to do without the small splashes.
    const pours = !lean && race.weather?.what === 'rain' ? race.weather.much : 0;
    const lives = hardcoreOf(race);
    for (const r of race.racers) {
      // A ghost leaves nothing behind.
      if (r === race.phantom?.racer) continue;
      const v = r.vehicle;
      const { pos, rot } = seen(r);
      const speed = Math.abs(v.speed);
      this.puddles(dt, r, on);
      if (v.boosting && camera.position.distanceToSquared(pos as THREE.Vector3) < 90 ** 2) {
        // Flames from the back: gold for the strongest boost, and otherwise in the colour of how they play.
        const [dark, bright, hot] = v.blazing ? ['#ff8a00', '#ffd23a', '#fffbe0'] : FLAMES[roleOf(v.fit) ?? 'plain'];
        const lv = v.body.linvel();
        const out = v3(lv.x * PACE - v.fwd.x * 9, lv.y * PACE, lv.z * PACE - v.fwd.z * 9);
        const n = Math.ceil(dt * 150);
        for (let i = 0; i < n; i++) {
          const side = v.kind === 'bike' ? 0 : (i % 2 ? 0.5 : -0.5) * v.spec.half.x;
          const tail = add(pos, rotate(rot, v3(side, v.spec.boxY - 0.15, -v.spec.half.z - 0.2 - Math.random() * 0.9)));
          fx.emit(tail, out, { kind: 'glow', colour: i % 4 < 2 ? dark : bright, size: v.blazing ? 1.2 : 0.95, life: 0.26, alpha: 1, spread: 0.6, grow: -0.6 });
          fx.emit(tail, out, { kind: 'glow', colour: hot, size: 0.5, life: 0.16, alpha: 1, spread: 0.3, grow: -0.5 });
        }
      }
      // Off the gas, what is left in the exhaust of a rally car goes off in short flames.
      if (v.car && r.controls.throttle < 0.2 && speed > 14 && Math.random() < dt * 9 && camera.position.distanceToSquared(pos as THREE.Vector3) < 70 ** 2) {
        const lv = v.body.linvel();
        const tail = add(pos, rotate(rot, v3(0, v.spec.wheelY + 0.05, -v.spec.half.z - 0.15)));
        for (const [colour, size] of [['#ff7a1c', 0.55], ['#fff0c0', 0.28]] as const) fx.emit(tail, v3(lv.x * PACE - v.fwd.x * 6, lv.y * PACE + 0.4, lv.z * PACE - v.fwd.z * 6), { kind: 'glow', colour, size, life: 0.12, alpha: 1, spread: 0.3, grow: -0.4 });
      }
      if (v.fit.engine === 'redline' && (v.heat > 0.15 || v.stalled) && camera.position.distanceToSquared(pos as THREE.Vector3) < 80 ** 2) {
        // The engine glows from red to white, and smokes once it is about to blow.
        const lv = v.body.linvel();
        const from = add(pos, rotate(rot, v3(0, v.spec.boxY + v.spec.half.y + 0.1, v.spec.half.z * 0.45)));
        const heat = v.stalled ? 0 : v.heat;
        for (let i = dt * (lean ? 40 : 90) * heat; i > Math.random(); i--) {
          fx.emit(from, v3(lv.x * PACE, lv.y * PACE + 1.5, lv.z * PACE), { kind: 'glow', colour: heat > 0.8 ? '#ffe9b0' : heat > 0.5 ? '#ff7a1c' : '#ff2408', size: 0.5 + heat * 0.8, life: 0.18, alpha: 1, spread: 0.6, grow: -0.4 });
        }
        if (heat > 0.6 || v.stalled) for (let i = dt * (lean ? 10 : 22); i > Math.random(); i--) fx.emit(from, v3(lv.x * 0.8, 2.6, lv.z * 0.8), { colour: v.stalled ? '#1c1816' : '#6a625c', size: 0.7, life: 0.9, alpha: 0.7, grow: 1.9, spread: 0.4 });
      }
      if (v.jet && camera.position.distanceToSquared(pos as THREE.Vector3) < 90 ** 2) {
        // Two flames point down from the jets.
        const lv = v.body.linvel();
        const down = v3(lv.x * PACE, lv.y * PACE - 9, lv.z * PACE);
        const jets = v.chopper ? PIPES : JETS;
        for (let i = Math.ceil(dt * (lean ? 110 : 220)); i > 0; i--) {
          const from = add(pos, rotate(rot, v3(i % 2 ? jets.x : -jets.x, jets.y - Math.random() * 0.3, jets.z)));
          fx.emit(from, down, { kind: 'glow', colour: i % 4 < 2 ? '#ff7a1c' : '#ffc04a', size: 0.5, life: 0.2, alpha: 1, spread: 0.5, grow: -0.6 });
          fx.emit(from, down, { kind: 'glow', colour: '#fff6d8', size: 0.26, life: 0.12, alpha: 1, spread: 0.2, grow: -0.5 });
        }
      }
      if (v.scorched && Math.random() < dt * (lean ? 30 : 70) && camera.position.distanceToSquared(pos as THREE.Vector3) < 80 ** 2) {
        // The tyres burn.
        const { local } = v.wheels[Math.floor(Math.random() * 4)];
        const at = add(pos, rotate(rot, v3(local.x, local.y, local.z)));
        const lv = v.body.linvel();
        fx.emit(at, v3(lv.x * 0.7, 1.8, lv.z * 0.7), { kind: 'glow', colour: Math.random() < 0.6 ? '#ff7a1c' : '#ffc04a', size: 0.6, life: 0.3, alpha: 1, spread: 0.6, grow: -0.6 });
        // The smoke gets thicker and blacker until they pop.
        const burnt = race.moves.burnt(r);
        if (Math.random() < 0.3 + burnt * 0.4) fx.emit(at, v3(lv.x * 0.3, 1.9, lv.z * 0.3), { colour: '#1c1918', size: 0.7 + burnt * 0.5, life: 1.1, alpha: 0.35 + burnt * 0.35, grow: 2 });
      }
      if (v.flat && v.grounded && speed > 3 && camera.position.distanceToSquared(pos as THREE.Vector3) < 80 ** 2) {
        // Bare rims throw sparks.
        const lv = v.body.linvel();
        for (let i = dt * (lean ? 60 : 200); i > Math.random(); i--) {
          const { local } = v.wheels[Math.floor(Math.random() * 4)];
          const at = add(pos, rotate(rot, v3(local.x, local.y - v.spec.wheelR * 0.55, local.z)));
          const hot = Math.random() < 0.3;
          fx.emit(at, v3(lv.x * 0.6, 4.6, lv.z * 0.6), hot
            ? { kind: 'glow', colour: '#ff8a1c', size: 0.5, life: 0.25, alpha: 1, gravity: 13, spread: 1.4, grow: -0.4 }
            : { kind: 'drop', colour: Math.random() < 0.6 ? '#fff3b8' : '#ff7a12', size: 0.26, life: 0.6, alpha: 1, gravity: 13, spread: 2.4, grow: -0.4 });
          if (Math.random() < 0.12) fx.emit(at, v3(lv.x * 0.25, 1.2, lv.z * 0.25), { colour: '#3a3533', size: 0.8, life: 0.8, alpha: 0.45, grow: 2 });
        }
      }
      if (pours && v.sky < 1 && camera.position.distanceToSquared(pos as THREE.Vector3) < 26 ** 2) {
        // The rain bounces off whatever is on top. The drops fly along with the vehicle, so that they stay beside it.
        const { half, boxY } = v.spec;
        const lv = v.body.linvel();
        for (let i = dt * 70 * pours; i > Math.random(); i--) {
          const at = add(pos, rotate(rot, v3((Math.random() * 2 - 1) * half.x, boxY + half.y + 0.06, (Math.random() * 2 - 1) * half.z)));
          fx.emit(at, v3(lv.x * 0.9, Math.max(0, lv.y) + 1.3, lv.z * 0.9), { kind: 'drop', colour: '#dcebf5', size: 0.1, life: 0.3, alpha: 0.6, gravity: 10, spread: 1.1, grow: 0 });
        }
      }
      if (v.oiled && v.grounded && speed > 3 && Math.random() < dt * (lean ? 20 : 45) && camera.position.distanceToSquared(pos as THREE.Vector3) < 80 ** 2) {
        // The tyres throw off the oil.
        const { local } = v.wheels[Math.floor(Math.random() * 4)];
        const lv = v.body.linvel();
        fx.emit(add(pos, rotate(rot, v3(local.x, local.y - 0.2, local.z))), v3(lv.x * 0.6, 2.4, lv.z * 0.6), { kind: 'drop', colour: '#0b090a', size: 0.15, life: 0.7, alpha: 1, gravity: 12, spread: 1.6, grow: 0 });
      }
      if (moveOf(r) === 'oil' && r.used < OIL.seconds && v.crewed && camera.position.distanceToSquared(pos as THREE.Vector3) < 90 ** 2) {
        // It pours out of the valve at the back.
        const from = add(pos, rotate(rot, v3(0, 0.35, -v.spec.half.z - 0.1)));
        const lv = v.body.linvel();
        for (let i = Math.ceil(dt * (lean ? 50 : 110)); i > 0; i--) fx.emit(from, v3(lv.x * 0.75, 0.6, lv.z * 0.75), { kind: 'drop', colour: i % 3 ? '#0b090a' : '#2a1c12', size: 0.26, life: 0.6, alpha: 1, gravity: 12, spread: 1.8, grow: 0 });
      }
      const life = race.teams?.lives[r.id];
      if (life && !life.out && life.health <= FIGHT.smoke && Math.random() < dt * (phone ? 8 : 16) && camera.position.distanceToSquared(pos as THREE.Vector3) < 90 ** 2) {
        // It will not take much more.
        fx.emit(add(pos, rotate(rot, v3(0, v.spec.boxY + 0.4, v.spec.half.z * 0.5))), v3(0, 2.2, 0), { colour: '#2b2726', size: 0.8, life: 1.3, alpha: 0.5, grow: 2 });
      }
      if (lives?.last(r) && v.crewed && !r.burn && camera.position.distanceToSquared(pos as THREE.Vector3) < 110 ** 2) {
        // The next accident is the last one. The smoke comes from the engine and goes along with them for a while, because puffs near the camera fade.
        const lv = v.body.linvel();
        const from = add(pos, rotate(rot, v3(0, v.spec.boxY + v.spec.half.y, v.spec.half.z * 0.55)));
        for (let i = dt * (phone || lean ? 14 : 24); i > Math.random(); i--) fx.emit(from, v3(lv.x * 0.86, Math.max(0, lv.y) + 3, lv.z * 0.86), { colour: Math.random() < 0.6 ? '#14100f' : '#3a3330', size: 0.75, life: 1, alpha: 1, grow: 1.8, spread: 0.5 });
      }
      if (race.infected?.sick(r) && !race.infected.out(r) && Math.random() < dt * (phone ? 5 : 12) && camera.position.distanceToSquared(pos as THREE.Vector3) < 110 ** 2) {
        fx.emit(add(pos, rotate(rot, v3(0, v.spec.boxY, -v.spec.half.z))), v3(-v.fwd.x * 2, 1.6, -v.fwd.z * 2), TOXIC);
      }
      if (v.lost === ALL && r.ragdoll && Math.random() < dt * (phone ? 14 : 26) && camera.position.distanceToSquared(pos as THREE.Vector3) < 90 ** 2) {
        // A wreck smokes, and a flame licks out of it now and then.
        const from = add(pos, rotate(rot, v3(0, v.spec.boxY + 0.3, v.spec.half.z * 0.6)));
        fx.emit(from, v3(0, 2.6, 0), { colour: Math.random() < 0.6 ? '#2b2726' : '#57504c', size: 1.1, life: 1.8, alpha: 0.6, grow: 2.4 });
        if (Math.random() < 0.4) fx.emit(from, v3(0, 2, 0), { kind: 'glow', colour: '#ff8a1c', size: 0.4, life: 0.35, alpha: 1, grow: -0.6 });
      }
      if (v.crewed && v.lost && speed > 3 && Math.random() < dt * 110 && camera.position.distanceToSquared(pos as THREE.Vector3) < (phone ? 45 : 80) ** 2) {
        // The bare axle strikes sparks from the road.
        const stump = v.wheels.find((w, i) => w.ground && v.lost & (1 << i));
        if (stump) {
          const at = add(pos, rotate(rot, v3(stump.local.x, stump.local.y - 0.25, stump.local.z)));
          fx.emit(at, v3(-v.fwd.x * speed * 0.2, 2 + speed * 0.06, -v.fwd.z * speed * 0.2), { kind: 'glow', colour: Math.random() < 0.5 ? '#ffcf5a' : '#ff9a2e', size: 0.2, life: 0.5, alpha: 1, gravity: 12, spread: 2, grow: 0 });
        }
      }
      if (speed < 5 || !v.grounded || camera.position.distanceToSquared(pos as THREE.Vector3) > (phone ? 60 : 130) ** 2) continue;
      const which = 2 + Math.floor(Math.random() * 2);
      const wheel = v.wheels[which];
      if (!wheel.ground || v.lost & (1 << which)) continue;
      const p = add(pos, rotate(rot, v3(wheel.local.x, wheel.local.y - v.spec.wheelR * 0.8, wheel.local.z - 0.2)));
      const back = v3(-v.fwd.x * speed * 0.16, 0.9 + speed * 0.03, -v.fwd.z * speed * 0.16);
      const rate = (r.id === mine ? 60 : 34) * (0.35 + speed / 32 + v.sliding);
      if (Math.random() > rate * dt) continue;
      const sun = shade.sun(p.x, p.y + 0.8, p.z);
      // Water keeps the dust down.
      if (wheel.spot?.water) continue;
      const wave = SeaSign.wet(on, r.id);
      if (v.inWater || wave) {
        p.y = wave ? pos.y : WATER_Y + 0.1;
        // Water is thrown out to both sides, with mist behind and a trail of foam left on the surface.
        for (const s of [-1, 1]) {
          const wide = speed * (0.12 + Math.random() * 0.22) * s;
          const from = add(p, v3(v.fwd.z * s * 0.4, 0, -v.fwd.x * s * 0.4));
          const out = v3(v.fwd.x * speed * 0.25 + v.fwd.z * wide, 1.8 + speed * 0.16 * Math.random(), v.fwd.z * speed * 0.25 - v.fwd.x * wide);
          fx.emit(from, out, { kind: 'drop', colour: '#eefbff', size: 0.13, life: 0.8, alpha: 0.95, gravity: 12, grow: 0, sun });
          fx.emit(from, out, { kind: 'drop', colour: '#8fdcf0', size: 0.09, life: 0.8, alpha: 0.9, gravity: 12, spread: 1.6, grow: 0, sun });
          fx.emit(from, out, { colour: '#f0fbff', size: 0.8, life: 0.7, alpha: 0.75, gravity: 7, grow: 1.6, sun });
        }
        if (!wave && Math.random() < 0.4) fx.emit(v3(p.x, WATER_Y + 0.03, p.z), v3(0, 0, 0), { kind: 'foam', colour: '#f2fcff', size: 1.5, life: 2.4, alpha: 0.85, grow: 1.2, sun });
      } else if (race.weather?.what === 'rain' && race.weather.much > 0.6 && v.sky < 1 && v.mud < 0.4) {
        // Spray hangs behind everybody on a wet road.
        fx.emit(p, v3(back.x * 1.6, 1.6 + speed * 0.05, back.z * 1.6), { colour: '#c9d6de', size: 0.5 + v.sliding * 0.4, life: 0.6, alpha: 0.2, gravity: 3, grow: 1.8, sun });
        fx.emit(p, v3(back.x, 1.6 + speed * 0.04, back.z), { kind: 'drop', colour: '#dcebf5', size: 0.05, life: 0.5, alpha: 0.5, gravity: 13, spread: 1.6, grow: 0, sun });
      } else if (v.mud > 0.4 || (track.grounds.length && !track.groundOn(pos.x, pos.y, pos.z)?.dust && stickyUnder(track, v) === 'mud')) {
        const up = v3(back.x, 3.4 + speed * 0.08, back.z);
        for (let i = 0; i < 2; i++) fx.emit(p, up, { kind: 'drop', colour: i ? '#5d3419' : '#7a4825', size: 0.15, life: 0.8, alpha: 1, gravity: 13, spread: 1.5, grow: 0, sun });
        fx.emit(p, back, { colour: '#8a5a36', size: 0.8, life: 0.7, alpha: 0.4, sun });
      } else if (track.grounds.length) {
        const { dust, colour } = track.groundOn(pos.x, pos.y, pos.z) ?? { colour: '#8a7a70' };
        // Lumps of snow and grains of sand fly with the cloud.
        const loose = stickyUnder(track, v);
        if (loose === 'snow' || loose === 'sand') for (let i = 0; i < 2; i++) fx.emit(p, v3(back.x, 2.4 + speed * 0.08, back.z), { kind: 'drop', colour: loose === 'snow' ? '#ffffff' : '#c99d58', size: loose === 'snow' ? 0.07 + Math.random() * 0.09 : 0.05, life: 0.8, alpha: 1, gravity: 12, spread: 1.5, grow: 0, sun });
        fx.emit(p, back, { colour: dust ?? colour, size: 0.9 + v.sliding * 0.6, life: 1.2, alpha: 0.36, grow: 2.6, sun });
      } else if (track.map.look === 'carnival') {
        // The pond is so shallow that nobody floats in it, but the water flies.
        const wet = Math.hypot(pos.x - POND.x, (pos.z - POND.z) * POND.flat) < POND.r - 3 && track.floorAt(p.x, p.y + 1, p.z) > p.y - 1.2;
        const corn = !wet && r.route.name.startsWith('main') && r.offTrack < 0 && track.map.fair!.corn.some(([from, to]) => r.s > from && r.s < to);
        if (wet) {
          for (const s of [-1, 1]) {
            const wide = speed * (0.12 + Math.random() * 0.2) * s;
            const out = v3(v.fwd.x * speed * 0.25 + v.fwd.z * wide, 2 + speed * 0.15 * Math.random(), v.fwd.z * speed * 0.25 - v.fwd.x * wide);
            fx.emit(add(p, v3(0, 0.7, 0)), out, { kind: 'drop', colour: s > 0 ? '#bfe9ff' : '#6fb8ff', size: 0.15, life: 0.8, alpha: 0.95, gravity: 12, spread: 1.2, grow: 0, sun });
            fx.emit(add(p, v3(0, 0.7, 0)), out, { colour: '#a9c8f5', size: 0.8, life: 0.7, alpha: 0.5, gravity: 7, grow: 1.6, sun });
          }
        } else if (corn) for (let i = 0; i < 3; i++) fx.emit(p, v3(back.x + (Math.random() - 0.5) * 5, 2.6 + speed * 0.13 * Math.random(), back.z + (Math.random() - 0.5) * 5), { kind: 'drop', colour: ['#fff6da', '#ffe9a8', '#ffdc78'][i], size: 0.2, life: 1, alpha: 1, gravity: 11, spread: 1.6, grow: 0, sun: 1 });
        else {
          // The dust of the fair takes the colour of its lamps.
          fx.emit(p, back, { colour: r.offTrack > 0 ? '#5d7f98' : '#9a8fd0', size: 0.8 + v.sliding * 0.6, life: 1, alpha: 0.26, grow: 2.4, sun });
        }
      } else if (track.map.rail?.coal.some(([from, to]) => r.s > from && r.s < to) && r.route.name.startsWith('main') && r.offTrack < 1) {
        // Lumps of coal fly from the tyres, and black dust hangs behind them.
        for (let i = 0; i < 2; i++) fx.emit(p, v3(back.x + (Math.random() - 0.5) * 6, 2.8 + speed * 0.13 * Math.random(), back.z + (Math.random() - 0.5) * 6), { kind: 'drop', colour: i ? '#17151a' : '#3a363d', size: 0.12 + Math.random() * 0.16, life: 0.9, alpha: 1, gravity: 12, spread: 1.6, grow: 0, sun });
        fx.emit(p, back, { colour: '#39343a', size: 1 + v.sliding * 0.5, life: 1, alpha: 0.4, grow: 2.6, sun });
      } else if (track.map.look === 'coast' || track.map.arena?.look === 'harbour') {
        // Everything is wet, so the wheels throw up mist and drops instead of dust.
        fx.emit(p, back, { colour: '#c3d0d3', size: 0.8 + v.sliding * 0.6, life: 0.7, alpha: 0.24, grow: 2.4, sun });
        if (Math.random() < 0.6) fx.emit(p, v3(back.x, 2.2 + speed * 0.08, back.z), { kind: 'drop', colour: '#dbe7ea', size: 0.09, life: 0.6, alpha: 0.8, gravity: 12, spread: 1.4, grow: 0, sun });
      } else if (track.map.net && !['sand', 'gulch', 'scrap', 'runaway'].includes(track.map.arena?.look ?? track.map.look ?? '')) {
        // Snow flies up in a white cloud with lumps in it, and slush in brown drops.
        const soft = 1 - Math.min(1, v.mud * 2.4);
        const icy = track.surfaceAt(pos.x, pos.y, pos.z) === 'ice';
        fx.emit(p, back, { colour: soft > 0.5 ? '#dfe9f6' : '#b9a898', size: icy ? 0.6 : 0.8 + v.sliding * 0.5, life: icy ? 0.6 : 0.9, alpha: icy ? 0.2 : 0.32, grow: 2.2, sun });
        if (Math.random() < 0.6) fx.emit(p, v3(back.x, 2.4 + speed * 0.08, back.z), { kind: 'drop', colour: soft > 0.5 ? '#ffffff' : '#8d7763', size: 0.13, life: 0.8, alpha: 1, gravity: 12, spread: 1.5, grow: 0, sun });
      } else {
        const green = track.maskAt(pos.x, pos.z, 0) < 0.3 && track.maskAt(pos.x, pos.z, 2) > 0.5;
        fx.emit(p, back, { colour: green ? '#c9bd84' : '#efb986', size: 1.1 + v.sliding * 0.6, life: 1.7, alpha: 0.42, grow: 3.2, sun });
        // Loose dirt that the tyres kick up.
        if (Math.random() < 0.35) fx.emit(p, v3(back.x, 2.2 + speed * 0.07, back.z), { kind: 'drop', colour: green ? '#6d5a2c' : '#a85f33', size: 0.1, life: 0.8, alpha: 1, gravity: 12, spread: 1.3, grow: 0, sun });
      }
    }
  }
}
