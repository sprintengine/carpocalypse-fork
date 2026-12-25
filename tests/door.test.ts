import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import { Door } from '../server/door';
import type { Tell } from '../src/net/wire';
import { initPhysics } from '../src/sim/race';

beforeAll(initPhysics);
let web: Server;
let door: Door;
let timer: ReturnType<typeof setInterval>;
async function openDoor(races: number): Promise<void> {
  web = createServer();
  door = new Door(web, { races, proxy: 'cf-connecting-ip' });
  timer = setInterval(() => door.tick(), 8);
  await new Promise<void>((done) => web.listen(0, '127.0.0.1', done));
}
afterEach(async () => {
  clearInterval(timer);
  door.close();
  await new Promise((done) => web.close(done));
});

/** Somebody at an address of their own, who writes down what they are told. */
async function caller(address: string): Promise<{ ws: WebSocket; told: Tell[]; next: (t: Tell['t']) => Promise<Tell>; closed: Promise<void> }> {
  const ws = new WebSocket(`ws://127.0.0.1:${(web.address() as AddressInfo).port}/ws`, { headers: { 'cf-connecting-ip': address } });
  const told: Tell[] = [];
  const closed = new Promise<void>((done) => ws.on('close', () => done()));
  ws.on('message', (d, binary) => binary || told.push(JSON.parse(String(d)) as Tell));
  await new Promise((done, fail) => ws.on('open', done).on('error', fail));
  const next = async (t: Tell['t']): Promise<Tell> => {
    for (;;) {
      const m = told.find((x) => x.t === t);
      if (m) return m;
      await new Promise((done) => setTimeout(done, 5));
    }
  };
  return { ws, told, next, closed };
}
const join = (more: object = {}): string => JSON.stringify({ t: 'join', kind: 'jeep', map: 'canyon', ...more });

test('nonsense from the internet does no harm', async () => {
  await openDoor(4);
  const good = await caller('1.1.1.1');
  good.ws.send(join());
  await good.next('room');
  const bad = await caller('2.2.2.2');
  for (const m of ['', '{', 'null', '7', '[]', '{"t":"join"}', join({ code: {} }), join({ code: 0 }), join({ code: false }), '{"t":"find"}', join({ kind: '__proto__' }), '{"t":"go"}', '{"t":"kind","kind":5}']) bad.ws.send(m);
  bad.ws.send(new Uint8Array(41).fill(255));
  bad.ws.send(join({ token: { a: 1 }, map: 'constructor' }));
  expect(await bad.next('room')).toMatchObject({ map: 'canyon' });
  bad.ws.send(JSON.stringify({ t: 'map', map: 'toString' }));
  bad.ws.send(new Uint8Array(2000));
  await bad.closed;
  expect(good.ws.readyState).toBe(WebSocket.OPEN);
  expect(door.hall.rooms.size).toBe(2);
});

test('a flood of messages closes the connection', async () => {
  await openDoor(4);
  const { ws, next } = await caller('1.1.1.1');
  ws.send(join());
  await next('room');
  const { clients } = door['sockets'];
  expect(clients.size).toBe(1);
  for (let i = 0; i < 2000; i++) ws.send('{"t":"kind","kind":"bike"}');
  // The server is the one to ask, because the caller does not always notice at once.
  await vi.waitFor(() => expect(clients.size).toBe(0), 4000);
  ws.terminate();
});

test('nobody can open rooms without end, and an empty room makes way for a new one', async () => {
  await openDoor(8);
  const many = await Promise.all(Array.from({ length: 60 }, () => caller('6.6.6.6')));
  for (const c of many) {
    c.ws.send(join());
    await Promise.race([c.next('room'), c.next('no')]);
  }
  expect(door.hall.rooms.size).toBe(60);
  // Nor can they have more connections than that.
  await expect(caller('6.6.6.6')).rejects.toThrow('429');
  many[0].ws.close();
  await many[0].closed;
  // The empty room of the one who has gone is still there, and gives way.
  await vi.waitFor(async () => {
    const late = await caller('6.6.6.6');
    late.ws.send(join());
    await late.next('room');
  });
  expect(door.hall.rooms.size).toBe(60);
});

