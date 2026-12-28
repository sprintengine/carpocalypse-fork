import type * as THREE from 'three';
import { $, minutes, row, set, svg, tell, write } from './arenahud';
import { portraitOf } from './faces';
import { Opening } from './opening';
import { Pointers } from './pointers';
import { livery } from './render/vehicles/livery';
import { screenNow } from './screen';
import { CREWS } from './sim/crew';
import { HEIST, type Heist, type Tally } from './sim/heist';
import type { Race, RaceEvent } from './sim/race';
import type { Tank } from './sim/tank';
import { PACE } from './sim/vehicle';

const TANKER = '<rect x="2" y="9" width="28" height="19" rx="9" /><path d="M3 28h42V22l-5-8h-7v14z" /><circle cx="10" cy="34" r="6" /><circle cx="22" cy="34" r="6" /><circle cx="39" cy="34" r="6" />';
const ICON = {
  /** The own tanker is a tanker, and those of the others are targets, so that nobody mixes them up. */
  own: svg(TANKER),
  target: svg('<path d="M21 1h6v7.3A16 16 0 0 1 39.7 21H47v6h-7.3A16 16 0 0 1 27 39.7V47h-6v-7.3A16 16 0 0 1 8.3 27H1v-6h7.3A16 16 0 0 1 21 8.3zM24 14a10 10 0 1 0 0 20a10 10 0 1 0 0-20z" fill-rule="evenodd" /><circle cx="24" cy="24" r="4.5" />'),
  /** The way to go: a sign that points down at the place. */
  goal: svg('<path d="M24 44L8 24h9V5h14v19h9z" />'),
  /** How much health a hit has cost a tanker. */
  hit: '<b></b>',
};
/** The health is a warning below the first number, and an alarm below the second. The tanker smokes and burns at the same ones. */
export const HURT = { smokes: 0.5, burns: 0.25 };
/** How long big words stay, in milliseconds: the order before a round until the camera is back at the own vehicle, how a round ended until the table comes, which says it as well, and all other news. */
const SAYS = { order: (HEIST.ready / PACE - 1.2) * 1000, end: 1900, news: 2400 };
/** How long the order stays for whoever comes in during a round, in milliseconds. */
const LATE = 2600;
/** The table comes so many seconds after the end of a round, because first they see the explosion. */
const TABLE = 1.7 * PACE;
/** Whoever protects their tanker sees its sign only when it is further away than this, in metres. Right behind it they have it before their eyes. */
const NEAR = 25;
/** The number of a hit stays for so many milliseconds, and is only there within so many metres. Several of them within that time add up, one of so many points jumps out, and less than `least` is nothing to read. */
const NUMBER = { lasts: 1100, near: 160, jumps: 6, least: 4 };
/** Two distances closer to each other than this would run into one another, in pixels, so only the one that matters more stays. */
const APART = 58;
/** The bars and what is below them take this part of the screen. */
const TOP = 0.3;
/** The bars change places at most this often, in milliseconds, so that two who are level do not flicker. */
const SORTS = 700;
/** A tanker that has led for so many milliseconds is news, but only so long after the last time. */
const LEADS = { holds: 1500, again: 14000 };

/** Rockets hit teammates all the time, so that somebody caught one is news only this often, in milliseconds. */
const CAUGHT = 12000;

