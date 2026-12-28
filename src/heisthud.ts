import type * as THREE from 'three';
import { $, minutes, row, set, svg, tell, write } from './arenahud';
import { portraitOf } from './faces';
import { Opening } from './opening';
import { Pointers } from './pointers';
import { livery } from './render/vehicles/livery';
import { dial, screenNow } from './screen';
import { HEIST, SIDES, type Heist } from './sim/heist';
import type { Race, RaceEvent } from './sim/race';
import { clamp } from './sim/noise';
import { teamOf, type Team } from './sim/teams';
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
/** Whoever protects the tanker sees its sign only when it is further away than this, in metres. Right behind it they have it before their eyes. */
const NEAR = 25;
/** With more lines than this on the results they are smaller. */
const MANY = 15;
/** The number of a hit stays for so many milliseconds. Several of them within that time add up. */
const NUMBER = 1100;

type Happened = Extract<RaceEvent, { type: 'tanker' | 'round' | 'push' }>;
/** What to say in the middle of the screen. */
export interface News { text: string; good: boolean; loud: boolean }
/** What somebody does in a round: drive the tanker, protect it, or attack it. */
export type Job = 'drives' | 'guards' | 'attacks';
/** What each of them has to do, in big words before the round, and in a few on the sign that stays. */
export const ORDERS: Record<Job, { order: string; sign: string }> = {
  drives: { order: 'You drive the tanker!\nGet to the green light', sign: 'Get to the green light' },
  guards: { order: 'Protect your tanker!\nPush it from behind', sign: 'Protect your tanker' },
  attacks: { order: 'Blow up their tanker!', sign: 'Blow up their tanker' },
};
export const jobOf = (id: number, driver: number): Job => (id === driver ? 'drives' : teamOf(id) === teamOf(driver) ? 'guards' : 'attacks');

/** What to say to `mine` about something that happened. It is null when the arrow and the bar say enough. */
export function newsOf(e: Happened, mine: number, game: Pick<Heist, 'driver' | 'how' | 'last' | 'passed'>, nameOf: (id: number) => string, checkpoints: number): News | null {
  const job = jobOf(mine, game.driver);
  const ours = job !== 'attacks';
  const drives = job === 'drives';
  if (e.type === 'push') return e.id === mine ? { text: 'Push!', good: true, loud: true } : drives ? { text: 'Your team pushes you!', good: true, loud: false } : null;
  if (e.type === 'round') {
    if (e.what === 'begins') return { text: ORDERS[job].order, good: ours, loud: true };
    return game.how === 'late' ? { text: 'Out of time!', good: !ours, loud: true } : null;
  }
  if (e.what === 'saved') return e.id === mine ? { text: 'You caught a rocket!', good: true, loud: false } : drives ? { text: `${nameOf(e.id)} caught a rocket for you`, good: true, loud: false } : null;
  if (e.what === 'passed') {
    const left = checkpoints - game.passed + 1;
    return drives ? { text: left > 1 ? `${left} green lights to go` : 'The last green light!', good: true, loud: false } : null;
  }
  if (e.what === 'home') return { text: drives ? 'You made it!' : ours ? 'Your tanker made it!' : 'Their tanker got away!', good: ours, loud: true };
  if (ours) return { text: 'Your tanker blew up!', good: false, loud: true };
  return { text: game.last === mine ? 'You blew it up!' : game.last < 0 ? 'Their tanker blew up!' : `${nameOf(game.last)} blew it up!`, good: true, loud: true };
}

/** What the table says after a round: which team has won it, why, and what this player does next. */
export function endOf(mine: number, game: Pick<Heist, 'driver' | 'how' | 'last' | 'next' | 'took'>, nameOf: (id: number) => string): { won: string; good: boolean; why: string; next: string } {
  const { how, driver, last, next, took } = game;
  const who = (id: number): string => (id === mine ? 'You' : nameOf(id));
  const good = took === teamOf(mine);
  const job = jobOf(mine, next);
  return {
    won: good ? 'Your team wins the round!' : `${SIDES[took ?? 0].name} wins the round!`,
    good,
    why: how === 'home' ? `${who(driver)} got to the green light` : how === 'late' ? 'The tanker was too slow' : last < 0 ? 'The tanker blew up' : `${who(last)} blew it up`,
    next: next < 0 ? 'That was the last round' : job === 'drives' ? 'Next: you drive the tanker!' : job === 'guards' ? `Next: you protect the tanker, ${nameOf(next)} drives` : 'Next: you blow up their tanker',
  };
}

