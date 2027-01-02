import { isWet } from './sim/arena';
import { clock } from './arenahud';
import type { Sound } from './audio';
import { portraitOf } from './faces';
import { paint } from './card';
import { cash } from './garage';
import { CoDriver } from './codriver';
import { rallyLine, RallyHud, type Splits } from './rallyhud';
import type { Minimap } from './minimap';
import type { Playing } from './playing';
import { livery } from './render/models';
import { dial } from './screen';
import { hardcoreOf } from './sim/hardcore';
import { MAPS, type MapId } from './sim/maps';
import { READY, type Race, type Racer } from './sim/race';
import type { Award } from './sim/style';
import { PACE } from './sim/vehicle';
import { TEXT } from './text';

const { race: WORDS, results: AFTER } = TEXT;
const { ending: nth } = WORDS;
const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
/** Puts something on the page, but only when it is not there already. */
export const set = (q: string, html: string): void => {
  const e = $(q);
  if (e.innerHTML !== html) e.innerHTML = html;
};

/** The spare wheel of Hardcore. */
const SPARE = '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="17" /><circle cx="24" cy="24" r="7" /><path d="M24 17V7M24 41V31M17 24H7M41 24H31" /></svg>';

/** What lies over the picture in every race: the place, the lap, the speed and the countdown. After it, the results. */
export class Hud {
  private lastCount = 9;
  private readonly heat = dial('--heat', '#fuel');
  private readonly fuel = dial('--fuel', '#fuel i, #pad .boost i');
  /** What the list on the results says. */
  private listed = '';
  /** Only in a rally. */
  private rally: RallyHud | null = null;
  private codriver: CoDriver | null = null;

  constructor(private readonly sound: Sound, private readonly minimap: Minimap, private readonly nameOf: (id: number) => string, private readonly faceOf: (id: number) => string) {}

  /** Gets ready for a new race, and puts up the loading screen, which says what they play and how to win it. */
  begin(race: Race, map: MapId, splits: Splits | null = null): void {
    const { mode, time } = race;
    this.lastCount = 9;
    this.rally = mode === 'rally' ? new RallyHud(race, splits) : null;
    document.body.classList.toggle('rally', !!this.rally);
    this.codriver = this.rally && new CoDriver(race.track, $('#notes'));
    if (!this.codriver) $('#notes').hidden = true;
    const { name, line } = TEXT.games[mode];
    set('#intro div', `<small>${MAPS[map].name}</small><b>${name}</b><p>${race.phantom ? rallyLine(map) : line}</p>`);
    paint($('#intro'), map);
    document.body.classList.toggle('briefing', time < -READY);
  }

