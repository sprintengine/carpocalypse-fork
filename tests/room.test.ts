import { beforeAll, expect, test, vi } from 'vitest';
import { Room } from '../src/net/room';
import { address, clean, readMine, readNews, writeMine, writeNews, type Ask, type News, type Tell } from '../src/net/wire';
import { DT, initPhysics, Race } from '../src/sim/race';
import { trackOf } from '../src/sim/maps';
import type { Track } from '../src/sim/track';
import { PACE } from '../src/sim/vehicle';

let track: Track;
// Two of these run a lot of physics, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });
beforeAll(async () => {
  // Every room picks the same race.
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
  track = trackOf('canyon');
});

/** Everybody is ready at once, and nobody changes their mind before the race starts. */
function begin(room: Room, people: { token: string }[]): void {
  for (const p of people) room.hear(p.token, { t: 'ready' });
  room.tick();
  if (room.racing) return;
  room['goAt'] = 0;
  room.tick();
}

/** A room with a clock that the test moves, and people who write down what they are told. */
function meet(kinds: ('jeep' | 'bike' | 'truck')[], open = false) {
  let now = 1000;
  const room = new Room(open ? '*ABCDEF' : 'TEST', 'canyon', () => now, undefined, open);
  const people = kinds.map((kind, i) => {
    const p = {
      token: '', told: [] as Tell[], news: null as News | null,
      send: (d: string | Uint8Array): void => {
        if (typeof d === 'string') p.told.push(JSON.parse(d) as Tell);
        else p.news = readNews(d.slice().buffer as ArrayBuffer);
      },
    };
    p.token = room.join(p.send, kind, undefined, () => `t${i}`)!;
    return p;
  });
  return { room, people, clock: () => now, run: (seconds: number, each: () => void = () => {}) => {
    for (let t = 0; t < seconds; t += 0.05) {
      now += 50;
      each();
      room.tick();
    }
  } };
}

test('a position survives the trip', () => {
  const race = new Race(track, ['jeep'], 4);
  for (let i = 0; i < 500; i++) race.step();
  const r = race.racers[7];
  r.vehicle.lost = 0b0100;
  const got = readNews(address(writeNews(race), 3, 77, 12).buffer as ArrayBuffer);
  expect([got.spell, got.stamp, got.held, got.racers.length]).toEqual([3, 77, 12, 20]);
  const p = r.vehicle.pos;
  const q = got.racers[7].moving.pos;
  expect(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)).toBeLessThan(0.03);
  expect(got.racers[7].progress).toBeCloseTo(r.progress, 2);
  expect(readMine(writeMine(r, 9, 5, 40))).toMatchObject({ spell: 9, stamp: 5, delay: 40, me: { thrown: !!r.ragdoll, lost: 0b0100, controls: { boost: r.vehicle.lit, handbrake: r.controls.handbrake } } });
  expect(got.racers[7].moving.lost).toBe(0b0100);
  expect(readMine(new Uint8Array(5))).toBeNull();
  race.dispose();
});