type Happened = Extract<RaceEvent, { type: 'tanker' | 'round' | 'push' }>;
/** What to say in the middle of the screen. */
export interface News { text: string; good: boolean; loud: boolean }
/** What somebody does: drive the tanker of their team, protect it, or only attack the others once it is gone. */
export type Job = 'drives' | 'guards' | 'hunts';
/** What each of them has to do, in big words before the round, and in a few on the sign that stays. */
export const ORDERS: Record<Job, { order: string; sign: string }> = {
  drives: { order: 'You drive the tanker!\nFirst to the green light wins', sign: 'First to the green light!' },
  guards: { order: 'Protect your tanker!\nBlow up the others', sign: 'Protect yours, blow up the others' },
  hunts: { order: 'Blow up the others!', sign: 'Blow up the others' },
};
/** What the words need to know about a match. */
export interface Told {
  tanks: readonly Pick<Tank, 'driver' | 'next' | 'jeep' | 'fate' | 'last' | 'passed'>[];
  why: Heist['why'];
  took: number | null;
  side: (id: number) => number;
}
export const told = (race: Race, game: Heist): Told => ({ tanks: game.tanks, why: game.why, took: game.took, side: (id) => game.side(race.racers[id]) });
export const jobOf = (id: number, { tanks, side }: Told): Job => {
  const { driver, jeep, fate } = tanks[side(id)];
  return driver === id && !jeep ? 'drives' : fate === 'blown' ? 'hunts' : 'guards';
};
const teamName = (team: number): string => CREWS[team].name;

/** What to say to `mine` about something that happened. It is null when the marks and the bars say enough. */
export function newsOf(e: Happened, mine: number, game: Told, nameOf: (id: number) => string, checkpoints: number): News | null {
  const [team, own] = [game.side(e.id), game.side(mine)];
  const ours = team === own;
  const drives = jobOf(mine, game) === 'drives';
  if (e.type === 'push') return e.id === mine ? { text: 'Push!', good: true, loud: false } : drives && ours ? { text: 'Your team pushes you!', good: true, loud: false } : null;
  if (e.type === 'round') {
    if (e.what === 'begins') return { text: ORDERS[jobOf(mine, game)].order, good: true, loud: true };
    return game.why === 'late' ? { text: 'Out of time!', good: game.took === own, loud: true } : null;
  }
  if (e.what === 'saved') return e.id === mine ? { text: 'You caught a rocket!', good: true, loud: false } : drives && ours ? { text: `${nameOf(e.id)} caught a rocket for you`, good: true, loud: false } : null;
  if (e.what === 'passed') {
    const left = checkpoints - game.tanks[team].passed + 1;
    return e.id === mine ? { text: left > 1 ? `${left} green lights to go` : 'The last green light!', good: true, loud: false } : null;
  }
  if (e.what === 'home') return { text: e.id === mine ? 'You made it!' : ours ? 'Your tanker made it!' : `${teamName(team)}'s tanker made it!`, good: ours, loud: true };
  if (ours) return { text: 'Your tanker is gone!', good: false, loud: true };
  return { text: game.tanks[team].last === mine ? `You blew up ${teamName(team)}'s tanker!` : `${teamName(team)}'s tanker is gone!`, good: true, loud: true };
}

/** What the table says after a round: which team has won it, why, and what this player does next. */
export function endOf(mine: number, game: Told, nameOf: (id: number) => string): { won: string; good: boolean; why: string; next: string } {
  const { tanks, side } = game;
  const took = game.took ?? 0;
  const good = took === side(mine);
  const { driver } = tanks[took];
  const { next } = tanks[side(mine)];
  const furthest = good ? 'Yours got furthest' : `${teamName(took)}'s got furthest`;
  return {
    won: good ? 'Your team wins the round!' : `${teamName(took)} wins the round!`,
    good,
    why: game.why === 'home' ? `${driver === mine ? 'You were' : `${nameOf(driver)} was`} first at the green light` : game.why === 'late' ? `Out of time. ${furthest}` : `All four blew up. ${furthest}`,
    next: next < 0 ? 'That was the last round' : next === mine ? 'Next: you drive the tanker!' : `Next: ${nameOf(next)} drives your tanker`,
  };
}

/** Why the first team has won the match although another one has won as many rounds, or nothing when the rounds say it all. */
export function tieOf(table: readonly number[], tally: readonly Tally[]): string {
  const [a, b] = table.map((team) => tally[team]);
  if (a.won !== b.won) return '';
  return `${a.won} : ${b.won}, but ${teamName(table[0])} ${a.metres !== b.metres ? 'got further' : 'has more points'}`;
}

