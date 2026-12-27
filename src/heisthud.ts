import type * as THREE from 'three';
import { $, minutes, row, set, svg, tell, write } from './arenahud';
import { portraitOf } from './faces';
import { Opening } from './opening';
import { Pointers } from './pointers';
import { livery } from './render/vehicles/livery';
import { dial, screenNow } from './screen';
import { HEIST, WORTH, type Heist } from './sim/heist';
import type { Race, RaceEvent } from './sim/race';
import { clamp } from './sim/noise';
import { PACE } from './sim/vehicle';

const TANKER = '<rect x="2" y="9" width="28" height="19" rx="9" /><path d="M3 28h42V22l-5-8h-7v14z" /><circle cx="10" cy="34" r="6" /><circle cx="22" cy="34" r="6" /><circle cx="39" cy="34" r="6" />';
const ICON = {
  tanker: svg(TANKER),
  /** The way to go: a sign that points down at the place. */
  goal: svg('<path d="M24 44L8 24h9V5h14v19h9z" />'),
  /** How much health a hit has cost the tanker. */
  hit: '<b></b>',
};
/** The health is a warning below the first number, and an alarm below the second. The tanker smokes and burns at the same ones. */
export const HURT = { smokes: 0.5, burns: 0.25 };
/** How long big words stay, in milliseconds: the order before a round until the camera is back at the own vehicle, and how a round ended until the table comes, which says it as well. */
const SAYS = { order: (HEIST.ready / PACE - 1.2) * 1000, end: 1900 };
/** How long the order stays for whoever comes in during a round, in milliseconds. */
const LATE = 2600;
/** The table comes so many seconds after the end of a round, because first they see the explosion. */
const TABLE = 1.7 * PACE;
/** How many lines the table between two rounds has at most, besides the one of this player. */
const TOP = 3;
/** The number of a hit stays for so many milliseconds. Several of them within that time add up. */
const NUMBER = 1100;

type Happened = Extract<RaceEvent, { type: 'tanker' | 'round' }>;
/** What to say in the middle of the screen. */
export interface News { text: string; good: boolean; loud: boolean }

/** What to say to `mine` about something that happened. It is null when the arrow and the bar say enough. */
export function newsOf(e: Happened, mine: number, game: Pick<Heist, 'driver' | 'how' | 'last' | 'passed'>, nameOf: (id: number) => string, checkpoints: number): News | null {
  const drives = game.driver === mine;
  if (e.type === 'round') {
    if (e.what === 'begins') return { text: drives ? 'You drive the tanker!\nGet to the green light' : 'Blow up the tanker!', good: drives, loud: true };
    return game.how === 'late' ? { text: 'Out of time!', good: !drives, loud: true } : null;
  }
  if (e.what === 'passed') {
    const left = checkpoints - game.passed + 1;
    return drives ? { text: left > 1 ? `${left} green lights to go` : 'The last green light!', good: true, loud: false } : null;
  }
  if (e.what === 'home') return drives ? { text: `You made it! +${WORTH.home}`, good: true, loud: true } : { text: 'The tanker got away!', good: false, loud: true };
  if (drives) return { text: 'Your tanker blew up!', good: false, loud: true };
  if (game.last === mine) return { text: `You blew it up! +${WORTH.last}`, good: true, loud: true };
  return { text: game.last < 0 ? 'The tanker blew up!' : `${nameOf(game.last)} blew it up!`, good: true, loud: true };
}

/** What the table says after a round: who has won, why, and who drives the tanker next. */
export function endOf(mine: number, game: Pick<Heist, 'driver' | 'how' | 'last' | 'next'>, nameOf: (id: number) => string): { won: string; good: boolean; why: string; next: string } {
  const { how, driver, last, next } = game;
  const who = (id: number): string => (id === mine ? 'You' : nameOf(id));
  return {
    won: how === 'home' ? 'The tanker wins!' : 'The attackers win!',
    good: (how === 'home') === (driver === mine),
    why: how === 'home' ? `${who(driver)} got to the green light` : how === 'late' ? 'The tanker was too slow' : last < 0 ? 'The tanker blew up' : `${who(last)} blew it up`,
    next: next < 0 ? 'That was the last round' : next === mine ? 'Next: you drive the tanker!' : `Next: ${nameOf(next)} drives the tanker`,
  };
}

/** Whether this page has to say itself that the first round begins. Alone there is no news about it, because everybody is there from the start. */
export const opens = (race: Pick<Race, 'judge' | 'time'>, game: Pick<Heist, 'round' | 'from'>): boolean => race.judge && game.round === 1 && race.time < game.from;