/** Why the match ended as it did, or nothing when the rounds say it all. */
export function tieOf(won: Heist['won'], tally: Heist['tally']): string {
  const [a, b] = tally;
  if (won === null || a.won !== b.won) return '';
  return won === 'draw' ? 'Both teams got just as far' : a.metres !== b.metres ? `${a.won} : ${b.won}, but ${SIDES[won].name} got further` : `${a.won} : ${b.won}, but the tankers of ${SIDES[won].name} had more health left`;
}

/** Whether this page has to say itself that the first round begins. Alone there is no news about it, because everybody is there from the start. */
export const opens = (race: Pick<Race, 'judge' | 'time'>, game: Pick<Heist, 'round' | 'from'>): boolean => race.judge && game.round === 1 && race.time < game.from;

/** What people see of a heist: the health of the tanker, the clock, the way to go, and how the two teams stand. */
export class HeistHud {
  private readonly pointers = new Pointers([ICON.goal, ICON.tanker, ICON.hit]);
  private readonly bar: (to: string) => void;
  private readonly trail: (to: string) => void;
  private readonly stops: HTMLElement[];
  /** Null until this page knows how the match stands. What the tanker had lost before that is no hit. */
  private wasLeft: number | null = null;
  /** The number over the tanker, and until when it stays there. */
  private lost = 0;
  private lostTill = 0;
  /** Until when the order is on the screen. */
  private orderTill = 0;
  /** Whose colour the signs of the tanker have. */
  private hauling: number | null = null;
  private readonly touch = document.body.classList.contains('touch');
  private turned = false;
  /** When this player could last drive off. */
  private leftAt = -Infinity;
  /** Whether they have been told about the first round, and what time it was in the race when this was made. */
  private greeted = false;
  private readonly made: number;
  /** Who this page has already told that the tanker can be pushed. Once in a match is enough. */
  private readonly pushed = new Set<number>();
  /** The rounds that each team has won, on the sign at the top. */
  private readonly score: HTMLElement[];
  /** What the table between two rounds says. */
  private listed = '';

  constructor(private readonly race: Race, readonly game: Heist, private readonly mine: number, private readonly nameOf: (id: number) => string, private readonly faceOf: (id: number) => string) {
    this.made = race.time;
    document.body.classList.add('heist');
    $('#haul').innerHTML = `${ICON.tanker}<div><i></i><p></p></div><time></time>`;
    this.bar = dial('--health', '#haul i');
    this.trail = dial('--was', '#haul i');
    this.stops = game.road.haul.checkpoints.map(() => document.createElement('s'));
    $('#haul p').replaceChildren(...this.stops, document.createElement('u'));
    this.score = this.chips();
    $('#earned b').replaceChildren(...this.score);
    $('#tally').replaceChildren();
    $('#tally').hidden = true;
  }

  dispose(): void {
    document.body.classList.remove('heist', 'hauls', 'guards');
    document.body.style.removeProperty('--hauls');
    $('#earned b').replaceChildren();
    this.pointers.dispose();
    $('#tally').replaceChildren();
    $('#told').textContent = '';
  }

  private get job(): Job {
    return jobOf(this.mine, this.game.driver);
  }

  /** The two teams with the rounds that they have won. The one of this player has a white edge. */
  private chips(): HTMLElement[] {
    return SIDES.map(({ name, colour }, team) => {
      const e = document.createElement('span');
      e.className = `chip${team === teamOf(this.mine) ? ' mine' : ''}`;
      e.style.setProperty('--team', colour);
      e.innerHTML = `${name} <u></u>`;
      set(e.children[0], String(this.game.tally[team].won));
      return e;
    });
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
    const down = this.job === 'drives' ? me.wait : me.wait || (me.ragdoll ? HEIST.wait - me.ragdoll.age : 0);
    return down > 0 && this.game.ended === null ? String(Math.ceil(down / PACE)) : '';
  }

  get result(): string {
    const { won } = this.game;
    return won === null ? '' : won === 'draw' ? 'Draw' : won === teamOf(this.mine) ? 'You win' : 'You lose';
  }