/** Whether this page has to say itself that the first round begins. Alone there is no news about it, because everybody is there from the start. */
export const opens = (race: Pick<Race, 'judge' | 'time'>, game: Pick<Heist, 'round' | 'from'>): boolean => race.judge && game.round === 1 && race.time < game.from;

/** The bar of one tanker at the top, its sign on the picture, and the number over it when it is hit. */
interface Bar {
  e: HTMLElement;
  place: HTMLElement;
  won: HTMLElement;
  /** How much health it had when somebody last looked, or null until this page knows how the match stands. What it had lost before that is no hit. */
  was: number | null;
  /** The number over it, and until when it stays there. */
  lost: number;
  till: number;
}

/** What people see of a heist: how the four tankers do, the clock, the way to go, and which tanker is whose. */
export class HeistHud {
  /** The way, then a sign for each tanker, and then a number for each of them. */
  private readonly pointers: Pointers;
  private readonly bars: Bar[];
  private readonly own: number;
  /** In which order the bars are, and since when. */
  private order: number[] = [];
  private sortedAt = -Infinity;
  /** Until when words are on the screen that nothing else may take away, and until when the order is. */
  private loudTill = 0;
  private orderTill = 0;
  private readonly touch = document.body.classList.contains('touch');
  private turned = false;
  /** When this player could last drive off. */
  private leftAt = -Infinity;
  /** Whether they have been told about the first round, and what time it was in the race when this was made. */
  private greeted = false;
  private readonly made: number;
  /** Who this page has already told that the tanker can be pushed. Once in a match is enough. */
  private readonly pushed = new Set<number>();
  /** Since when the own tanker leads, and when that was last news. */
  private leads: number | null = null;
  private ledAt = -Infinity;
  private caughtAt = -Infinity;
  /** The round in which it was news that the own tanker burns. */
  private burnt = 0;
  /** What the table between two rounds says. */
  private listed = '';

  constructor(private readonly race: Race, readonly game: Heist, private readonly mine: number, private readonly nameOf: (id: number) => string, private readonly faceOf: (id: number) => string) {
    this.made = race.time;
    this.own = game.side(race.racers[mine]);
    this.pointers = new Pointers([ICON.goal, ...CREWS.map((_, team) => (team === this.own ? ICON.own : ICON.target)), ...CREWS.map(() => ICON.hit)]);
    CREWS.forEach(({ colour }, team) => {
      const { e } = this.pointers.all[1 + team];
      e.className = team === this.own ? 'own' : 'target';
      e.style.setProperty('--team', colour);
    });
    document.body.classList.add('heist');
    document.body.style.setProperty('--own', CREWS[this.own].colour);
    this.bars = CREWS.map(({ name, colour }, team) => {
      const e = document.createElement('div');
      e.className = team === this.own ? 'mine' : '';
      e.style.setProperty('--team', colour);
      e.innerHTML = '<b></b><p><em></em><i></i><span></span></p><u></u>';
      set(e.querySelector('span')!, team === this.own ? 'You' : name);
      // One light for each round.
      const won = e.querySelector('u')!;
      won.append(...Array.from({ length: HEIST.rounds }, () => document.createElement('s')));
      return { e, place: e.querySelector('b')!, won, was: null, lost: 0, till: 0 };
    });
    $('#haul').replaceChildren(...this.bars.map((b) => b.e), document.createElement('time'));
    $('#tally').replaceChildren();
    $('#tally').hidden = true;
  }

  dispose(): void {
    document.body.classList.remove('heist', 'hauls');
    document.body.style.removeProperty('--own');
    this.pointers.dispose();
    $('#haul').replaceChildren();
    $('#tally').replaceChildren();
    $('#told').textContent = '';
  }

