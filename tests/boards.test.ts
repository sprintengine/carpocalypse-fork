/** From the end of a race in a room, through the real way to Cloudflare and back, to what people see on the leaderboards. Only Cloudflare itself and the size of the page are made up. */
import { DatabaseSync } from 'node:sqlite';
import { Window } from 'happy-dom';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { openBook } from '../server/book';
import { Room } from '../src/net/room';
import { addressOf, queryFrom } from '../src/net/score';
import { keepRace } from '../src/records';
import { RecordsScreen } from '../src/recordsview';
import { CAST } from '../src/sim/cast';
import { MAPS, type MapId, type Mode } from '../src/sim/maps';
import { initPhysics, type Race } from '../src/sim/race';
import { PACE, type VehicleKind } from '../src/sim/vehicle';
import { TEXT } from '../src/text';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
vi.mock('cloudflare:workers', () => ({ DurableObject: class { constructor(readonly ctx: unknown, readonly env: unknown) {} } }));
vi.mock('@cloudflare/containers', () => ({ Container: class {}, ContainerProxy: class {}, getContainer: () => ({ fetch: () => new Response('game') }) }));

const SAYS = TEXT.records;
const HOUR = 3_600_000;
const START = Date.UTC(2027, 0, 4, 12);
const GAME = 'https://game.test';

interface Worker {
  default: { fetch: (r: Request, env: unknown, ctx: unknown) => Promise<Response> };
  Game: { outboundByHost: Record<string, (r: Request, env: unknown) => Promise<Response>> };
  Book: new (ctx: unknown, env: unknown) => object;
}
let worker: Worker;
let env: unknown;
/** What the leaderboards have been asked, and whether Cloudflare is there at all. */
const asked: string[] = [];
let down = false;

/** One race that somebody has thought up: everybody in the order in which they come in, and after so many seconds. */
interface Plan { mode: Mode; map: MapId; people: { name: string; kind: VehicleKind; place: number; time: number }[] }
/** Six races in six days. Max gets faster, wins the last three, and is on another map once. */
const PLANS: Plan[] = [
  { mode: 'race', map: 'canyon', people: [{ name: 'Max', kind: 'jeep', place: 4, time: 120 }, { name: 'Ann', kind: 'bike', place: 1, time: 100 }] },
  { mode: 'race', map: 'canyon', people: [{ name: 'Max', kind: 'jeep', place: 3, time: 110 }, { name: 'Ann', kind: 'bike', place: 2, time: 105 }] },
  { mode: 'race', map: 'jungle', people: [{ name: 'Max', kind: 'bike', place: 2, time: 90 }, { name: 'Ann', kind: 'bike', place: 5, time: 130 }] },
  { mode: 'race', map: 'canyon', people: [{ name: 'MAX', kind: 'jeep', place: 1, time: 112 }, { name: 'Ann', kind: 'bike', place: 2, time: 113 }] },
  { mode: 'race', map: 'canyon', people: [{ name: 'Max', kind: 'jeep', place: 1, time: 95 }, { name: '', kind: 'jeep', place: 2, time: 96 }] },
  { mode: 'race', map: 'canyon', people: [{ name: 'Max', kind: 'bike', place: 1, time: 98 }, { name: 'Ann', kind: 'bike', place: 3, time: 108 }] },
];
/** Who came in where in each of them, bots as well, as the races themselves had it. */
const ends: { plan: Plan; names: { name: string; bot: boolean; place: number; time: number }[] }[] = [];

