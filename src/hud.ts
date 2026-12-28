import type { Sound } from './audio';
import { portraitOf } from './faces';
import { cash } from './garage';
import type { Minimap } from './minimap';
import type { Playing } from './playing';
import { livery } from './render/models';
import { dial } from './screen';
import { hardcoreOf } from './sim/hardcore';
import type { Racer } from './sim/race';
import type { Award, Feat } from './sim/style';
import { PACE } from './sim/vehicle';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const nth = (n: number): string => (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
const clock = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
/** Puts something on the page, but only when it is not there already. */
export const set = (q: string, html: string): void => {
  const e = $(q);
  if (e.innerHTML !== html) e.innerHTML = html;
};
const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const DID: Record<Feat, (n: number, icy: boolean) => string> = {
  air: (n) => `flew ${n} m`, slide: (n) => `slid ${n} m`, ram: (n) => `rammed people ${times(n)}`, bomb: (n) => `bombed people ${times(n)}`, move: (n) => `got people with a special move ${times(n)}`,
  lava: (n, icy) => `fell into the ${icy ? 'water' : 'lava'} ${times(n)}`, thrown: (n) => `flew out of the seat ${times(n)}`,
};

/** What lies over the picture in every race: the place, the lap, the speed and the countdown. After it, the results. */
export class Hud {
  private lastCount = 9;
  private readonly fuel = dial('--fuel', '#fuel i, #pad .boost i');
  /** What the list on the results says. */
  private listed = '';

  constructor(private readonly sound: Sound, private readonly minimap: Minimap, private readonly nameOf: (id: number) => string, private readonly faceOf: (id: number) => string) {}

  /** Gets ready for the countdown of a new race. */
  begin(): void {
    this.lastCount = 9;
  }

  /** Shows how the race goes for this player. Call it once per frame. */
  tick(on: Playing): void {
    const { race: r, mine, eye, board, plague, last, convoy, heist } = on;
    const me = r.racers[mine];
    // Whoever is out sees how the one in the picture is doing.
    const shown = r.racers[eye];
    document.body.classList.toggle('watching', on.after || me.outAt !== null || eye !== mine);
    const watched = $('#watched');
    const name = eye === mine ? '' : this.nameOf(eye);
    if (watched.textContent !== name) watched.textContent = name;
    convoy?.tick(on);
    const place = convoy?.at ?? shown.place;
    // The four teams of a convoy start side by side.
    set('#place', convoy && r.time < 0 ? '' : `${place}<small>${nth(place)}</small>`);
    const { track } = on.stage;
    const left = Math.max(0, r.goal - shown.progress);
    set('#lap', last ? (shown.outAt === null ? last.count : '') : !track.round ? `${(left / 1000).toFixed(1)} km` : r.rules?.endless ? `${Math.max(1, Math.floor(shown.progress / track.length) + 1)}` : `${Math.min(r.laps, Math.max(1, Math.floor(shown.progress / track.length) + 1))}/${r.laps}`);
    set('#speed', `${Math.round(Math.abs(shown.vehicle.speed) * 3.6 * PACE)}<small> km/h</small>`);
    this.fuel(me.fuel.toFixed(3));
    document.body.classList.toggle('gold', me.gold > 0);
    document.body.classList.toggle('armed', r.bombs.ready(me));
    document.body.classList.toggle('bombless', !me.armed);
    const { lit } = me.vehicle;
    $('#fuel').classList.toggle('lit', lit);
    // Once they have used it, they know the button.
    if (lit) $('#fuel').classList.add('known');
    const count = plague ? plague.count : heist ? heist.count : Math.ceil(-r.time / PACE);
    if (count !== this.lastCount && count <= 3 && count >= 0) {
      if (count) this.sound.beep();
      // Whoever comes later has missed the start.
      else if (this.lastCount < 9) this.sound.go();
      this.lastCount = count;
    }
    const said = convoy ? convoy.big : heist ? heist.big : last?.big(on, (n) => `${n}${nth(n)}`) ?? null;
    $('#big').classList.toggle('words', !!board?.result || (!!(last ?? heist) && me.finishedAt !== null));
    const out = r.teams?.lives[mine].out ?? 0;
    // The place is on the results.
    if (on.after) set('#big', '');
    else if (said !== null) set('#big', said);
    else if (plague) set('#big', me.finishedAt === null ? plague.big : plague.result || `${me.place}${nth(me.place)}`);
    else if (board && r.teams && (out || me.finishedAt !== null)) set('#big', me.finishedAt !== null ? board.result : String(Math.ceil(out / PACE)));
    else if (me.outAt !== null) set('#big', r.time - me.outAt < 2 * PACE ? 'Out' : '');
    else set('#big', me.wait && me.finishedAt === null ? String(Math.ceil(me.wait / PACE)) : r.time < 0 && count <= 3 ? String(count) : r.time < 0.9 * PACE && r.time >= 0 ? 'Go!' : me.finishedAt !== null ? `${me.place}${nth(me.place)}` : '');
    this.minimap.draw(on);
  }

  /** Lists who came where. */
  results({ race, mine, board, plague, convoy, heist }: Playing, seed: number): void {
    const list = $('#results ol');
    // This runs in every frame, and new pictures would flicker, so the list stays until something in it changes.
    const { flags, hill, infected } = race;
    const says = JSON.stringify([seed, mine, race.standings.map((r) => [r.id, r.finishedAt, r.outAt, this.nameOf(r.id), this.faceOf(r.id)]), flags && [flags.won, flags.score, flags.lives.map((l) => [l.scored, l.sent, l.broke])], hill && [hill.won, hill.lives.map((l) => [Math.floor(l.held), l.broke])], infected?.over, infected?.patients.map((q) => [q.caught, q.stood, Math.floor(q.lasted)]), convoy?.says, heist?.says]);
    if (says === this.listed) return;
    this.listed = says;
    list.classList.toggle('arena', !!board);
    list.classList.toggle('plague', !!plague);
    list.classList.toggle('crews', !!convoy);
    list.classList.toggle('heist', !!heist);
    if (board) return board.results(list);
    if (convoy) return convoy.results(list);
    if (heist) return heist.results(list);
    list.innerHTML = '';
    // Without a finish line, what counts is how long they lasted.
    const until = race.rules?.endless ? (r: Racer): number | null => r.finishedAt ?? r.outAt : (r: Racer): number | null => r.finishedAt;
    // Those who are out are in order by how far they got.
    const lives = hardcoreOf(race);
    for (const r of race.standings) {
      const at = until(r);
      const li = document.createElement('li');
      li.className = r.id === mine ? 'me' : '';
      const { paint } = livery(r.colour);
      const dot = portraitOf(this.faceOf(r.id)) ?? document.createElement('i');
      if (dot instanceof HTMLImageElement) dot.style.setProperty('--paint', paint);
      else dot.style.background = paint;
      const cells = [String(r.place), this.nameOf(r.id), at !== null ? clock(at / PACE) : lives && r.outAt !== null ? `${(Math.max(0, r.progress) / 1000).toFixed(1)} km` : ''].map((t) => {
        const s = document.createElement('span');
        s.textContent = t;
        return s;
      });
      li.append(cells[0], dot, cells[1], cells[2]);
      list.append(li);
    }
  }

  /** Says what this player earned, and what people did best. */
  praise({ race, mine }: Playing, won: number, given: Award[] | null): void {
    const icy = race.track.map.arena?.look === 'ice';
    const pay = document.createElement('p');
    pay.className = 'me';
    pay.textContent = `You earned ${cash(won)}`;
    $('#awards').replaceChildren(pay, ...(given ?? (race.judge ? race.awards : [])).map((a) => {
      const p = document.createElement('p');
      p.className = a.id === mine ? 'me' : '';
      p.textContent = `${this.nameOf(a.id)} ${DID[a.feat](a.n, icy)}`;
      return p;
    }));
  }
}