  private get told(): Told {
    return told(this.race, this.game);
  }

  private get job(): Job {
    return jobOf(this.mine, this.told);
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
    const down = me.wait || (me.ragdoll ? HEIST.wait - me.ragdoll.age : 0);
    return down > 0 && this.game.ended === null ? String(Math.ceil(down / PACE)) : '';
  }

  get result(): string {
    const [first] = this.game.table;
    return !this.game.done ? '' : first === this.own ? 'You win' : `${teamName(first)} wins`;
  }

  /** Call this once per frame, after the camera has moved. */
  draw(camera: THREE.PerspectiveCamera): void {
    const { race, game, mine, job } = this;
    const drives = job === 'drives';
    const now = performance.now();
    // Not before the race moves: it waits while a phone is upright, and nobody would see the words by then.
    if (!this.greeted && game.known && race.time > this.made) {
      const begins = { type: 'round', what: 'begins', id: mine, at: race.racers[mine].vehicle.pos } as const;
      if (opens(race, game)) this.happened(begins);
      // Nobody else tells whoever comes in while a round is on what to do.
      else if (!race.judge && race.time > game.from + 1 && game.ended === null) this.command(newsOf(begins, mine, this.told, this.nameOf, 0)!, LATE);
      this.greeted = true;
    }
    document.body.classList.toggle('hauls', drives);
    write('#state', game.ended === null ? ORDERS[job].sign : '');
    const left = Math.ceil(game.rest / PACE);
    write('#haul time', minutes(left));
    $('#haul').classList.toggle('late', left <= 20 && game.ended === null);
    this.sort(now);
    for (const t of game.tanks) this.bar(t, now);
    this.point(camera, now);
    // Without this somebody who took a short cut would wonder why the zone stays shut.
    const missed = drives && game.missed(game.tanks[this.own]);
    if (missed && !this.turned) this.say({ text: 'You missed a green light. Turn round!', good: false, loud: true }, 5200);
    this.turned = missed;
    this.trouble(now);
    this.tally();
  }

  /** The bars stand in the order in which the tankers lead. Before the start they are all level. */
  private sort(now: number): void {
    const { game } = this;
    if (now < this.sortedAt + SORTS && this.order.length) return;
    this.sortedAt = now;
    this.order = (this.race.time < game.from ? game.tanks : game.ranks).map((t) => t.team);
    this.order.forEach((team, i) => {
      const { e, place } = this.bars[team];
      e.style.setProperty('--at', String(i - team));
      set(place, String(i + 1));
    });
  }

  private bar(t: Tank, now: number): void {
    const { game } = this;
    const bar = this.bars[t.team];
    const { e, won } = bar;
    const whole = game.whole(t);
    e.style.setProperty('--health', whole.toFixed(3));
    e.classList.toggle('burns', whole <= HURT.burns && t.fate === null && game.ended === null);
    e.classList.toggle('gone', t.fate === 'blown');
    e.classList.toggle('home', t.fate === 'home');
    [...won.children].forEach((s, i) => s.classList.toggle('won', i < game.tally[t.team].won));
    if (bar.was !== null && whole < bar.was - 0.001) {
      const lost = (bar.was - whole) * HEIST.health;
      const fresh = now > bar.till;
      bar.lost = (fresh ? 0 : bar.lost) + lost;
      bar.till = now + NUMBER.lasts;
      const number = this.pointers.all[1 + CREWS.length + t.team].e.querySelector('b')!;
      set(number, `-${Math.round(bar.lost)}`);
      number.getAnimations().forEach((a) => a.cancel());
      // Whoever presses against it takes a little all the time, so that number only grows and does not jump.
      const jump = fresh || lost > NUMBER.jumps ? [{ opacity: 1, scale: 1.7 }, { opacity: 1, scale: 1, offset: 0.18 }] : [{ opacity: 1, scale: 1 }];
      number.animate([...jump, { opacity: 1, translate: '0 0', offset: 0.65 }, { opacity: 0, translate: '0 -60%' }], { duration: NUMBER.lasts });
      if (lost > NUMBER.jumps) e.animate([{ filter: 'brightness(2.2)' }, { filter: 'none' }], { duration: 340, easing: 'ease-out' });
    }
    bar.was = game.known ? whole : null;
  }