test('the first one who brings a code opens the game, and the others find it there', async () => {
  await openDoor(4);
  const stranger = await caller('1.1.1.1');
  stranger.ws.send(join({ code: 'NO WAY!' }));
  expect(await stranger.next('no')).toMatchObject({ why: 'gone' });
  const back = await caller('1.1.1.1');
  back.ws.send(join({ code: 'smith1' }));
  expect(await back.next('room')).toMatchObject({ code: 'SMITH1' });
  const friend = await caller('2.2.2.2');
  friend.ws.send(join({ code: 'Smith1' }));
  expect(await friend.next('room')).toMatchObject({ code: 'SMITH1', kinds: ['jeep', 'jeep'] });
});

test('a race whose physics break takes only its own room down', async () => {
  await openDoor(4);
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  const [a, b] = [await caller('1.1.1.1'), await caller('2.2.2.2')];
  for (const [c, code] of [[a, 'BROKEN'], [b, 'WHOLE']] as const) {
    c.ws.send(join({ code }));
    await c.next('room');
  }
  for (const t of ['go', 'ready']) a.ws.send(JSON.stringify({ t }));
  await a.next('start');
  const { world, racers } = door.hall.rooms.get('BROKEN')!['race']!;
  // The engine crashes at the next step, and from then on it does not even let go of the world.
  world.removeRigidBody(racers[3].vehicle.body);
  await a.next('end');
  await vi.waitFor(() => expect([...door.hall.rooms.keys()]).toEqual(['WHOLE']));
  expect(quiet).toHaveBeenCalled();
  quiet.mockRestore();
  expect(b.ws.readyState).toBe(WebSocket.OPEN);
  // Whoever was in it can meet there again.
  const again = await caller('1.1.1.1');
  again.ws.send(join({ code: 'BROKEN' }));
  expect(await again.next('room')).toMatchObject({ code: 'BROKEN', racing: false });
});

test('parties find each other over real connections, and the server says so', async () => {
  await openDoor(4);
  const [a, b, c] = await Promise.all(['1.1.1.1', '2.2.2.2', '3.3.3.3'].map((x) => caller(x)));
  const last = (x: { told: Tell[] }) => x.told.filter((m) => m.t === 'room').at(-1)!;
  a.ws.send(join({ code: 'MUM' }));
  await a.next('room');
  b.ws.send(join({ code: 'MUM' }));
  await b.next('room');
  c.ws.send(join({ name: 'Dad' }));
  await c.next('room');
  c.ws.send('{"t":"find"}');
  await vi.waitFor(() => expect(a.told.filter((m) => m.t === 'open').at(-1)).toMatchObject({ online: 3, list: [{ people: 1, names: ['Dad'], racing: false }] }));
  b.ws.send('{"t":"find"}');
  await vi.waitFor(() => expect(last(a)).toMatchObject({ code: 'MUM', kinds: { length: 3 }, mates: [false, true, true] }));
  expect(last(c)).toMatchObject({ match: last(a).match, mates: [true, false, false] });
  for (const x of [a, b, c]) x.ws.send('{"t":"ready"}');
  await Promise.all([a, b, c].map((x) => x.next('start')));
});

test('a game opens with the mode that was asked for, or with the usual one', async () => {
  await openDoor(4);
  const modes: unknown[] = ['infected', undefined, 'constructor', { a: 1 }];
  for (const [i, mode] of modes.entries()) {
    const { ws, next } = await caller(`1.1.1.${i}`);
    ws.send(join({ map: 'frost', mode }));
    expect(await next('room')).toMatchObject({ map: 'frost', mode: i ? 'flags' : 'infected' });
  }
});