/** Plays a race in a real room, and lets everybody come in as planned. */
function play(plan: Plan, save: Room['onScore']): void {
  let now = 1000;
  const room = new Room('TEST', plan.map, () => now, undefined, false, undefined, plan.mode);
  room.onScore = save;
  const tokens = plan.people.map((p, i) => room.join(() => {}, p.kind, undefined, () => `t${i}`, p.name)!);
  for (const t of tokens) room.hear(t, { t: 'ready' });
  const inside = room as unknown as { race: Race; players: { id: number; heardAt: number; token: string }[] };
  const run = (ms: number): void => {
    for (const end = now + ms; now < end;) {
      now += 50;
      for (const p of inside.players) p.heardAt = now;
      room.tick();
    }
  };
  run(7000);
  const { race } = inside;
  const ids = plan.people.map((_, i) => inside.players.find((p) => p.token === `t${i}`)!.id);
  const bots = race.racers.map((r) => r.id).filter((id) => !ids.includes(id));
  // The bots fill the places between the people, a tenth of a second behind whoever is in front of them.
  const names: (typeof ends)[number]['names'] = [];
  let time = 80;
  for (let place = 1; place <= race.racers.length; place++) {
    const i = plan.people.findIndex((p) => p.place === place);
    time = i < 0 ? time + 0.1 : plan.people[i].time;
    const id = i < 0 ? bots.shift()! : ids[i];
    Object.assign(race.racers[id], { finishedAt: time * PACE, progress: race.goal + 1, place });
    names.push({ name: i < 0 ? race.castOf(id).name : plan.people[i].name, bot: i < 0, place, time });
  }
  run(8000);
  ends.push({ plan, names });
  room.close();
}