  /** The signs on the picture. */
  private point(camera: THREE.PerspectiveCamera, now: number): void {
    const { race, game, mine, pointers } = this;
    camera.updateMatrixWorld();
    const me = race.racers[mine];
    const { pos } = me.vehicle;
    const drives = this.job === 'drives';
    // The signs would run through the big words, so they wait until those are gone.
    const on = game.ended === null && me.finishedAt === null && !this.opens && now >= this.orderTill;
    // On an upright screen half of a sign is a larger part of the picture.
    const upright = screenNow.wide < screenNow.high;
    // On a phone that lies on its side, the pedals are at both ends.
    const edge = Math.min(0.92, 1 - (this.touch && !upright ? 330 : 84) / screenNow.wide);
    pointers.point(0, pos, game.goal(game.tanks[this.own]).p, on && drives ? 7 : Infinity, camera, edge);
    // Only one target is worth to turn round for: the first one.
    const first = game.ranks.find((t) => t.fate === null && t.team !== this.own);
    for (const t of game.tanks) {
      const { pos: at } = game.at(t).vehicle;
      const ours = t.team === this.own;
      const far = Math.hypot(at.x - pos.x, at.z - pos.z);
      const shown = on && t.fate === null && (ours ? !drives && far > NEAR : true);
      const off = pointers.point(1 + t.team, pos, at, shown ? 4.4 : Infinity, camera, edge);
      if (off && !ours && (drives || t !== first)) pointers.all[1 + t.team].e.hidden = true;
      const hit = now < this.bars[t.team].till && this.bars[t.team].lost >= NUMBER.least && (far < NUMBER.near || ours);
      const number = pointers.all[1 + CREWS.length + t.team];
      // Right beside a tanker its number would be over the bars.
      if (pointers.point(1 + CREWS.length + t.team, at, at, hit ? (ours && drives ? 1.6 : 4.4) : Infinity, camera, edge) || number.y < screenNow.high * TOP) number.e.hidden = true;
    }
    const signs = [0, 1 + this.own, ...game.ranks.filter((t) => t.team !== this.own).map((t) => 1 + t.team)].map((i) => pointers.all[i]).filter((q) => !q.e.hidden && q.far.textContent);
    signs.forEach((q, i) => q.far.classList.toggle('none', signs.some((o, k) => k < i && Math.abs(o.x - q.x) < APART)));
  }

  /** Says when the own tanker burns, and when it takes the lead. */
  private trouble(now: number): void {
    const { race, game } = this;
    const t = game.tanks[this.own];
    const on = game.known && game.ended === null && race.time > game.from + 5 && t.fate === null;
    const drives = this.job === 'drives';
    if (on && game.whole(t) <= HURT.burns && this.burnt !== game.round) {
      this.burnt = game.round;
      this.say({ text: drives ? 'You are burning!' : 'Your tanker is burning!', good: false, loud: true });
    }
    if (!on || game.lead !== t) this.leads = null;
    else if (this.leads === null) this.leads = now;
    else if (this.leads !== Infinity && now > this.leads + LEADS.holds) {
      if (now > this.ledAt + LEADS.again) this.say({ text: drives ? 'You lead!' : 'Your tanker leads!', good: true, loud: false });
      this.ledAt = now;
      this.leads = Infinity;
    }
  }