test('the server follows a person, drives for them when they go quiet, and gives the wheel back', () => {
  const { room, people: [a], run, clock } = meet(['jeep']);
  begin(room, [a]);
  const start = a.told.find((m) => m.t === 'start')!;
  const own = new Race(track, start.kinds, start.seed);
  const me = own.racers[start.you];
  own.judge = false;
  for (const r of own.racers) r.remote = r !== me;
  let spell = 0;
  let acc = 0;
  const play = (): void => {
    a.news?.racers.forEach((n, i) => i && own.follow(own.racers[i], n.moving, 0));
    for (acc += 0.05 * PACE; acc >= DT; acc -= DT) own.step();
    room.hear(a.token, writeMine(me, spell, clock(), 0));
  };
  // An own idea of how to drive: the bot's.
  me.bot = true;
  // In seconds of the race, so that they always go quiet at the same place on the road.
  run(10.8 / PACE, play);
  const there = a.news!.racers[0].moving.pos;
  const here = me.vehicle.pos;
  expect(me.progress).toBeGreaterThan(40);
  expect(Math.hypot(there.x - here.x, there.z - here.z)).toBeLessThan(2.5);
  expect(a.news!.spell).toBe(0);

  const left = a.news!.racers[0].progress;
  run(8.4 / PACE);
  expect(a.news!.spell).toBe(1);
  expect(a.news!.racers[0].progress).toBeGreaterThan(left + 30);

  // What they send from the old place no longer counts, until they have caught up.
  run(0.5, play);
  expect(a.news!.racers[0].progress).toBeGreaterThan(left + 30);
  own.follow(me, a.news!.racers[0].moving, 0, true);
  spell = a.news!.spell;
  run(3, play);
  expect(a.news!.spell).toBe(1);
  // The server goes where they drive again, wherever its own bot had left them.
  const now = a.news!.racers[0].moving.pos;
  expect(Math.hypot(now.x - me.vehicle.pos.x, now.z - me.vehicle.pos.z)).toBeLessThan(2.5);
  own.dispose();
  room.close();
});

test('a vehicle moves evenly when its messages arrive unevenly', () => {
  const { room, people: [a], run, clock } = meet(['jeep']);
  begin(room, [a]);
  const start = a.told.find((m) => m.t === 'start')!;
  const own = new Race(track, start.kinds, start.seed);
  const me = own.racers[start.you];
  me.bot = true;
  const post: { at: number; data: Uint8Array }[] = [];
  const paces: number[] = [];
  let acc = 0;
  let n = 0;
  let old = a.news;
  run(10, () => {
    for (acc += 0.05 * PACE; acc >= DT; acc -= DT) own.step();
    // They send ten messages a second, and every other one is held up on the way.
    if (n++ % 2 === 0) post.push({ at: clock() + (n % 4 === 1 ? 50 : 0), data: writeMine(me, 0, clock(), 25) });
    while (post.length && post[0].at <= clock()) room.hear(a.token, post.shift()!.data);
    const { news } = a;
    if (news && old && n > 140) {
      // The news does not come at the same moments as these frames, so its own clock counts.
      const [p, q] = [news.racers[0].moving.pos, old.racers[0].moving.pos];
      if (news.time > old.time) paces.push(Math.hypot(p.x - q.x, p.z - q.z) / (news.time - old.time));
    }
    old = news;
  });
  const uneven = paces.slice(1).map((p, i) => Math.abs(p - paces[i]) / Math.max(5, paces[i])).sort((x, y) => x - y);
  expect(Math.max(...paces)).toBeGreaterThan(8);
  expect(uneven[Math.floor(uneven.length * 0.8)]).toBeLessThan(0.15);
  own.dispose();
  room.close();
});

test('people can leave, come back, and race again', () => {
  const { room, people: [a, b], run } = meet(['jeep', 'truck']);
  begin(room, [a, b]);
  run(1);
  room.lost(b.token, b.send);
  b.told.length = 0;
  expect(room.join(b.send, 'truck', b.token, () => 'new')).toBe(b.token);
  expect(b.told.map((m) => m.t)).toEqual(['room', 'start']);
  // When everybody has gone back to the room, the next race can start.
  for (const p of [a, b]) room.hear(p.token, { t: 'back' });
  run(0.2);
  expect(a.told.at(-1)).toMatchObject({ t: 'room', racing: false, kinds: ['jeep', 'truck'] });
  room.hear(b.token, { t: 'leave' });
  expect(a.told.at(-1)).toMatchObject({ kinds: ['jeep'], you: 0 });
  begin(room, [a]);
  expect(a.told.filter((m) => m.t === 'start')).toHaveLength(2);
  expect(b.told.at(-1)).not.toMatchObject({ t: 'start' });
  room.lost(a.token, a.send);
  expect(room.stale).toBe(false);
  // Whoever sends the code around from a phone is away for a while.
  run(10 * 60);
  expect(room.stale).toBe(false);
  run(6 * 60);
  expect(room.stale).toBe(true);
  room.close();
});