/** What people see of a heist: the health of the tanker, the clock, the way to go, and the points. */
export class HeistHud {
  private readonly pointers = new Pointers([ICON.goal, ICON.tanker, ICON.hit]);
  private readonly bar: (to: string) => void;
  private readonly trail: (to: string) => void;
  private readonly stops: HTMLElement[];
  private shown = 0;
  /** Null until this page knows how the match stands. What the tanker had lost before that is no hit. */
  private wasLeft: number | null = null;
  /** The number over the tanker, and until when it stays there. */
  private lost = 0;
  private lostTill = 0;
  /** Until when the order is on the screen. */
  private orderTill = 0;
  private readonly touch = document.body.classList.contains('touch');
  private turned = false;
  /** When this player could last drive off. */
  private leftAt = -Infinity;
  /** Whether they have been told about the first round, and what time it was in the race when this was made. */
  private greeted = false;
  private readonly made: number;
  /** What the table between two rounds says. */
  private listed = '';

  constructor(private readonly race: Race, readonly game: Heist, private readonly mine: number, private readonly nameOf: (id: number) => string, private readonly faceOf: (id: number) => string) {
    this.made = race.time;
    document.body.classList.add('heist');
    $('#haul').innerHTML = `${ICON.tanker}<div><i>Tanker</i><p></p></div><time></time>`;
    this.bar = dial('--health', '#haul i');
    this.trail = dial('--was', '#haul i');
    this.stops = game.road.haul.checkpoints.map(() => document.createElement('s'));
    $('#haul p').replaceChildren(...this.stops, document.createElement('u'));
    $('#tally').replaceChildren();
    $('#tally').hidden = true;
  }

  dispose(): void {
    document.body.classList.remove('heist', 'hauls');
    this.pointers.dispose();
    $('#tally').replaceChildren();
    $('#told').textContent = '';
  }

  private get drives(): boolean {
    return this.game.driver === this.mine;
  }

  /** The camera is at the tanker, before the round begins. */
  get opens(): boolean {
    return Opening.on(this.game.from - this.race.time);
  }

  /** How many seconds are left until everybody may drive off. */
  get count(): number {
    return Math.ceil(Math.max(0, this.game.from - this.race.time) / PACE);
  }

  /** What stands in the middle of the screen: a count, or who won. */
  get big(): string {
    const { race, mine, count } = this;
    const me = race.racers[mine];
    if (me.finishedAt !== null) return this.result;
    if (count) {
      this.leftAt = race.time;
      return count <= 3 ? String(count) : '';
    }
    if (race.time - this.leftAt < 0.9 * PACE) return 'Go!';
    const down = this.drives ? me.wait : me.wait || (me.ragdoll ? HEIST.wait - me.ragdoll.age : 0);
    return down > 0 && this.game.ended === null ? String(Math.ceil(down / PACE)) : '';
  }

  get result(): string {
    const { place } = this.race.racers[this.mine];
    return place === 1 ? 'You win' : `${place}${['', 'st', 'nd', 'rd'][place] ?? 'th'}`;
  }