beforeAll(async () => {
  await initPhysics();
  // The checker of types for this folder knows nothing of Cloudflare.
  const path = '../cloudflare/worker.ts';
  worker = (await import(/* @vite-ignore */ path)) as Worker;
  const db = new DatabaseSync(':memory:');
  const book = new worker.Book({ storage: { sql: { exec: (sql: string, ...values: (string | number | null)[]) => ({ toArray: () => db.prepare(sql).all(...values) }) } } }, {});
  env = { BOOK: { getByName: () => book } };
  const kept = new Map<string, Response>();
  vi.stubGlobal('caches', { default: { match: async (key: string) => kept.get(key)?.clone(), put: async (key: string, r: Response) => void kept.set(key, r) } });
  vi.stubGlobal('fetch', async (to: string, init: RequestInit = {}) => {
    if (down) throw new TypeError('Nobody there');
    const request = new Request(new URL(to, GAME), { method: init.method, body: init.body, headers: init.headers });
    if (to.startsWith('http://scores.game/')) return worker.Game.outboundByHost['scores.game'](request, env);
    asked.push(to);
    return worker.default.fetch(request, env, { waitUntil: () => {} });
  });
  // A page without a browser. Only what the screen uses, because the rest of this file needs what Node has.
  const page = new Window({ url: GAME }) as unknown as Record<string, unknown>;
  for (const name of ['document', 'localStorage', 'HTMLElement', 'Event', 'PointerEvent']) vi.stubGlobal(name, page[name]);
  // Nothing has a size here, and the graph draws nothing without one.
  vi.stubGlobal('ResizeObserver', class { observe(): void {} });
  for (const [side, size] of [['clientWidth', 800], ['clientHeight', 300]] as const) Object.defineProperty(HTMLElement.prototype, side, { configurable: true, get: () => size });

  vi.useFakeTimers({ toFake: ['Date'] });
  const { save } = openBook('http://scores.game/');
  for (const [i, plan] of PLANS.entries()) {
    vi.setSystemTime(START + i * 24 * HOUR);
    const waits: Promise<unknown>[] = [];
    const { fetch } = globalThis;
    vi.stubGlobal('fetch', (...of: Parameters<typeof fetch>) => {
      const r = fetch(...of);
      waits.push(r);
      return r;
    });
    play(plan, save);
    await Promise.all(waits);
    vi.stubGlobal('fetch', fetch);
  }
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The screen as somebody with this name sees it. */
async function open(name = 'Ann'): Promise<{ root: HTMLElement; screen: RecordsScreen; press: (what: string | HTMLElement) => Promise<void>; pick: (list: string, entry: string) => Promise<void>; rows: (table?: string) => string[][]; who: () => string[] }> {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const screen = new RecordsScreen(root, () => name, () => {});
  const done = (): Promise<void> => vi.waitFor(() => {
    if (!root.querySelector('.body')!.children.length || root.querySelector('.waits')) throw new Error('It still waits');
  });
  screen.open();
  await done();
  const press = async (what: string | HTMLElement): Promise<void> => {
    const e = typeof what !== 'string' ? what : [...root.querySelectorAll('button')].find((b) => b.textContent === what);
    if (!e) throw new Error(`There is no ${what}`);
    e.click();
    await done();
  };
  const pick = async (list: string, entry: string): Promise<void> => {
    const drop = [...root.querySelectorAll('.drop')].find((d) => d.querySelector('small')!.textContent === list)!;
    await press([...drop.querySelectorAll<HTMLElement>('.list button')].find((b) => b.textContent === entry)!);
  };
  const rows = (table = '.ranks'): string[][] => [...root.querySelectorAll(`${table} .line[role=row]`)].map((l) => [...l.children].map((c) => c.textContent));
  return { root, screen, press, pick, rows, who: () => rows().map((r) => r[1]) };
}
/** What the boards have to say, counted from the races alone. */
function tally(some = ends): { name: string; bot: boolean; n: number; wins: number; places: number; best: number }[] {
  const all = new Map<string, ReturnType<typeof tally>[number]>();
  for (const { names } of some) for (const { name, bot, place, time } of names) {
    if (!name) continue;
    const t = all.get(name) ?? { name, bot, n: 0, wins: 0, places: 0, best: Infinity };
    all.set(name, { ...t, n: t.n + 1, wins: t.wins + Number(place === 1), places: t.places + place, best: Math.min(t.best, time) });
  }
  // Max has written their name in capitals once, and the newest way to write it stays.
  const [max, loud] = [all.get('Max'), all.get('MAX')];
  if (max && loud) {
    Object.assign(max, { n: max.n + loud.n, wins: max.wins + loud.wins, places: max.places + loud.places, best: Math.min(max.best, loud.best) });
    all.delete('MAX');
  }
  return [...all.values()];
}
const clock = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
/** The corners of the line of a graph. */
const line = (root: HTMLElement): [number, number][] => [...root.querySelector('path.line')!.getAttribute('d')!.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
const number = (e: Element, name: string): number => Number(e.getAttribute(name));

test('everybody from the simulated races is on one board, in the right order, and only bots have the robot', async () => {
  const { root, rows } = await open();
  const right = tally().sort((a, b) => b.wins - a.wins || a.n - b.n || a.places - b.places);
  const got = rows();
  expect(got).toHaveLength(right.length);
  expect(got[0].slice(1)).toEqual(['Max', '6', '2', '50%', '3']);
  expect(got.find((r) => r[1] === 'Ann')!.slice(1)).toEqual(['Ann', '5', '2.6', '20%', '1']);
  // Those who have done equally well may stand either way around.
  for (const [i, t] of right.entries()) expect([got[i][2], got[i][5]], `${i}`).toEqual([String(t.n), String(t.wins)]);
  const bots = new Set(CAST.map((c) => c.name));
  for (const l of root.querySelectorAll('.ranks .line')) {
    const name = l.querySelector('.who')!.textContent;
    expect(!!l.querySelector('button .bot'), name).toBe(bots.has(name));
  }
  expect(root.querySelector('.line.me .who')!.textContent).toBe('Ann');
  // Nobody knows who the one without a name was.
  expect(got.some((r) => !r[1] || r[1] === TEXT.somebody)).toBe(false);
});

test('the filters narrow the board down, and a vehicle leaves only people', async () => {
  const { pick, who, rows } = await open();
  await pick(SAYS.map, MAPS.jungle.name);
  const jungle = tally(ends.filter((e) => e.plan.map === 'jungle'));
  expect(new Set(who())).toEqual(new Set(jungle.map((t) => t.name)));
  await pick(SAYS.map, SAYS.all);
  await pick(SAYS.vehicle, TEXT.vehicles.bike.name);
  expect(rows().map((r) => r.slice(1, 3))).toEqual([['Max', '2'], ['Ann', '5']]);
  await pick(SAYS.vehicle, TEXT.vehicles.jeep.name);
  expect(rows().map((r) => r.slice(1, 3))).toEqual([['Max', '4']]);
});

test('the best times of people and bots stand together, each once, with the gap to the first', async () => {
  const { root, press, rows } = await open();
  await press(SAYS.orders.time);
  const right = tally(ends.filter((e) => e.plan.map === 'canyon')).sort((a, b) => a.best - b.best);
  const got = rows();
  expect(got.map((r) => r.at(-1))).toEqual(right.map((t) => clock(t.best)));
  expect(got.map((r) => r[4])).toEqual(right.map((t, i) => (i ? `+${(t.best - right[0].best).toFixed(2)}` : '')));
  expect(got.find((r) => r[1] === 'Max')!.slice(2)).toEqual([TEXT.vehicles.jeep.name, expect.any(String), expect.any(String), '1:35.00']);
  // The name is what people press, and the robot belongs to it.
  expect(root.querySelectorAll('.ranks .line button .who')).toHaveLength(got.length);
  expect(root.querySelectorAll('.ranks .line button .bot')).toHaveLength(right.filter((t) => t.bot).length);
});

test('the best win rates need five races', async () => {
  const { press, rows } = await open();
  await press(SAYS.orders.rate);
  const got = rows();
  expect(got[0].slice(1)).toEqual(['Max', '6', '2', '50%', '3']);
  expect(got).toHaveLength(tally().filter((t) => t.n >= 5).length);
});

test('the page of a driver adds up, and its graphs show every race', async () => {
  const { root, press, rows } = await open();
  await press([...root.querySelectorAll<HTMLElement>('.ranks button')].find((b) => b.textContent === 'Max')!);
  expect([...root.querySelectorAll('.tile')].map((t) => t.lastElementChild!.textContent)).toEqual(['6', '3', '50%', '5', '2']);
  expect(rows('.by.maps').map((r) => r.slice(1))).toEqual([['5', '60%', '2', '1:35.00'], ['1', '0%', '2', '1:30.00']]);
  expect(rows('.newest').map((r) => r[0])).toEqual(['1st', '1st', '1st', '2nd', '3rd', '4th']);

  // Wins: none in the first three races, then one of four, two of five and three of six.
  const [zero, , , , all] = [...root.querySelectorAll('.grid')].map((g) => number(g, 'y1'));
  const wins = line(root);
  const rates = wins.map(([, y]) => (zero - y) / (zero - all));
  [0, 0, 0, 1 / 4, 2 / 5, 3 / 6].forEach((r, i) => expect(rates[i], `race ${i}`).toBeCloseTo(r, 5));
  expect(wins).toHaveLength(6);
  for (const [i, [x, y]] of wins.entries()) {
    expect(x).toBeGreaterThan(i ? wins[i - 1][0] : 0);
    expect(x <= 800 && y >= 0 && y <= 300).toBe(true);
  }
  // The pointer reads the race next to it.
  const graph = root.querySelector<HTMLElement>('.graph')!;
  graph.dispatchEvent(new PointerEvent('pointermove', { clientX: wins[3][0] + 5 }));
  expect([...graph.querySelector('.tip')!.children].map((e) => e.textContent).slice(0, 2)).toEqual(['25%', SAYS.came('1st', MAPS.canyon.name)]);
  expect(number(graph.querySelector('.here')!, 'cx')).toBeCloseTo(wins[3][0], 5);
  graph.dispatchEvent(new PointerEvent('pointerleave'));
  expect(graph.querySelector('.tip')).toBeNull();

  // The first place is at the top.
  await press(SAYS.metrics.place);
  const places = line(root);
  expect(places).toHaveLength(6);
  for (let i = 1; i < 6; i++) expect(places[i][1], `race ${i}`).toBeLessThan(places[i - 1][1]);

  // The times are about one map, with a dot for each race and a line that only goes down.
  await press(SAYS.metrics.time);
  const dots = [...root.querySelectorAll('.own')].map((c) => number(c, 'cy'));
  const order = [120, 110, 112, 95, 98];
  expect(dots).toHaveLength(order.length);
  for (const [i, a] of order.entries()) for (const [j, b] of order.entries()) if (a < b) expect(dots[i], `${a} is faster than ${b}`).toBeGreaterThan(dots[j]);
  const steps = [...root.querySelector('path.line')!.getAttribute('d')!.matchAll(/V([\d.]+)/g)].map((m) => Number(m[1]));
  expect(steps).toEqual([dots[1], dots[1], dots[3], dots[3]]);
  expect(root.innerHTML).not.toMatch(/NaN|undefined|Infinity/);
});

test('people find a bot by its name, and its page has a graph but no vehicles', async () => {
  const bot = tally().find((t) => t.bot && t.n > 2)!;
  const { root, screen } = await open();
  const input = root.querySelector('input')!;
  input.value = bot.name.toUpperCase();
  root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.waitFor(() => expect(root.querySelector('h3')?.textContent).toBe(bot.name));
  expect(root.querySelector('.title .bot')).not.toBeNull();
  expect([...root.querySelectorAll('.tile b')][0].textContent).toBe(String(bot.n));
  expect(line(root)).toHaveLength(bot.n);
  expect([...root.querySelectorAll('.drop small')].map((e) => e.textContent)).toEqual([SAYS.when, SAYS.game, SAYS.map]);
  expect(screen.back()).toBe(true);
  await vi.waitFor(() => expect(root.querySelector('.ranks')).not.toBeNull());
  expect(screen.back()).toBe(false);
});

test('their own races come from the browser and nobody is asked', async () => {
  localStorage.clear();
  for (const [i, place] of [5, 1].entries()) keepRace({ at: START + i * HOUR, mode: 'race', map: 'canyon', kind: 'jeep', place, of: 20, wins: Number(place === 1), time: 100 - i });
  const { root, press } = await open();
  const before = asked.length;
  await press(SAYS.tabs.own);
  expect(asked).toHaveLength(before);
  expect([...root.querySelectorAll('.tile b')].map((e) => e.textContent)).toEqual(['2', '1', '50%', '1', '3', '1:39.00']);
  expect(line(root)).toHaveLength(2);
});

test('when Cloudflare is away the screen says so, and goes on once it is back', async () => {
  down = true;
  const { root, press, who } = await open();
  expect(root.querySelector('.empty')!.textContent).toContain(SAYS.broken);
  down = false;
  await press(SAYS.retry);
  expect(who()[0]).toBe('Max');
});

test('a late answer does not cover a newer one', async () => {
  const { root, pick, rows } = await open();
  const { fetch } = globalThis;
  let late = (): void => {};
  vi.stubGlobal('fetch', async (...of: Parameters<typeof fetch>) => {
    const r = await fetch(...of);
    if (String(of[0]).includes('kind=truck')) await new Promise<void>((go) => (late = go));
    return r;
  });
  const truck = pick(SAYS.vehicle, TEXT.vehicles.truck.name);
  await vi.waitFor(() => expect(root.querySelector('.waits')).not.toBeNull());
  await pick(SAYS.vehicle, TEXT.vehicles.jeep.name);
  late();
  await truck;
  await new Promise((go) => setTimeout(go, 50));
  vi.stubGlobal('fetch', fetch);
  expect(rows().map((r) => r[1])).toEqual(['Max']);
});

test('nobody outside can write anything down', async () => {
  const ctx = { waitUntil: () => {} };
  const body = JSON.stringify({ id: 'x', mode: 'race', map: 'canyon', of: 20, scores: [{ name: 'Cheat', bot: false, kind: 'jeep', place: 1, won: true, time: 1 }] });
  expect((await worker.default.fetch(new Request(`${GAME}/api/scores`, { method: 'POST', body }), env, ctx)).status).toBe(405);
  expect((await worker.default.fetch(new Request(`${GAME}/`, { method: 'POST', body }), env, ctx)).status).toBe(404);
  const page = await worker.default.fetch(new Request(GAME + addressOf({ ...queryFrom(new URLSearchParams()), name: 'Cheat' })), env, ctx);
  expect(await page.json()).toEqual({ name: 'Cheat', lines: [] });
});