test('a race waits for somebody whose connection was lost', () => {
  const { room, people: [a, b], run } = meet(['jeep', 'truck']);
  begin(room, [a, b]);
  run(1);
  room.hear(b.token, { t: 'back' });
  room.lost(a.token, a.send);
  run(5);
  a.told.length = 0;
  expect(room.join(a.send, 'jeep', a.token, () => 'new')).toBe(a.token);
  expect(a.told.map((m) => m.t)).toEqual(['room', 'start']);
  // If they stay away for longer, the others can race again, and they hear that theirs is over.
  room.lost(a.token, a.send);
  run(21);
  expect(b.told.at(-1)).toMatchObject({ t: 'room', racing: false });
  a.told.length = 0;
  room.join(a.send, 'jeep', a.token, () => 'new');
  expect(a.told.map((m) => m.t)).toEqual(['room', 'end']);
  room.close();
});

test('everybody in an open match has a while to pick a vehicle, and the race starts early once all are ready', () => {
  const { room, people: [a, b], run } = meet(['jeep', 'truck'], true);
  const started = (): number => b.told.filter((m) => m.t === 'start').length;
  room.hear(a.token, { t: 'go' });
  expect(b.told.at(-1)).toMatchObject({ t: 'room', left: 20_000, ready: [false, false] });
  room.hear(a.token, { t: 'ready' });
  run(5);
  expect(started()).toBe(0);
  room.hear(b.token, { t: 'kind', kind: 'bike' });
  expect(b.told.at(-1)).toMatchObject({ ready: [true, false], kinds: ['jeep', 'bike'] });
  run(14);
  expect(started()).toBe(0);
  // Somebody whose connection was lost just now is in the race all the same.
  room.lost(a.token, a.send);
  run(1.5);
  expect(b.told.filter((m) => m.t === 'start').at(-1)).toMatchObject({ kinds: ['jeep', 'bike'], you: 1 });
  for (const p of [a, b]) room.hear(p.token, { t: 'back' });
  run(0.2);
  // They picked something else while they were away.
  room.join(a.send, 'truck', a.token, () => 'new');
  expect(b.told.at(-1)).toMatchObject({ racing: false, left: expect.any(Number) as number, ready: [false, false], kinds: ['truck', 'bike'] });
  begin(room, [a, b]);
  expect(started()).toBe(2);
  room.close();
});