  /** Call this once per frame, after the camera has moved. */
  draw(camera: THREE.PerspectiveCamera): void {
    const { race, game, mine, job } = this;
    const drives = job === 'drives';
    const me = race.racers[mine];
    // Not before the race moves: it waits while a phone is upright, and nobody would see the words by then.
    if (!this.greeted && game.known && race.time > this.made) {
      const begins = { type: 'round', what: 'begins', id: game.driver, at: game.tanker.vehicle.pos } as const;
      if (opens(race, game)) this.happened(begins);
      // Nobody else tells whoever comes in while a round is on what to do.
      else if (!race.judge && race.time > game.from + 1 && game.ended === null) this.order(newsOf(begins, mine, game, this.nameOf, this.stops.length)!, LATE);
      this.greeted = true;
    }
    const { classList, style } = document.body;
    classList.toggle('hauls', drives);
    classList.toggle('guards', job === 'guards');
    if (this.hauling !== game.hauls) style.setProperty('--hauls', SIDES[(this.hauling = game.hauls)].colour);
    write('#haul i', job === 'attacks' ? 'Their tanker' : 'Your tanker');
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

    this.score.forEach((e, team) => {
      const won = String(game.tally[team].won);
      if (e.children[0].textContent === won) return;
      set(e.children[0], won);
      e.animate([{ scale: 1.5 }, { scale: 1 }], { duration: 600, easing: 'ease-out' });
    });
    write('#state', ORDERS[job].sign);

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
    this.pointers.point(1, pos, at, on && !drives && !early && (job === 'attacks' || Math.hypot(at.x - pos.x, at.z - pos.z) > NEAR) ? 4.4 : Infinity, camera, edge);
    // The number stands above the sign of the tanker. The driver has no such sign, so it is on the tanker itself, away from the one of the next light.
    this.pointers.point(2, at, at, now < this.lostTill ? (drives ? 1.6 : 4.4) : Infinity, camera, edge);
    // Without this somebody who took a short cut would wonder why the zone stays shut.
    if (drives && game.missed && !this.turned) tell('You missed a green light. Turn round!', false, true, 5200);
    this.turned = game.missed;
    this.tally();
  }

  /** Something happened: says so. */
  happened(e: Happened): void {
    if (e.type === 'push') {
      if (this.pushed.has(e.id === this.mine ? e.id : -1)) return;
      if (e.id !== this.mine && this.job !== 'drives') return;
      this.pushed.add(e.id === this.mine ? e.id : -1);
    }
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

  private line(id: number): HTMLElement {
    const r = this.race.racers[id];
    const { paint } = livery(r.colour);
    const dot = portraitOf(this.faceOf(id)) ?? document.createElement('i');
    if (dot instanceof HTMLImageElement) dot.style.setProperty('--paint', paint);
    else dot.style.background = paint;
    return row(id === this.mine ? 'me' : '', dot, this.nameOf(id), String(Math.round(this.game.points[id])));
  }

  /** How the round ended, while everybody rests before the next one. */
  private tally(): void {
    const { race, game, mine } = this;
    const e = $('#tally');
    const on = game.ended !== null && race.time > game.ended + TABLE && race.racers[mine].finishedAt === null;
    e.hidden = !on;
    if (!on) return;
    const { won, good, why, next } = endOf(mine, game, this.nameOf);
    const last = game.won;
    // After the last round the match is what counts.
    const then = last === null ? next : tieOf(last, game.tally) || (last === teamOf(mine) ? 'Your team wins the match!' : `${SIDES[last as Team].name} wins the match!`);
    const own = `You: ${Math.round(game.points[mine])} points`;
    const says = JSON.stringify([game.round, won, why, then, own]);
    if (says === this.listed) return;
    this.listed = says;
    e.replaceChildren(row(`what ${good ? 'good' : 'bad'}`, won), row('why', why), row('score', ...this.chips()), row('own', own), row('next', then));
  }

  /** What the list on the results depends on. */
  get says(): unknown {
    return [this.game.won, this.game.points.map(Math.round)];
  }

  /** Fills the list on the screen after a match: the team that has won, the score, and what everybody did. */
  results(list: HTMLElement): void {
    const { won, tally } = this.game;
    const rows = [row('won', won === null ? '' : won === 'draw' ? 'Draw' : `${SIDES[won].name} wins`)];
    const tie = tieOf(won, tally);
    if (tie) rows.push(row('why', tie));
    for (const team of won === 1 ? [1, 0] : [0, 1]) {
      const head = row(`team${team === teamOf(this.mine) ? ' mine' : ''}`, SIDES[team].name, String(tally[team].won));
      head.style.setProperty('--team', SIDES[team].colour);
      rows.push(head, ...this.race.standings.filter((r) => teamOf(r.id) === team).map((r) => this.line(r.id)));
    }
    list.classList.toggle('many', rows.length > MANY);
    list.replaceChildren(...rows);
  }
}