  /** Call this once per frame, after the camera has moved. */
  draw(camera: THREE.PerspectiveCamera): void {
    const { race, game, mine, drives } = this;
    const me = race.racers[mine];
    // Not before the race moves: it waits while a phone is upright, and nobody would see the words by then.
    if (!this.greeted && game.known && race.time > this.made) {
      const begins = { type: 'round', what: 'begins', id: game.driver, at: game.tanker.vehicle.pos } as const;
      if (opens(race, game)) this.happened(begins);
      // Nobody else tells whoever comes in while a round is on what to do.
      else if (!race.judge && race.time > game.from + 1 && game.ended === null) this.order(newsOf(begins, mine, game, this.nameOf, this.stops.length)!, LATE);
      this.greeted = true;
    }
    document.body.classList.toggle('hauls', drives);
    const left = Math.ceil(game.left / PACE);
    write('#haul time', minutes(left));
    const { whole } = game;
    this.bar(whole.toFixed(3));
    const haul = $('#haul');
    haul.classList.toggle('late', left <= 20 && game.ended === null);
    haul.classList.toggle('smokes', whole <= HURT.smokes);
    haul.classList.toggle('burns', whole <= HURT.burns);
    const now = performance.now();
    if (this.wasLeft !== null && whole < this.wasLeft - 0.001) {
      haul.animate([{ filter: 'brightness(2.2)', scale: 1.14 }, { filter: 'none', scale: 1 }], { duration: 340, easing: 'ease-out' });
      this.lost = (now < this.lostTill ? this.lost : 0) + (this.wasLeft - whole) * HEIST.health;
      this.lostTill = now + NUMBER;
      const number = this.pointers.all[2].e.querySelector('b')!;
      set(number, `-${Math.round(this.lost)}`);
      number.getAnimations().forEach((a) => a.cancel());
      number.animate([{ opacity: 1, scale: 1.7, translate: '0 0' }, { opacity: 1, scale: 1, translate: '0 0', offset: 0.18 }, { opacity: 1, offset: 0.65 }, { opacity: 0, translate: '0 -60%' }], { duration: NUMBER });
    }
    this.wasLeft = game.known ? whole : null;
    // What has just gone stays white for a moment.
    this.trail((whole + (this.lost / HEIST.health) * clamp((this.lostTill - now) / (NUMBER / 2), 0, 1)).toFixed(3));
    this.stops.forEach((e, i) => e.classList.toggle('done', i < game.passed));

    const points = Math.round(game.points[mine]);
    write('#earned b', String(points));
    write('#state', drives ? 'You drive the tanker' : 'Blow up the tanker');
    if (points > this.shown) $('#earned b').animate([{ scale: 1.5, color: '#ffd21f' }, { scale: 1, color: '#fff' }], { duration: 600, easing: 'ease-out' });
    this.shown = points;

    camera.updateMatrixWorld();
    const { pos } = me.vehicle;
    const on = game.ended === null && me.finishedAt === null;
    const { p } = game.goal;
    // On an upright screen half of a sign is a larger part of the picture.
    const upright = screenNow.wide < screenNow.high;
    // On a phone that lies on its side, the pedals are at both ends.
    const edge = Math.min(0.92, 1 - (this.touch && !upright ? 330 : 84) / screenNow.wide);
    const { pos: at } = game.tanker.vehicle;
    // Its sign would run through the big words, so it waits until they are gone.
    const early = this.opens || now < this.orderTill;
    this.pointers.point(0, pos, p, on && drives && !early ? 7 : Infinity, camera, edge);
    this.pointers.point(1, pos, at, on && !drives && !early ? 4.4 : Infinity, camera, edge);
    // The number stands above the sign of the tanker. The driver has no such sign, so it is on the tanker itself, away from the one of the next light.
    this.pointers.point(2, at, at, now < this.lostTill ? (drives ? 1.6 : 4.4) : Infinity, camera, edge);
    // Without this somebody who took a short cut would wonder why the zone stays shut.
    if (drives && game.missed && !this.turned) tell('You missed a green light. Turn round!', false, true, 5200);
    this.turned = game.missed;
    this.tally();
  }

  /** Something happened: says so. */
  happened(e: Happened): void {
    const news = newsOf(e, this.mine, this.game, this.nameOf, this.stops.length);
    if (!news) return;
    const order = e.type === 'round' && e.what === 'begins';
    if (order) this.order(news, SAYS.order);
    else tell(news.text, news.good, news.loud, news.loud ? SAYS.end : 2600);
  }

  private order({ text, good }: News, stays: number): void {
    tell(text, good, true, stays);
    $('#told').classList.add('order');
    this.orderTill = performance.now() + stays;
  }

  private line(id: number, place: number): HTMLElement {
    const r = this.race.racers[id];
    const { paint } = livery(r.colour);
    const dot = portraitOf(this.faceOf(id)) ?? document.createElement('i');
    if (dot instanceof HTMLImageElement) dot.style.setProperty('--paint', paint);
    else dot.style.background = paint;
    return row(id === this.mine ? 'me' : '', String(place), dot, this.nameOf(id), String(Math.round(this.game.points[id])));
  }

  /** The best ones so far, while everybody rests between two rounds. */
  private tally(): void {
    const { race, game, mine } = this;
    const e = $('#tally');
    const on = game.ended !== null && race.time > game.ended + TABLE && race.racers[mine].finishedAt === null;
    e.hidden = !on;
    if (!on) return;
    const all = race.standings.map((r, i) => ({ id: r.id, place: i + 1 }));
    const top = all.filter((r) => r.place <= TOP || r.id === mine);
    const says = JSON.stringify([game.round, game.next, top.map((r) => [r, Math.round(game.points[r.id])])]);
    if (says === this.listed) return;
    this.listed = says;
    const { won, good, why, next } = endOf(mine, game, this.nameOf);
    e.replaceChildren(row(`what ${good ? 'good' : 'bad'}`, won), row('why', why), ...top.map((r) => this.line(r.id, r.place)), row('next', next));
  }

  /** What the list on the results depends on. */
  get says(): unknown {
    return this.game.points.map(Math.round);
  }

  /** Fills the list on the screen after a match. */
  results(list: HTMLElement): void {
    const all = this.race.standings;
    list.replaceChildren(row('won', all[0].id === this.mine ? 'You win' : `${this.nameOf(all[0].id)} wins`), ...all.map((r, i) => this.line(r.id, i + 1)));
  }
}