test('twenty people can race with no bots, and nobody else fits', () => {
  const { room, people, run } = meet(Array(20).fill('jeep') as 'jeep'[]);
  expect(room.join(() => {}, 'jeep', undefined, () => 'x')).toBeNull();
  begin(room, people);
  run(0.5);
  expect(people[19].told.find((m) => m.t === 'start')).toMatchObject({ you: 19 });
  const at = people[0].news!.racers.map((r) => r.moving.pos);
  // Everybody starts in a place of their own.
  for (const [i, p] of at.entries()) for (const q of at.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(3);
  room.close();
});

test('names are short and plain, whatever somebody sends', () => {
  expect(clean('  Uncle   Bob ')).toBe('Uncle Bob');
  expect(clean('Zoë O’Neil-Smith the Third')).toBe('Zoë O’Neil-Smi');
  expect(clean('<b>\u202Eevil\n\u0000')).toBe('bevil');
  expect(clean('李雷 😀')).toBe('李雷');
  for (const bad of [undefined, null, 7, {}, [], '\u200b', '   ']) expect(clean(bad)).toBe('');
  expect([...clean('😀𠮷'.repeat(5000))].length).toBeLessThanOrEqual(14);
});

test('friends see the names of a room, and the race keeps the ones that it began with', () => {
  const { room, people: [a, b], run } = meet(['jeep', 'truck']);
  room.hear(b.token, { t: 'name', name: ' Gran<> ' });
  expect(a.told.at(-1)).toMatchObject({ t: 'room', names: ['', 'Gran'] });
  begin(room, [a, b]);
  expect(a.told.find((m) => m.t === 'start')).toMatchObject({ names: ['', 'Gran'] });
  room.hear(a.token, { t: 'leave' });
  expect(b.told.at(-1)).toMatchObject({ t: 'room', names: ['Gran'], you: 0 });
  b.told.length = 0;
  room.join(b.send, 'truck', b.token, () => 'new', 'Granny');
  expect(b.told).toMatchObject([{ t: 'room', names: ['Granny'] }, { t: 'start', names: ['', 'Gran'], you: 1 }]);
  run(0.1);
  room.close();
});

test('friends see what the others wear, and only parts that exist', () => {
  const { room, people: [a, b] } = meet(['jeep', 'truck']);
  room.hear(b.token, { t: 'gear', gear: { front: 'bar', top: 'rocket' } } as unknown as Ask);
  expect(a.told.at(-1)).toMatchObject({ t: 'room', gears: [{}, { front: 'bar' }] });
  begin(room, [a, b]);
  expect(a.told.find((m) => m.t === 'start')).toMatchObject({ gears: [{}, { front: 'bar' }] });
  expect(JSON.stringify(a.told)).not.toContain('rocket');
  room.close();
});

test('the server drives with chains for whoever has them on, and whoever jumps in brings their own', () => {
  const { room, people: [a, b, c], run } = meet(['jeep', 'truck', 'jeep']);
  room.hear(b.token, { t: 'gear', gear: { tyres: 'chained' } });
  begin(room, [a, b, c]);
  const first = a.told.find((m) => m.t === 'start')!;
  expect(first.fits.slice(0, 3)).toEqual([{}, { tyres: 'chained' }, {}]);
  const { race } = room as unknown as { race: Race };
  expect(race.fits.slice(0, 3)).toEqual([{}, { tyres: 'chained' }, {}]);
  // They leave with their chains and come back without them.
  for (const [gear, tyres] of [[{}, undefined], [{ tyres: 'chained' }, 'chained']] as const) {
    room.hear(b.token, { t: 'back' });
    room.hear(b.token, { t: 'gear', gear });
    run(0.2);
    room.hear(b.token, { t: 'jump' });
    const start = b.told.filter((m) => m.t === 'start').at(-1)!;
    expect(start.fits[start.you].tyres).toBe(tyres);
    expect(race.racers[start.you].vehicle.fit.tyres).toBe(tyres);
    expect(a.told.filter((m) => m.t === 'late').at(-1)).toMatchObject({ id: start.you, fit: gear });
  }
  room.close();
});

test('the others hear what the pit lane has fitted, and it only works with a spare', () => {
  const { room, people: [a, b], run } = meet(['jeep', 'jeep']);
  room.hear(b.token, { t: 'gear', gear: { engine: 'tank', pit: 'ram' } });
  begin(room, [a, b]);
  const { race } = room as unknown as { race: Race };
  const heard = (): Tell[] => a.told.filter((m) => m.t === 'fit');
  room.hear(a.token, { t: 'pit', on: 'ram' });
  expect(b.told.filter((m) => m.t === 'fit')).toEqual([]);
  expect(race.racers[0].vehicle.fit.body).toBeUndefined();
  a.told.length = 0;
  room.hear(b.token, { t: 'pit', on: 'ram' });
  expect(heard()).toEqual([{ t: 'fit', id: 1, fit: { engine: 'tank', body: 'ram' } }]);
  expect(race.racers[1].vehicle.fit.body).toBe('ram');
  // The same news again does not swap it back.
  room.hear(b.token, { t: 'pit', on: 'ram' });
  expect(heard()).toHaveLength(1);
  // A bot has been there too.
  race.events.push({ type: 'pit', id: 9, on: 'chained' });
  run(0.1);
  expect(heard().at(-1)).toMatchObject({ id: 9 });
  room.close();
});

test('whoever takes over another vehicle gets the add-ons that they have for that one', () => {
  const { room, people: [a, b], run } = meet(['jeep', 'jeep']);
  begin(room, [a, b]);
  const { race } = room as unknown as { race: Race };
  room.hear(b.token, { t: 'back' });
  room.hear(b.token, { t: 'kind', kind: 'bike' });
  room.hear(b.token, { t: 'gear', gear: { front: 'bar', move: 'other', engine: 'tank' }, fits: { jeep: { tyres: 'soft' }, truck: { body: 'ram' }, buggy: { engine: 'charger' } } });
  run(0.2);
  room.hear(b.token, { t: 'jump' });
  const { you } = b.told.filter((m) => m.t === 'start').at(-1)!;
  const { kind, fit } = race.racers[you].vehicle;
  expect(kind).not.toBe('bike');
  const want = { bike: { move: 'other', engine: 'tank' }, jeep: { tyres: 'soft' }, truck: { body: 'ram' }, buggy: { engine: 'charger' }, tanker: {} }[kind];
  expect(JSON.parse(JSON.stringify(fit))).toEqual(want);
  room.close();
});

test('whoever quits gets the same racer back or none, and nobody else is given it while there are others', () => {
  const { room, people: [a, b], run } = meet(['jeep', 'truck']);
  begin(room, [a, b]);
  const { race } = room as unknown as { race: Race };
  const late = (p: { told: Tell[] }): boolean => (p.told.filter((m) => m.t === 'room').at(-1) as Extract<Tell, { t: 'room' }>).late;
  const starts = (p: { told: Tell[] }): number[] => p.told.flatMap((m) => (m.t === 'start' ? [m.you] : []));
  run(1);
  room.hear(b.token, { t: 'back' });
  // Somebody new jumps in, and the racer nearest to the others would be the one that is still wanted.
  race.racers[1].progress = race.racers[0].progress;
  const told: Tell[] = [];
  const c = room.join((d) => void (typeof d === 'string' && told.push(JSON.parse(d) as Tell)), 'jeep', undefined, () => 'new')!;
  room.hear(c, { t: 'jump' });
  expect(starts({ told })[0]).toBeGreaterThan(1);
  expect(late(b)).toBe(true);
  room.hear(b.token, { t: 'jump' });
  expect(starts(b)).toEqual([1, 1]);
  // Once theirs has finished there is nothing to come back to, but somebody new still can.
  room.hear(b.token, { t: 'back' });
  race.racers[1].finishedAt = 5;
  room.hear(b.token, { t: 'jump' });
  expect(starts(b)).toEqual([1, 1]);
  expect(late(b)).toBe(false);
  expect(late(a)).toBe(true);
  // In the next race they are free again.
  room.end();
  begin(room, [a, b, { token: c }]);
  expect(starts(b)).toHaveLength(3);
  room.close();
});

test('a room that nobody was in when its race could not start says nothing about that later', () => {
  let now = 1000;
  let free = false;
  const room = new Room('TEST', 'canyon', () => now, 'carnage', false, () => free);
  const told: Tell[] = [];
  const send = (d: string | Uint8Array): void => void (typeof d === 'string' && told.push(JSON.parse(d) as Tell));
  const token = room.join(send, 'jeep', undefined, () => 'a')!;
  const last = (): Extract<Tell, { t: 'room' }> => told.filter((m) => m.t === 'room').at(-1)!;
  room.hear(token, { t: 'ready' });
  room.tick();
  expect(last().busy).toBe(true);
  room.lost(token, send);
  now += 5000;
  room.tick();
  free = true;
  room.join(send, 'jeep', token, () => 'b');
  expect(last()).toMatchObject({ busy: false, left: null });
  room.close();
});