  /** Something happened: says so. */
  happened(e: Happened): void {
    if (e.type === 'push') {
      const who = e.id === this.mine ? e.id : -1;
      if (this.pushed.has(who) || !newsOf(e, this.mine, this.told, this.nameOf, 0)) return;
      this.pushed.add(who);
    }
    const news = newsOf(e, this.mine, this.told, this.nameOf, this.game.road.haul.checkpoints.length);
    if (!news) return;
    if (e.type === 'tanker' && e.what === 'saved') {
      if (performance.now() < this.caughtAt + CAUGHT) return;
      this.caughtAt = performance.now();
    }
    if (e.type === 'round' && e.what === 'begins') this.command(news, SAYS.order);
    else this.say(news);
  }

  /** There is only one place for words, so small news do not take it from big ones. */
  private say(news: News, stays = news.loud ? SAYS.end : SAYS.news): void {
    const now = performance.now();
    if (now < this.orderTill || (!news.loud && now < this.loudTill)) return;
    if (news.loud) this.loudTill = now + stays;
    tell(news.text, news.good, news.loud, stays);
  }

  private command({ text, good }: News, stays: number): void {
    tell(text, good, true, stays);
    $('#told').classList.add('order');
    this.orderTill = this.loudTill = performance.now() + stays;
  }

  private line(id: number): HTMLElement {
    const r = this.race.racers[id];
    const { paint } = livery(r.colour);
    const dot = portraitOf(this.faceOf(id)) ?? document.createElement('i');
    if (dot instanceof HTMLImageElement) dot.style.setProperty('--paint', paint);
    else dot.style.background = paint;
    return row(id === this.mine ? 'me' : '', dot, this.nameOf(id), String(Math.round(this.game.points[id])));
  }

  /** The four teams with the rounds that they have won, the best one first. The one of this player has a white edge. */
  private chips(): HTMLElement[] {
    const { table, tally } = this.game;
    return table.map((team) => {
      const e = document.createElement('span');
      e.className = `chip${team === this.own ? ' mine' : ''}`;
      e.style.setProperty('--team', CREWS[team].colour);
      e.textContent = `${teamName(team)} ${tally[team].won}`;
      return e;
    });
  }

  /** How the round ended, while everybody rests before the next one. */
  private tally(): void {
    const { race, game, mine } = this;
    const e = $('#tally');
    const on = game.ended !== null && race.time > game.ended + TABLE && race.racers[mine].finishedAt === null;
    e.hidden = !on;
    if (!on) return;
    const { won, good, why, next } = endOf(mine, this.told, this.nameOf);
    // After the last round the match is what counts.
    const then = !game.done ? next : tieOf(game.table, game.tally) || (game.table[0] === this.own ? 'Your team wins the match!' : `${teamName(game.table[0])} wins the match!`);
    const says = JSON.stringify([game.round, won, why, then, game.table]);
    if (says === this.listed) return;
    this.listed = says;
    e.replaceChildren(row(`what ${good ? 'good' : 'bad'}`, won), row('why', why), row('heads', 'Rounds won'), row('score', ...this.chips()), row('next', then));
  }

  /** What the list on the results depends on. */
  get says(): unknown {
    return [this.game.table, this.game.points.map(Math.round)];
  }

  /** Fills the list on the screen after a match: the teams in their order with the rounds that they have won, and what everybody on the own team did. */
  results(list: HTMLElement): void {
    const { table, tally, done } = this.game;
    const tie = done ? tieOf(table, tally) : '';
    const rows = tie ? [row('why', tie)] : [];
    table.forEach((team, i) => {
      const { won } = tally[team];
      const head = row(`team${team === this.own ? ' mine' : ''}`, String(i + 1), teamName(team), won === 1 ? '1 round' : `${won} rounds`);
      head.style.setProperty('--team', CREWS[team].colour);
      rows.push(head);
      if (team === this.own) rows.push(...this.race.standings.filter((r) => this.game.side(r) === team).map((r) => this.line(r.id)));
    });
    list.replaceChildren(...rows);
  }
}
