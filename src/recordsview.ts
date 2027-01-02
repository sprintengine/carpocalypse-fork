/** The screen with the leaderboards, and with the page of everybody on them. The browser only loads it when somebody opens it. */
import './records.css';
import { paint, piece } from './card';
import { Graph, ticksOf, type Plot } from './graph';
import { addressOf, ENOUGH, ORDERS, sameAs, SPANS, TIMED, type Line, type Order, type Rank } from './net/score';
import { isNamed } from './net/tally';
import { curve, daily, favourite, groups, LAST, METRICS, only, ownRaces, sum, type Filter, type Metric, type Sum } from './records';
import { CAST } from './sim/cast';
import { isRallyCar } from './sim/rallycars';
import { MAP_IDS, MAPS, mapsFor, MODES, type MapId, type Mode } from './sim/maps';
import { KINDS, type VehicleKind } from './sim/vehicle';
import { TEXT } from './text';

const { records: SAYS, race: { ending } } = TEXT;
const TABS = ['all', 'own'] as const;
type Tab = (typeof TABS)[number];
/** How long an answer of the server is good for, in milliseconds. */
const GOOD = 30_000;
/** How many of the newest races a page lists. */
const NEWEST = 25;

const gameOf = (mode: string): string => TEXT.games[mode as Mode]?.name ?? mode;
const mapOf = (map: string): string => MAPS[map as MapId]?.name ?? map;
const kindOf = (kind: string): string => (isRallyCar(kind) ? TEXT.cars[kind] : TEXT.vehicles[kind as VehicleKind])?.name ?? kind;
const percent = (part: number): string => `${Math.round(part * 100)}%`;
const nth = (n: number): string => `${n}${ending(n)}`;
const tenth = (n: number): string => (Math.round(n * 10) / 10).toString();
/** Two people are often less than a tenth of a second apart. */
const lap = (t: number): string => {
  const all = Math.round(t * 100);
  return `${Math.floor(all / 6000)}:${((all % 6000) / 100).toFixed(2).padStart(5, '0')}`;
};
const dayOf = (at: number, bots = false): string => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(bots ? { timeZone: 'UTC' } : {}) });

function box(className: string, ...inside: (Node | string)[]): HTMLElement {
  const e = document.createElement('div');
  e.className = className;
  e.append(...inside);
  return e;
}
function button(text: string, press: () => void, className = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.className = className;
  b.addEventListener('click', press);
  return b;
}
/** A share, as a number and as a bar. */
function share(part: number): HTMLElement {
  const e = box('share', piece('b', percent(part)), document.createElement('i'));
  e.style.setProperty('--part', percent(part));
  return e;
}
/** The sign beside the name of a bot. */
const sign = (): HTMLElement => {
  const e = piece('i', '');
  e.className = 'bot';
  e.role = 'img';
  e.ariaLabel = e.title = SAYS.bot;
  return e;
};
const named = (r: Rank): Node => {
  const e = document.createDocumentFragment();
  e.append(Object.assign(piece('span', r.name), { className: 'who' }), ...(r.bot ? [sign()] : []));
  return e;
};
const thumb = (map: string): HTMLElement => {
  const e = piece('i', '');
  e.className = 'thumb';
  paint(e, map as MapId);
  return e;
};
/** A heading and lines under it, each with the same cells. Whoever listens to the page hears a table. */
function table(className: string, heads: string[], rows: { cells: (Node | string)[]; press?: () => void; className?: string }[]): HTMLElement {
  const row = (cells: (Node | string)[], role: string): HTMLElement[] => cells.map((c) => {
    const e = piece('span', '');
    e.role = role;
    e.append(c);
    return e;
  });
  const list = box(`table ${className}`);
  list.role = 'table';
  const head = box('head', ...row(heads, 'columnheader'));
  head.role = 'row';
  list.append(head, ...rows.map(({ cells, press, className: also = '' }) => {
    const inside = row(cells, 'cell');
    const line = box(`line ${also}`, ...inside);
    line.role = 'row';
    if (press) {
      // The name is the button, and the whole line counts as part of it.
      const name = inside[className.startsWith('ranks') ? 1 : 0];
      const b = button('', press);
      b.append(...name.childNodes);
      name.append(b);
      line.classList.add('press');
      line.addEventListener('click', (e) => e.target !== b && !b.contains(e.target as Node) && press());
    }
    return line;
  }));
  return list;
}