  /** Shows how the race goes for this player. Call it once per frame. */
  tick(on: Playing): void {
    const { race: r, mine, eye, board, plague, last, convoy, heist } = on;
    const me = r.racers[mine];
    // Whoever is out sees how the one in the picture is doing.
    const shown = r.racers[eye];
    document.body.classList.toggle('watching', on.after || me.outAt !== null || eye !== mine);
    const watched = $('#watched b');
    const name = eye === mine ? '' : this.nameOf(eye);
    if (watched.textContent !== name) {
      watched.textContent = name;
      $('#watched small').textContent = name && (document.body.classList.contains('touch') ? WORDS.watchNextTouch : WORDS.watchNext);
    }
    const spares = hardcoreOf(r)?.spares(shown) ?? null;
    $('#spare').hidden = spares === null || shown.outAt !== null;
    if (spares !== null) {
      $('#spare').classList.toggle('none', !spares);
      set('#spare', `${SPARE}<b>${spares}</b>`);
    }
    convoy?.tick(on);
    const place = convoy?.at ?? shown.place;
    // The four teams of a convoy start side by side.
    set('#place', this.rally ? this.rally.place(shown) : convoy && r.time < 0 ? '' : `${place}<small>${nth(place)}</small>`);
    this.codriver?.tick(shown);
    const { track } = on.stage;
    const left = Math.max(0, r.goal - shown.progress);
    set('#lap', last ? (shown.outAt === null ? last.count : '') : !track.round ? WORDS.toGo((left / 1000).toFixed(1)) : r.rules?.endless ? `${Math.max(1, Math.floor(shown.progress / track.length) + 1)}` : WORDS.lap(Math.min(r.laps, Math.max(1, Math.floor(shown.progress / track.length) + 1)), r.laps));
    // How fast they really go. Along the nose alone it would seem to drop in every slide.
    const { x, z } = shown.vehicle.body.linvel();
    set('#speed', `${Math.round(Math.max(Math.abs(shown.vehicle.speed), Math.hypot(x, z)) * 3.6 * PACE)}`);
    this.fuel(me.fuel.toFixed(3));
    document.body.classList.toggle('gold', me.gold > 0);
    document.body.classList.toggle('armed', r.bombs.ready(me));
    document.body.classList.toggle('bombless', !me.armed);
    document.body.classList.toggle('stocked', me.armed && me.spare);
    const { heat, stalled } = me.vehicle;
    document.body.classList.toggle('redhot', heat > 0);
    document.body.classList.toggle('stalled', stalled > 0);
    this.heat(heat.toFixed(2));
    const { lit } = me.vehicle;
    $('#fuel').classList.toggle('lit', lit);
    // Once they have used it, they know the button.
    if (lit) $('#fuel').classList.add('known');
    // The loading screen is gone before the countdown, so nothing is in its way.
    document.body.classList.toggle('briefing', r.time < -READY && !on.demo);
    const count = plague ? plague.count : heist ? heist.count : Math.ceil(-r.time / PACE);
    if (count !== this.lastCount && count <= 3 && count >= 0) {
      if (count) this.sound.beep();
      // Whoever comes later has missed the start.
      else if (this.lastCount < 9) this.sound.go();
      this.lastCount = count;
    }
    const said = convoy ? convoy.big : heist ? heist.big : last?.big(on, (n) => `${n}${nth(n)}`) ?? null;
    $('#big').classList.toggle('words', !!board?.result || (!!(last ?? heist ?? this.rally) && me.finishedAt !== null));
    const out = r.teams?.lives[mine].out ?? 0;
    // The place is on the results.
    if (on.after) set('#big', '');
    else if (said !== null) set('#big', said);
    else if (this.rally && me.finishedAt !== null) set('#big', this.rally.big(me));
    else if (plague) set('#big', me.finishedAt === null ? plague.big : plague.result || `${me.place}${nth(me.place)}`);
    else if (board && r.teams && (out || me.finishedAt !== null)) set('#big', me.finishedAt !== null ? board.result : String(Math.ceil(out / PACE)));
    else if (me.outAt !== null) set('#big', r.time - me.outAt < 2 * PACE ? `${me.place}${nth(me.place)}` : '');
    else set('#big', me.wait && me.finishedAt === null ? String(Math.ceil(me.wait / PACE)) : r.time < 0 && count <= 3 ? String(count) : me.finishedAt !== null ? `${me.place}${nth(me.place)}` : '');
    this.minimap.draw(on);
  }

  /** What a rally says about how it went. Call it once, because it keeps the time. */
  timed({ race, mine }: Playing, map: MapId): string[] {
    return this.rally?.says(race.racers[mine], map) ?? [];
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
    const until = race.rules?.endless ? (r: Racer): number | null => r.finishedAt ?? r.outAt : (r: Racer): number | null => r.finishedAt ?? (r === race.phantom?.racer ? race.phantom.time : null);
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
      const cells = [String(r.place), this.nameOf(r.id), at !== null ? clock(at / PACE) : lives && r.outAt !== null ? WORDS.toGo((Math.max(0, r.progress) / 1000).toFixed(1)) : ''].map((t) => {
        const s = document.createElement('span');
        s.textContent = t;
        return s;
      });
      li.append(cells[0], dot, cells[1], cells[2]);
      list.append(li);
    }
  }

  /** Says what this player earned, what some of it was `extra` for, and what people did best. */
  praise({ race, mine }: Playing, won: number, extra: string[], given: Award[] | null): void {
    const wet = isWet(race.track.map.arena);
    const pay = document.createElement('p');
    pay.className = 'pay';
    pay.textContent = AFTER.earned(cash(won));
    const more = extra.map((words) => {
      const p = document.createElement('p');
      p.className = 'me';
      p.textContent = words;
      return p;
    });
    $('#awards').replaceChildren(pay, ...more, ...(given ?? (race.judge ? race.awards : [])).map((a) => {
      const p = document.createElement('p');
      p.className = a.id === mine ? 'me' : '';
      const who = document.createElement('b');
      who.textContent = this.nameOf(a.id);
      p.append(who, ` ${AFTER.did[a.feat === 'lava' && wet ? 'water' : a.feat](a.n)}`);
      return p;
    }));
  }
}