export class RecordsScreen {
  private tab: Tab = 'all';
  /** Whose page is open, from the leaderboards. */
  private who: { name: string; bots: boolean } | null = null;
  private order: Order = 'wins';
  private filter: Filter = { mode: '', map: '', kind: '', days: 0 };
  /** What was picked on the leaderboard before somebody's page opened. */
  private before: Filter | null = null;
  private metric: Metric = 'rate';
  private readonly graph = new Graph();
  private readonly tabs = box('tabs');
  private readonly bar = box('filters');
  private readonly body = box('body');
  private readonly search = document.createElement('form');
  private readonly answers = new Map<string, { at: number; got: unknown }>();
  /** Counts what has been asked for, so that a late answer does not cover a newer one. */
  private asked = 0;

  constructor(private readonly root: HTMLElement, private readonly nameOf: () => string, private readonly rename: () => void) {
    const title = piece('h2', TEXT.page.ranks);
    this.tabs.role = 'tablist';
    for (const tab of TABS) {
      const b = button(SAYS.tabs[tab], () => this.turn(tab));
      b.role = 'tab';
      b.dataset.tab = tab;
      this.tabs.append(b);
    }
    const input = document.createElement('input');
    input.placeholder = input.ariaLabel = SAYS.search;
    input.maxLength = 20;
    input.spellcheck = false;
    input.type = 'search';
    input.enterKeyHint = 'search';
    input.autocomplete = 'off';
    this.search.append(input);
    this.search.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      // Nobody else can have the name of a bot.
      const bot = CAST.find((c) => sameAs(c.name) === sameAs(name));
      if (name) this.visit(bot?.name ?? name, !!bot);
      input.value = '';
      input.blur();
    });
    root.append(box('top', title, this.tabs, this.search), this.bar, this.body);
    root.addEventListener('click', (e) => (e.target as Element).closest('.drop') || this.shut());
    // The settings listen to this key as well.
    root.addEventListener('keydown', (e) => e.code === 'Escape' && this.shut() && e.stopPropagation());
  }

  /** Call this whenever the screen comes up. */
  open(): void {
    this.who = null;
    this.answers.clear();
    this.turn(this.tab);
  }

  /** One step back, or false when there is none on this screen. */
  back(): boolean {
    if (this.shut()) return true;
    if (!this.who) return false;
    this.who = null;
    this.filter = this.before!;
    void this.write();
    return true;
  }

  /** Something about the player has changed, such as their name. */
  again(): void {
    void this.write();
  }

  private turn(tab: Tab): void {
    this.tab = tab;
    this.who = null;
    this.filter = { mode: '', map: '', kind: '', days: this.filter.days };
    this.settle();
    this.body.scrollTop = this.root.scrollTop = 0;
    void this.write();
  }

  private visit(name: string, bots: boolean): void {
    if (!this.who) this.before = { ...this.filter };
    this.who = { name, bots };
    // A bot has no vehicle to pick, and a person may never have driven this one.
    this.filter = { mode: '', map: '', kind: '', days: this.filter.days };
    this.metric = 'rate';
    this.body.scrollTop = this.root.scrollTop = 0;
    void this.write();
  }

  /** Brings what is picked in line with itself: a game only has some maps, and a best time needs exactly one. */
  private settle(): void {
    const { filter: f } = this;
    if (this.tab === 'own' || this.who) return;
    if (this.order === 'time') {
      if (!TIMED.includes(f.mode)) f.mode = 'race';
      if (!this.maps().includes(f.map)) f.map = this.maps()[0];
    } else if (f.map && !this.maps().includes(f.map)) f.map = '';
  }
  private maps(): string[] {
    return this.filter.mode ? mapsFor(this.filter.mode as Mode) : MAP_IDS;
  }

  private pick(part: Partial<Filter>): void {
    Object.assign(this.filter, part);
    // On somebody's page the map may not go with another game.
    if ('mode' in part && !('map' in part) && (this.who || this.tab === 'own')) this.filter.map = '';
    this.settle();
    void this.write();
  }

  private async ask<T>(address: string): Promise<T> {
    const had = this.answers.get(address);
    if (had && performance.now() - had.at < GOOD) return had.got as T;
    const r = await fetch(address, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(String(r.status));
    const got = (await r.json()) as T;
    this.answers.set(address, { at: performance.now(), got });
    return got;
  }

  private async write(): Promise<void> {
    const ask = ++this.asked;
    const { who, tab, order, filter } = this;
    for (const b of this.tabs.children) b.ariaSelected = String((b as HTMLElement).dataset.tab === (who ? 'all' : tab));
    if (tab === 'own' && !who) return this.page(this.nameOf() || TEXT.you, ownRaces(), 'own');
    this.body.classList.add('waits');
    try {
      const query = { name: who?.name ?? '', bots: !!who?.bots, order, ...filter };
      if (who) {
        const { name, lines } = await this.ask<{ name: string; lines: Line[] }>(addressOf(query));
        if (ask === this.asked) this.page(name, lines, who.bots ? 'bots' : 'people');
      } else {
        this.boardBar();
        const { ranks } = await this.ask<{ ranks: Rank[] }>(addressOf(query));
        if (ask === this.asked) this.board(ranks);
      }
    } catch {
      if (ask === this.asked) this.fill(this.empty(SAYS.broken, button(SAYS.retry, () => void this.write(), 'plate')));
    }
  }

  private fill(...inside: Node[]): void {
    this.body.classList.remove('waits');
    this.body.replaceChildren(...inside);
  }
  private empty(text: string, ...also: Node[]): HTMLElement {
    return box('empty', piece('p', text), ...also);
  }

  // The row of filters

  private shut(): boolean {
    const open = this.root.querySelector('.drop.open');
    open?.classList.remove('open');
    open?.firstElementChild?.setAttribute('aria-expanded', 'false');
    return !!open;
  }

  private drop(name: string, now: string | number, all: [value: string | number, text: string][], pick: (value: string | number) => void): HTMLElement {
    const e = box('drop');
    const head = button('', () => {
      const open = e.classList.contains('open');
      this.shut();
      e.classList.toggle('open', !open);
      head.ariaExpanded = String(!open);
    });
    head.ariaExpanded = 'false';
    head.append(piece('small', name), piece('b', all.find(([v]) => v === now)?.[1] ?? String(now)));
    const list = box('list', ...all.map(([value, text]) => {
      const b = button(text, () => {
        this.shut();
        pick(value);
      });
      b.ariaPressed = String(value === now);
      return b;
    }));
    e.classList.toggle('set', !!now);
    e.append(head, list);
    return e;
  }

  private drops(modes: string[], maps: string[], kinds: string[], must = false): HTMLElement[] {
    const { filter: f } = this;
    const all = (ids: string[], name: (id: string) => string, any: string): [string, string][] => [...(must ? [] : [['', any] as [string, string]]), ...ids.map((id): [string, string] => [id, name(id)])];
    return [
      this.drop(SAYS.when, f.days, SPANS.map((d) => [d, SAYS.days(d)]), (v) => this.pick({ days: Number(v) })),
      this.drop(SAYS.game, f.mode, all(modes, gameOf, SAYS.all), (v) => this.pick({ mode: String(v) })),
      this.drop(SAYS.map, f.map, all(maps, mapOf, SAYS.all), (v) => this.pick({ map: String(v) })),
      ...(kinds.length ? [this.drop(SAYS.vehicle, f.kind, [['', SAYS.all], ...kinds.map((k): [string, string] => [k, kindOf(k)])], (v) => this.pick({ kind: String(v) }))] : []),
    ];
  }

  private boardBar(): void {
    const time = this.order === 'time';
    const orders = box('chips', ...ORDERS.map((o) => {
      const b = button(SAYS.orders[o], () => {
        this.order = o;
        // Only the best times need one map.
        if (o !== 'time' && time) Object.assign(this.filter, { mode: '', map: '' });
        this.pick({});
      });
      b.ariaPressed = String(o === this.order);
      return b;
    }));
    this.bar.replaceChildren(orders, ...this.drops(time ? MODES.filter((m) => TIMED.includes(m)) : [...MODES], this.maps(), [...KINDS], time));
  }

  private board(ranks: Rank[]): void {
    const me = this.nameOf();
    const hint = isNamed(me) ? [] : [box('hint', piece('p', me ? SAYS.taken : SAYS.nameless), button(SAYS.nameIt, this.rename, 'plate'))];
    if (!ranks.length) return this.fill(...hint, this.empty(this.order === 'rate' ? SAYS.few(ENOUGH) : SAYS.nobody));
    const time = this.order === 'time';
    const heads = time ? ['', SAYS.driver, SAYS.vehicle, SAYS.day, SAYS.gap, SAYS.time] : ['', SAYS.driver, SAYS.races, SAYS.average, SAYS.rate, SAYS.wins];
    this.fill(...hint, table(`ranks${time ? ' times' : ''}`, heads, ranks.map((r, i) => ({
      className: `${i < 3 ? `top top${i + 1}` : ''}${!r.bot && me && sameAs(r.name) === sameAs(me) ? ' me' : ''}`,
      press: () => this.visit(r.name, !!r.bot),
      cells: [String(i + 1), named(r), ...(time
        ? [r.bot ? '' : kindOf(r.kind), dayOf(r.at, !!r.bot), i ? SAYS.behind((r.time! - ranks[0].time!).toFixed(2)) : '', piece('b', lap(r.time!))]
        : [String(r.n), tenth(r.place / r.n), share(r.wins / r.n), piece('b', String(r.wins))])],
    }))));
  }

  // The page of somebody

  private page(name: string, all: Line[], whose: 'people' | 'bots' | 'own'): void {
    const { filter: f } = this;
    const bots = whose === 'bots';
    const there = (of: (l: Line) => string, other: (keyof Filter)[]): string[] => [...new Set(only(all, { ...f, ...Object.fromEntries(other.map((k) => [k, k === 'days' ? 0 : ''])) }, Infinity).map(of))].filter(Boolean);
    // Each list only has what goes with the rest of what is picked.
    this.bar.replaceChildren(...this.drops(there((l) => l.mode, ['days', 'mode', 'map', 'kind']), there((l) => l.map, ['days', 'map', 'kind']), bots ? [] : there((l) => l.kind, ['days', 'kind', 'mode', 'map'])));
    // The day of a bot counts from its beginning.
    const lines = only(all, f, Date.now() - (bots ? Date.now() % 86_400_000 : 0));
    const title = box('title', piece('h3', name), ...(bots ? [sign()] : []), piece('p', whose === 'own' ? SAYS.onlyHere : all.length ? SAYS.lastSeen(dayOf(all[0].at, bots)) : ''));
    if (!lines.length) return this.fill(title, this.empty(all.length ? SAYS.nothing : whose === 'own' ? SAYS.noRaces : SAYS.unknown));
    const s = sum(lines);
    const tile = (label: string, value: string): HTMLElement => box('tile', piece('small', label), piece('b', value));
    // Times of two maps have nothing to do with each other.
    const one = new Set(lines.map((l) => `${l.mode} ${l.map}`)).size === 1;
    const tiles = box('tiles', tile(SAYS.races, String(s.n)), tile(SAYS.wins, String(s.wins)), tile(SAYS.rate, percent(s.rate)),
      ...(bots ? [] : [tile(SAYS.podiums, String(lines.filter((l) => l.place <= 3).length))]), tile(SAYS.average, tenth(s.place)),
      ...(one && s.best !== null ? [tile(SAYS.best, lap(s.best))] : []));
    const line = (label: string | Node, { sum: g }: { sum: Sum }, best: boolean): (string | Node)[] => [label, String(g.n), share(g.rate), tenth(g.place), ...(best ? [g.best === null ? '' : lap(g.best)] : [])];
    const maps = groups(lines, (l) => `${l.mode} ${l.map}`).map((g) => {
      const { map, mode } = g.lines[0];
      const label = box('on', thumb(map), box('', piece('b', mapOf(map)), piece('small', gameOf(mode))));
      return { cells: line(label, g, true), press: () => this.pick(f.map === map && f.mode === mode ? { map: '', mode: '' } : { map, mode }), className: f.map === map && f.mode === mode ? 'me' : '' };
    });
    const kinds = bots ? [] : groups(lines, (l) => l.kind).map((g) => {
      const { kind } = g.lines[0];
      return { cells: line(piece('b', kindOf(kind)), g, false), press: () => this.pick({ kind: f.kind === kind ? '' : kind }), className: f.kind === kind ? 'me' : '' };
    });
    const newest = bots ? [] : lines.slice(0, NEWEST).map((l) => ({
      className: l.wins ? 'won' : '',
      cells: [piece('b', nth(l.place)), box('on', thumb(l.map), box('', piece('b', mapOf(l.map)), piece('small', gameOf(l.mode)))), kindOf(l.kind), l.time === null ? '' : lap(l.time), dayOf(l.at)],
    }));
    const panel = (head: string, inside: HTMLElement): HTMLElement => box('panel', piece('h4', head), inside);
    this.fill(title, tiles, this.drawn(lines, bots), box('pair', panel(SAYS.byMap, table('by maps', [SAYS.map, SAYS.races, SAYS.rate, SAYS.average, SAYS.best], maps)),
      ...(bots ? [] : [panel(SAYS.byVehicle, table('by', [SAYS.vehicle, SAYS.races, SAYS.rate, SAYS.average], kinds))])),
    ...(bots ? [] : [panel(SAYS.newest, table('newest', [SAYS.place, SAYS.map, SAYS.vehicle, SAYS.time, SAYS.day], newest))]));
  }

  private drawn(lines: Line[], bots: boolean): HTMLElement {
    const timed = favourite(lines);
    if (this.metric === 'time' && !timed) this.metric = 'rate';
    const { metric } = this;
    const chips = box('chips', ...METRICS.map((m) => {
      const b = button(SAYS.metrics[m], () => {
        this.metric = m;
        // A graph of times is always about one map.
        if (m === 'time') this.pick({ mode: timed!.mode, map: timed!.map });
        else void this.write();
      });
      b.ariaPressed = String(m === metric);
      b.disabled = m === 'time' && !timed;
      return b;
    }));
    const some = metric === 'time' ? lines.filter((l) => l.mode === timed!.mode && l.map === timed!.map) : bots ? daily(lines) : lines;
    const points = curve(some, metric);
    const label = metric === 'time' ? SAYS.graphOf.time(mapOf(timed!.map)) : SAYS.graphOf[metric](LAST, bots);
    const dots = points.map(({ line: l, y, own }) => ({
      y, own: metric === 'time' ? own : undefined, on: dayOf(l.at, bots),
      says: metric === 'time' ? [lap(own), SAYS.record(lap(y)), `${kindOf(l.kind)} ${dayOf(l.at, bots)}`.trim()]
        : [metric === 'rate' ? percent(y) : tenth(y), ...(bots ? [] : [SAYS.came(nth(l.place), mapOf(l.map))]), dayOf(l.at, bots)],
    }));
    const plot = { dots, label } as Plot;
    if (metric === 'rate') Object.assign(plot, { from: 0, to: 1, ticks: [0, 0.25, 0.5, 0.75, 1], says: percent });
    else if (metric === 'place') {
      // The first place is at the top.
      const worst = Math.max(5, Math.ceil(Math.max(...points.map((p) => p.y)) + 0.5));
      Object.assign(plot, { from: worst, to: 1, ticks: [1, ...ticksOf(2, worst, 4)], says: (y: number) => nth(y) });
    } else {
      const times = points.flatMap((p) => [p.y, p.own]);
      const [low, high] = [Math.min(...times), Math.max(...times)];
      const room = Math.max(1, (high - low) * 0.1);
      const [from, to] = [Math.max(0, low - room), high + room];
      Object.assign(plot, { from, to, ticks: ticksOf(from, to, 4), steps: true, says: (y: number) => lap(y).replace(/\.00$/, '') });
    }
    this.graph.show(plot);
    const keys = metric === 'time' ? [box('keys', piece('span', SAYS.bestYet), piece('span', bots ? SAYS.eachDay : SAYS.eachRace))] : [];
    return box('panel plot', box('over', piece('h4', label), ...keys, chips), this.graph.root);
  }
}
